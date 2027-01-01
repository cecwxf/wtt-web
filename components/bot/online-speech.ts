import type { BotRequest } from './transport'
import { workletSource } from '@/lib/speech/runtime'
import type { Tr } from './model'

export function microphoneError(error:unknown,tr:Tr){
  const name=error instanceof Error?error.name:''
  if(name==='OverconstrainedError')
    return tr('已选麦克风不可用，请在设置中重新选择麦克风。','Selected microphone unavailable. Choose another in Settings.')
  if(name==='NotFoundError'||name==='DevicesNotFoundError')
    return tr('找不到麦克风。请连接麦克风；使用远程桌面时，请开启麦克风共享后重新连接。',
      'No microphone found. Connect a microphone or enable microphone sharing and reconnect to Remote Desktop.')
  if(name==='NotAllowedError'||name==='PermissionDeniedError')
    return tr('麦克风权限被拒绝，请在系统或浏览器设置中允许访问。',
      'Microphone access was denied. Allow it in system or browser settings.')
  if(name==='NotReadableError'||name==='AbortError')
    return tr('麦克风无法使用，请检查设备是否已断开或被占用。',
      'The microphone is unavailable. Check whether it is disconnected or in use.')
  return ''
}

// One utterance, including a short lead-in. No recordings on disk or silent uploads.
export class OnlineSpeech {
  private closed = false
  private stream?: MediaStream
  private context?: AudioContext
  private node?: AudioWorkletNode
  private controller = new AbortController()
  private samples: Int16Array[] = []
  private voiced = 0
  private quiet = 0
  private frames = 0
  private timer?: number
  private stalled?: number

  constructor(private bot:string, private request:BotRequest, private onText:(value:string)=>void,
    private onError:(e:unknown)=>void, private onPhase:(phase:'listening'|'recognizing')=>void,
    private microphone?:string, private continuous=false){}

  async start(){
    try {
      // Use the device rate. The worklet converts to 16 kHz before posting PCM.
      const ctx=this.context=new AudioContext({latencyHint:'interactive'})
      await ctx.resume()
      if(this.closed)return
      const url=URL.createObjectURL(new Blob([workletSource()],{type:'application/javascript'}))
      try {await ctx.audioWorklet.addModule(url)} finally {URL.revokeObjectURL(url)}
      if(this.closed)return
      const stream=await navigator.mediaDevices.getUserMedia({audio:{
        ...(this.microphone?{deviceId:{exact:this.microphone}}:{}),
        channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true,
      }})
      if(this.closed){ stream.getTracks().forEach(t=>t.stop());return }
      this.stream=stream
      stream.getAudioTracks()[0].onended=()=>{if(!this.closed)this.onError(new Error('Microphone disconnected'))}
      const node=this.node=new AudioWorkletNode(ctx,'wtt-pcm-processor',{outputChannelCount:[1]})
      const watchdog=()=>{
        clearTimeout(this.stalled)
        this.stalled=window.setTimeout(()=>{if(!this.closed)this.onError(new Error('Microphone idle'))},6000)
      }
      node.port.onmessage=e=>{if(!this.closed){watchdog();this.accept(e.data)}}
      node.onprocessorerror=()=>{if(!this.closed)this.onError(new Error('Microphone disconnected'))}
      watchdog()
      ctx.createMediaStreamSource(stream).connect(node)
      node.connect(ctx.destination)
      this.onPhase('listening')
    }catch(e){if(!this.closed)this.onError(e)}
  }

  private accept(frame:Float32Array){
    if(this.closed)return
    let power=0
    const chunk=new Int16Array(frame.length)
    for(let i=0;i<frame.length;i++){
      power+=frame[i]*frame[i]
      chunk[i]=Math.min(32767,Math.max(-32768,Math.round(frame[i]*32767)))
    }
    // The shared worklet emits 100 ms mono frames at 16 kHz.
    // Quiet laptop arrays often stay below -41 dBFS even with automatic gain.
    const threshold=this.continuous ? .009 : .003
    if(Math.sqrt(power/frame.length)>threshold){this.voiced++;this.quiet=0}
    else this.quiet++
    this.frames++
    this.samples.push(chunk)
    // In hands-free calls a single click must not start a new turn.
    if(this.continuous&&this.voiced===1&&this.quiet>=4)this.voiced=0
    if(!this.voiced&&this.samples.length>5)this.samples=this.samples.slice(-5)
    if(this.frames>=(this.continuous?900:150) && !this.voiced)this.onError(new Error('Microphone idle'))
    else if(this.samples.length>=300 || (this.voiced>0 && this.quiet>=10)) void this.finish()
  }

  private release(){
    this.closed=true
    clearTimeout(this.stalled)
    this.stream?.getTracks().forEach(track=>track.stop())
    this.node?.port.close()
    this.node?.disconnect()
    if(this.context?.state!=='closed')void this.context?.close()
  }
  cancel(){
    this.release()
    this.controller.abort()
    clearTimeout(this.timer)
    this.samples=[]
  }
  async finish(){
    if(this.closed)return
    this.release()
    if(!this.voiced){ this.onText('');return }
    if(this.samples.length===1)this.samples.push(new Int16Array(1600))
    this.onPhase('recognizing')
    const body=new Blob(this.samples.map(item=>item.buffer as ArrayBuffer),{type:'application/octet-stream'})
    this.samples=[]
    this.timer=window.setTimeout(()=>this.controller.abort(new DOMException('Transcription timeout','TimeoutError')),25000)
    const {signal}=this.controller
    try{
      const res=await this.request('/bot/'+this.bot+'/speech',{
        method:'POST',body,signal,cache:'no-store',
      })
      if(!res.ok)throw Error('Voice transcription failed ('+res.status+')')
      const data=await res.json()
      if(!signal.aborted)this.onText(typeof data.text==='string'?data.text:'')
    }catch(e){
      if(!signal.aborted)this.onError(e)
      else if(signal.reason?.name==='TimeoutError')this.onError(signal.reason)
    }finally{clearTimeout(this.timer)}
  }
}
