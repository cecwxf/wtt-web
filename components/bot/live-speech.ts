import {WS_BASE_URL} from '@/lib/api/base-url'
import {workletSource} from '@/lib/speech/runtime'
import type {BotRequest} from './transport'

type Turn={text:string;receipt?:string;delegation?:string}
type Events={
  phase:(state:'listening'|'recognizing'|'speaking')=>void
  level:(volume:number)=>void
  partial:(text:string,turn?:number)=>void
  spoken:(text:string,fresh?:boolean)=>void
  final:(turn:Turn)=>void
  interrupt:()=>void
  fail:(e:unknown)=>void
}

// One sound graph per conversation. PCM is released as soon as it is sent.
export class LiveSpeech {
  private ctx=new AudioContext({latencyHint:'interactive'})
  private ws?:WebSocket
  private mic?:MediaStream
  private worklet?:AudioWorkletNode
  private abort=new AbortController()
  private timer=0
  private quiet=0
  private active=0
  private frames=0
  private lead:Int16Array[]=[]
  private connecting:Float32Array[]=[]
  private playing=new Set<AudioBufferSourceNode>()
  private next=0
  private lastSound=0
  private skipping=false
  private pending=0
  private heartbeat=0
  private muted=false
  private continued=false
  private ending=false
  private busy=false
  private rate:16000|24000=16000
  duplex=false
  private ready=false
  constructor(private events:Events,private call:string,private device?:string){}
  private get closed(){return this.abort.signal.aborted}
  private timeout(ms:number){
    clearTimeout(this.timer)
    this.timer=window.setTimeout(()=>this.error(new Error('Voice transcription failed: timeout')),ms)
  }
  async start(bot:string,send:BotRequest){
    const signal=this.abort.signal
    const ctx=this.ctx
    await ctx.resume()
    this.timeout(15000)
    const response=await send('/bot/'+bot+'/speech/session',{method:'POST',signal,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({call:this.call||null})})
    if(!response.ok)throw Error('Voice session unavailable: '+response.status)
    const settings=await response.json()
    if(!settings.ticket||![16000,24000].includes(settings.rate))throw Error('Voice transcription failed')
    this.rate=settings.rate
    this.duplex=settings.duplex
    if(this.closed)return
    const url=URL.createObjectURL(new Blob([workletSource(this.rate)],{type:'application/javascript'}))
    try{await ctx.audioWorklet.addModule(url)}finally{URL.revokeObjectURL(url)}
    if(this.closed)return
    const ws=this.ws=new WebSocket(WS_BASE_URL+'/bot/'+encodeURIComponent(bot)+'/speech/stream')
    ws.binaryType='arraybuffer'
    ws.onopen=()=>{if(!this.closed)ws.send(settings.ticket)}
    ws.onclose=()=>this.error(new Error('Voice transcription failed: disconnected'))
    ws.onmessage=event=>{
      if(this.closed)return
      try{
        if(event.data instanceof ArrayBuffer)return this.play(event.data)
        const msg=JSON.parse(event.data)
        if(msg.type==='ready'&&!this.ready){
          this.ready=true
          clearTimeout(this.timer)
          this.heartbeat=window.setInterval(()=>{
            if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:'keepalive'}))
          },45000)
          const finishRequested=this.ending
          this.ending=false
          for(const chunk of this.connecting)this.accept(chunk)
          this.connecting=[]
          if(finishRequested)this.finish()
        }else if(msg.type==='partial'){
          this.events.partial(msg.text,msg.turn)
        }else if(msg.type==='spoken'){
          this.events.spoken(msg.text,msg.new)
        }else if(msg.type==='final'||msg.type==='segment'){
          clearTimeout(this.timer)
          if(this.pending>0&&--this.pending)this.timeout(24000)
          if(msg.type==='segment'){
            this.events.partial(msg.text)
          }else{
            this.events.partial('')
            this.events.final(msg)
          }
        }
      }catch(e){this.error(e)}
    }
    // Buffer only during the provider handshake. Never replay after a hangup.
    await this.listen()
  }
  private async listen(){
    const stream=await navigator.mediaDevices.getUserMedia({audio:{
      ...(this.device?{deviceId:{exact:this.device}}:{}),channelCount:1,
      echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
    if(this.closed){stream.getTracks().forEach(t=>t.stop());return}
    this.mic=stream
    if(this.muted)for(const t of stream.getAudioTracks())t.enabled=false
    stream.getAudioTracks()[0].onended=()=>this.error(Error('Microphone disconnected'))
    const node=this.worklet=new AudioWorkletNode(this.ctx,'wtt-pcm-processor',{outputChannelCount:[1]})
    node.port.onmessage=e=>this.accept(e.data)
    node.onprocessorerror=()=>this.error(Error('Microphone disconnected'))
    this.ctx.createMediaStreamSource(stream).connect(node)
    node.connect(this.ctx.destination)
    this.events.phase('listening')
  }
  private accept(data:Float32Array){
    if(this.closed||this.ending)return
    if(this.muted){
      // Live's clock is driven by input audio, including silence while muted.
      if(this.ready&&this.duplex&&this.ws?.readyState===WebSocket.OPEN&&this.ws.bufferedAmount<480000)
        this.ws.send(new Int16Array(data.length))
      return
    }
    if(!this.ready){
      if(this.connecting.length>=90)return this.error(Error('Voice transcription failed: connection timeout'))
      this.connecting.push(data)
      this.events.level(Math.min(1,16*Math.sqrt(data.reduce((s,n)=>s+n*n,0)/data.length)))
      return
    }
    const ws=this.ws!
    if(ws.readyState!==WebSocket.OPEN||ws.bufferedAmount>480000)return this.error(Error('Voice transcription failed: network'))
    let power=0
    const pcm=new Int16Array(data.length)
    for(let i=0;i<data.length;i++){
      power+=data[i]*data[i]
      pcm[i]=Math.min(32767,Math.max(-32768,Math.round(data[i]*32767)))
    }
    const rms=Math.sqrt(power/data.length)
    this.events.level(Math.min(1,rms*16))
    if(this.duplex){
      this.active=rms>0.012?this.active+1:0
      if(this.active===2&&this.playing.size)this.silence(false)
      ws.send(pcm)
      return
    }
    if(rms>(this.call?0.009:0.003)){
      this.quiet=0
      this.active++
      if(this.active===2)this.events.interrupt()
    }else this.quiet++
    if(!this.active&&!this.continued){
      this.lead.push(pcm)
      if(this.lead.length>4)this.lead.shift()
      if(this.quiet>=900&&!this.busy)this.error(Error('Microphone idle'))
      return
    }
    if(this.lead.length){
      for(const chunk of this.lead)ws.send(chunk)
      this.frames+=this.lead.length
      this.lead=[]
    }
    ws.send(pcm)
    this.frames++
    if(this.call&&this.quiet>=6)this.commit()
    else if(!this.call&&this.quiet>=10)this.finish()
    else if(this.frames>=280)this.commit(true)
  }
  private commit(continuation=false){
    if(this.closed)return
    if(this.pending>=4)return this.error(Error('Voice transcription failed: stalled'))
    this.continued=continuation
    this.pending++
    this.ws!.send(JSON.stringify({type:'commit',continuation}))
    this.frames=this.active=this.quiet=0
    if(!continuation)this.events.phase('recognizing')
    if(this.pending===1)this.timeout(24000)
  }
  finish(){
    if(this.closed||this.call||this.ending)return
    if(!this.ready){
      this.ending=true
      this.events.phase('recognizing')
      return
    }
    this.ending=true
    if(!this.frames&&!this.continued){this.events.final({text:''});return}
    if(this.frames<2)this.ws!.send(new Int16Array(this.rate/5))
    this.commit()
  }
  setBusy(value:boolean){this.busy=value}
  mute(value:boolean){
    this.muted=value
    for(const t of this.mic?.getAudioTracks()||[])t.enabled=!value
    if(value){
      this.connecting=[]
      this.lead=[]
      this.events.level(0)
    }
  }
  result(delegation:string,text:string,done=true){
    if(this.ws?.readyState===WebSocket.OPEN)
      this.ws.send(JSON.stringify({type:'result',delegation,text:Array.from(text).slice(0,3000).join(''),done}))
  }
  private play(bytes:ArrayBuffer){
    if(!this.duplex||bytes.byteLength<2)return
    const chunk=new Int16Array(bytes)
    // Live also returns continuous quiet PCM between turns. Don't let
    // those packets hold the player (and the speaking indicator) open.
    const now=this.ctx.currentTime
    if(!chunk.some(sample=>Math.abs(sample)>90)){
      if(now-this.lastSound>0.35)this.skipping=false
      return
    }
    if(now-this.lastSound>0.6)this.skipping=false
    this.lastSound=now
    if(this.skipping||this.active>=2)return
    const buffer=this.ctx.createBuffer(1,chunk.length,24000)
    const channel=buffer.getChannelData(0)
    for(let i=0;i<chunk.length;i++)channel[i]=chunk[i]/32768
    const source=this.ctx.createBufferSource()
    source.buffer=buffer
    source.connect(this.ctx.destination)
    this.next=Math.max(this.next,now+0.03)
    this.playing.add(source)
    source.onended=()=>{
      if(this.playing.delete(source)&&!this.playing.size&&!this.closed)this.events.phase('listening')
    }
    source.start(this.next)
    this.next+=buffer.duration
    this.events.phase('speaking')
  }
  silence(skip=true){
    this.skipping=skip
    this.playing.forEach(source=>source.stop())
    this.playing.clear()
    this.next=0
    if(!this.closed)this.events.phase('listening')
  }
  private error(error:unknown){if(!this.closed)this.events.fail(error)}
  cancel(){
    if(this.closed)return
    this.abort.abort()
    this.connecting=[]
    this.lead=[]
    clearInterval(this.heartbeat)
    clearTimeout(this.timer)
    this.mic?.getTracks().forEach(t=>t.stop())
    this.worklet?.port.close()
    this.worklet?.disconnect()
    this.ws?.close()
    this.silence()
    void this.ctx.close()
  }
}
