import { CLIENT_WTT_API_BASE } from '@/lib/api/base-url'
import { workletSource } from '@/lib/speech/runtime'
import type { Tr } from './model'

export function microphoneError(error:unknown,tr:Tr){
  const name=error instanceof Error?error.name:''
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

  constructor(private bot:string, private token:string, private onText:(value:string)=>void,
    private onError:(e:unknown)=>void, private onPhase:(phase:'listening'|'recognizing')=>void,
    private microphone?:string){}

  async start(){
    try {
      const ctx=this.context=new AudioContext({sampleRate:16000,latencyHint:'interactive'})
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
      stream.getAudioTracks()[0].onended=()=>{if(!this.closed)this.onError('Microphone disconnected')}
      const node=this.node=new AudioWorkletNode(ctx,'wtt-pcm-processor',{outputChannelCount:[1]})
      node.port.onmessage=e=>this.accept(e.data)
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
    if(Math.sqrt(power/frame.length)>.009){this.voiced++;this.quiet=0}
    else this.quiet++
    this.frames++
    this.samples.push(chunk)
    if(this.voiced<2 && this.quiet>=4){
      this.samples=this.samples.slice(-3)
      this.voiced=0
    }
    if(this.frames>=900 && !this.voiced)this.onError('Microphone idle')
    else if(this.samples.length>=300 || (this.voiced>=2 && this.quiet>=10)) void this.finish()
  }

  private release(){
    this.closed=true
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
    if(this.voiced<2){ this.onText('');return }
    this.onPhase('recognizing')
    const body=new Blob(this.samples.map(item=>item.buffer as ArrayBuffer),{type:'application/octet-stream'})
    this.samples=[]
    this.timer=window.setTimeout(()=>this.controller.abort('timeout'),25000)
    const {signal}=this.controller
    try{
      const res=await fetch(CLIENT_WTT_API_BASE+'/bot/'+this.bot+'/speech',{
        method:'POST',body,signal,headers:{Authorization:'Bearer '+this.token},cache:'no-store',
      })
      if(!res.ok)throw Error('Voice transcription failed ('+res.status+')')
      const data=await res.json()
      if(!signal.aborted)this.onText(data.text)
    }catch(e){
      if(!signal.aborted || signal.reason==='timeout')this.onError(e)
    }finally{clearTimeout(this.timer)}
  }
}
