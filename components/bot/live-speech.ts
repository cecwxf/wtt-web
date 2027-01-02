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
  history:()=>void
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
  private peer?:RTCPeerConnection
  private channel?:RTCDataChannel
  private monitor=0
  private gain?:GainNode
  private sink?:HTMLAudioElement
  private rtcSpeaking=false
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
  async start(bot:string,send:BotRequest,relay=false):Promise<void>{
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
    const endpoint=WS_BASE_URL+'/bot/'+encodeURIComponent(bot)+'/speech/stream'
    if(!relay&&this.duplex&&settings.webrtc&&typeof RTCPeerConnection!=='undefined'){
      clearTimeout(this.timer)
      const mic=await this.microphone()
      if(!mic)return
      try{
        await this.connectPeer(endpoint,settings.ticket,mic)
        return
      }catch(error){
        // A new single-use ticket is safe only before any speech was sent.
        if(this.closed)return
        if(this.ready)throw error
        this.closePeer()
        mic.getAudioTracks()[0].enabled=!this.muted
        this.ws?.close()
        this.ws=undefined
        return this.start(bot,send,true)
      }
    }
    const url=URL.createObjectURL(new Blob([workletSource(this.rate)],{type:'application/javascript'}))
    try{await ctx.audioWorklet.addModule(url)}finally{URL.revokeObjectURL(url)}
    if(this.closed)return
    const ws=this.ws=new WebSocket(endpoint)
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
        }else if(msg.type==='history'){
          this.events.history()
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
  private async microphone(){
    if(this.mic)return this.mic
    const stream=await navigator.mediaDevices.getUserMedia({audio:{
      ...(this.device?{deviceId:{exact:this.device}}:{}),channelCount:1,
      echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
    if(this.closed){stream.getTracks().forEach(t=>t.stop());return}
    this.mic=stream
    if(this.muted)for(const t of stream.getAudioTracks())t.enabled=false
    stream.getAudioTracks()[0].onended=()=>this.error(Error('Microphone disconnected'))
    return stream
  }
  private async listen(){
    const stream=await this.microphone()
    if(!stream)return
    const node=this.worklet=new AudioWorkletNode(this.ctx,'wtt-pcm-processor',{outputChannelCount:[1]})
    node.port.onmessage=e=>this.accept(e.data)
    node.onprocessorerror=()=>this.error(Error('Microphone disconnected'))
    this.ctx.createMediaStreamSource(stream).connect(node)
    node.connect(this.ctx.destination)
    this.events.phase('listening')
  }
  private async connectPeer(endpoint:string,ticket:string,mic:MediaStream){
    const pc=this.peer=new RTCPeerConnection()
    const channel=this.channel=pc.createDataChannel('oai-events')
    // Keep the sender empty until both the media path and the trusted
    // server-side session are ready, so a failed offer can't replay speech.
    const {sender}=pc.addTransceiver('audio',{direction:'sendrecv'})
    const ws=this.ws=new WebSocket(endpoint+'?transport=webrtc')
    const current=()=>!this.closed&&pc===this.peer
    let control=false, media=false, attaching=false
    let incoming='',turn=0,lastInput=-1,lastOutput=-1
    const input=this.ctx.createAnalyser(),output=this.ctx.createAnalyser()
    const volume=this.gain=this.ctx.createGain()
    mic.getAudioTracks()[0].enabled=false
    pc.ontrack=e=>{
      if(!current())return
      const source=new MediaStream([e.track])
      // Chromium needs a media element bound to the peer's audio track.
      const sink=this.sink=new Audio()
      sink.muted=true
      sink.srcObject=source
      void sink.play().catch(()=>{})
      e.track.onended=()=>{sink.srcObject=null}
      this.ctx.createMediaStreamSource(source).connect(output).connect(volume).connect(this.ctx.destination)
    }
    await new Promise<void>((resolve,reject)=>{
      const failed=()=>{
        if(!current())return
        clearTimeout(timeout)
        const error=Error('Voice transcription failed: WebRTC disconnected')
        if(this.ready)this.error(error)
        else reject(error)
      }
      const timeout=window.setTimeout(failed,10000)
      const abort=()=>{clearTimeout(timeout);reject(Error('Call ended'))}
      this.abort.signal.addEventListener('abort',abort,{once:true})
      const connected=async()=>{
        if(!current()||attaching||!control||!media)return
        attaching=true
        try{
          await sender.replaceTrack(mic.getAudioTracks()[0])
          if(!current())return
          this.ctx.createMediaStreamSource(mic).connect(input)
          this.ready=true
          mic.getAudioTracks()[0].enabled=!this.muted
          clearTimeout(timeout)
          this.abort.signal.removeEventListener('abort',abort)
          this.heartbeat=window.setInterval(()=>{
            if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:'keepalive'}))
          },45000)
          this.monitorPeer(input,output,volume)
          this.events.phase('listening')
          resolve()
        }catch{failed()}
      }
      // Gather local ICE candidates while the signaling socket connects.
      // The ticket must still be the first frame and each offer goes out once.
      let authenticated=false,offerReady=false
      const sendOffer=()=>{
        if(authenticated&&offerReady)ws.send(JSON.stringify({sdp:pc.localDescription?.sdp}))
      }
      const offer=async()=>{
        try{
          await pc.setLocalDescription(await pc.createOffer())
          if(!current())return
          if(pc.iceGatheringState!=='complete')await new Promise<void>(done=>{
            const timer=window.setTimeout(done,650)
            pc.onicegatheringstatechange=()=>{
              if(pc.iceGatheringState==='complete'){clearTimeout(timer);done()}
            }
          })
          if(!current())return
          offerReady=true
          sendOffer()
        }catch{failed()}
      }
      ws.onopen=()=>{
        if(!current())return
        try{
          ws.send(ticket)
          authenticated=true
          sendOffer()
        }catch{failed()}
      }
      void offer()
      ws.onclose=channel.onclose=failed
      pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed')failed()}
      ws.onmessage=async e=>{
        if(!current())return
        try{
          const msg=JSON.parse(e.data)
          if(msg.type==='answer')await pc.setRemoteDescription({type:'answer',sdp:msg.sdp})
          else if(msg.type==='ready'){control=true;void connected()}
          else if(msg.type==='history')this.events.history()
          else if(msg.type==='final'&&this.ready){
            incoming=''
            this.events.partial('')
            this.events.final(msg)
          }
        }catch{failed()}
      }
      channel.onmessage=e=>{
        if(!current())return
        try{
          const m=JSON.parse(e.data)
          if(m.type==='session.started'){media=true;void connected()}
          else if(m.type==='session.closed'||m.type==='error')failed()
          else if(m.type==='session.input_transcript.delta'){
            if(lastOutput>=lastInput&&m.start_ms-lastInput>=800)incoming=''
            if(!incoming)turn++
            incoming+=m.delta
            lastInput=m.end_ms
            this.events.partial(incoming,turn)
          }else if(m.type==='session.output_transcript.delta'){
            this.events.spoken(m.delta,lastOutput<0||m.start_ms-lastOutput>=1200)
            lastOutput=m.end_ms
          }
        }catch{failed()}
      }
    })
  }
  private monitorPeer(input:AnalyserNode,output:AnalyserNode,volume:GainNode){
    const samples=new Float32Array(input.fftSize)
    const rms=(node:AnalyserNode)=>{
      node.getFloatTimeDomainData(samples)
      return Math.sqrt(samples.reduce((s,n)=>s+n*n,0)/samples.length)
    }
    this.monitor=window.setInterval(()=>{
      const now=this.ctx.currentTime
      const level=this.muted?0:rms(input)
      this.events.level(Math.min(1,level*16))
      if(rms(output)>.003)this.lastSound=now
      this.active=level>.012?this.active+1:0
      if(now-this.lastSound>.35)this.skipping=false
      const speaking=this.lastSound>0&&now-this.lastSound<.25&&!this.skipping&&this.active<3
      const gain=this.skipping||this.active>=3?0:1
      if(volume.gain.value!==gain)volume.gain.value=gain
      if(this.rtcSpeaking!==speaking){
        this.rtcSpeaking=speaking
        this.events.phase(speaking?'speaking':'listening')
      }
    },60)
  }
  private closePeer(){
    clearInterval(this.monitor)
    const pc=this.peer,channel=this.channel
    this.peer=this.channel=undefined
    this.gain?.disconnect()
    this.gain=undefined
    if(this.sink)this.sink.srcObject=null
    this.sink=undefined
    if(channel?.readyState==='open'){
      channel.onmessage=e=>{if(JSON.parse(e.data).type==='session.closed')pc?.close()}
      try{channel.send(JSON.stringify({type:'session.close'}))}catch{}
      window.setTimeout(()=>pc?.close(),1500)
    }else pc?.close()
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
    for(const t of this.mic?.getAudioTracks()||[])t.enabled=!value&&(!this.peer||this.ready)
    if(value){
      this.connecting=[]
      this.lead=[]
      this.events.level(0)
    }
  }
  result(delegation:string,text:string,done=true){
    if(this.ws?.readyState!==WebSocket.OPEN||!text)return
    // Keep frames under the signaling limit even after escaping control
    // characters. Only the final packet requests a spoken summary.
    let chunk=''
    const send=(last:boolean)=>this.ws!.send(JSON.stringify({type:'result',delegation,text:chunk,done:last}))
    for(const char of text){
      if(chunk.length>=2000){send(false);chunk=''}
      chunk+=char
    }
    send(done)
  }
  activity(run:string){
    if(this.duplex&&this.ready&&this.ws?.readyState===WebSocket.OPEN)
      this.ws.send(JSON.stringify({type:'activity',run}))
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
    if(this.gain&&skip)this.gain.gain.value=0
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
    this.closePeer()
    this.worklet?.port.close()
    this.worklet?.disconnect()
    this.ws?.close()
    this.silence()
    void this.ctx.close()
  }
}
