'use client'

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import {mutate} from 'swr'
import { ArrowRightLeft, AudioLines, Check, Captions, ChevronDown, Mic, MicOff, PhoneOff, Settings2, X, SkipForward } from 'lucide-react'
import { cleanSpeechText, getSpeechRuntime, type SpeechRuntimeEvent } from '@/lib/speech/runtime'
import { type Tr, type Run, type Api, type Binding, active } from './model'
import { LiveSpeech } from './live-speech'
import { TurnClosed } from './steering'
import { withoutChatPassword } from './private-login'
import { OnlineSpeech, microphoneError } from './online-speech'
import { canSpeakOnline, spokenAudio } from './speech-output'
import { useBotRequest } from './transport'
import { getBotBridge, getDesktopBridge } from '@/lib/desktop'
import s from './bot.module.css'

type Phase = 'idle'|'starting'|'listening'|'recognizing'|'waiting'|'speaking'|'muted'
function processing(run:Run){
  if(run.status!=='approval')return active(run.status)||run.status==='deferred'
  return run.action.kind==='desktop_tool'&&(run.action.selected_cli||run.action.dispatch||
    run.steps.some(s=>s.name==='device_ticket'||s.name==='remote_dsh'||s.name==='desktop_dsh'&&s.native))
}
type VoiceFile = {name:string;upload_id?:string;content?:string;window?:import('./model').WindowReference}
type Props = {bot:string; chatCache:string; tr:Tr; api:Api; input:RefObject<HTMLTextAreaElement>; value:string; microphone?:string
  route:{fixed?:Binding;other?:{device:string;adapter:string;profile?:string};token:string;device:string;
    native:boolean;external:boolean;textOnly:boolean;mode:'direct'|'agent'|'sandbox';agentModel:string}
  selection?:VoiceFile[]; prepareSelection?:()=>Promise<VoiceFile[]>; consumed:(file:VoiceFile)=>void; blocked:boolean; callBlocked:boolean
  setValue:(text:string)=>void; refresh:()=>Promise<void>; fail:(e:unknown)=>void; clearError:()=>void; runs:Run[]}

export function useBotVoice(props:Props) {
  const {tr,bot,input}=props
  const latest=useRef(props)
  latest.current=props
  const [ready,enable]=useState(false)
  const [phase,setPhase]=useState<Phase>('idle')
  const [call,calling]=useState(false)
  const capture=useRef<OnlineSpeech>()
  const playback=useRef<AudioContext>()
  const output=useRef<AbortController>()
  const [muted,mute]=useState(false)
  const [settings,configure]=useState(false)
  const [transcript,read]=useState(false)
  const [voices,setVoices]=useState<SpeechSynthesisVoice[]>([])
  const [seconds,tick]=useState(0)
  const [turns,record]=useState<{id?:string;text:string}[]>([])
  const [runId,track]=useState('')
  const [options,change]=useState({rate:1,voice:'',lang:''})
  const send=useBotRequest()
  const callAccount=useRef<Pick<Props,'api'|'route'>>()
  const stream=useRef<LiveSpeech>()
  const [partial,caption]=useState('')
  const [level,volume]=useState(0)
  const [spoken,subtitle]=useState('')
  const [pending,setPending]=useState(false)
  const [steering,setSteering]=useState(false)
  const queue=useRef(Promise.resolve())
  const activeRun=useRef('')
  const delegation=useRef('')
  const observed=useRef('')
  const native=useRef(false)
  const selection=useRef<Props['selection']>()
  const session=useRef({generation:0,phase:'idle' as Phase,call:false,muted:false,
    owner:'',callId:'',base:'',from:0,to:0,started:0,timer:0,spoken:false})
  const state=session.current
  const runtime=()=>getSpeechRuntime(false)!
  function move(next:Phase){ state.phase=next;setPhase(next) }
  function stop(){
    if(state.phase==='idle')return
    if(state.call&&state.callId){
      const id=state.callId, owner=state.owner, account=callAccount.current
      getBotBridge()?.endVoiceRoute?.(id)
      const seconds=Math.max(1,Math.round((Date.now()-state.started)/1000))
      state.callId=''
      void account?.api('/'+owner+'/calls','POST',{id,seconds}).then(()=>Promise.all([
        mutate(['bot',props.chatCache,owner]),mutate(['bots',props.chatCache]),
      ])).catch(latest.current.fail)
    }
    const before=state.phase
    state.generation++
    stream.current?.cancel()
    stream.current=undefined
    queue.current=Promise.resolve()
    activeRun.current=delegation.current=''
    observed.current=''
    caption('');subtitle('');volume(0);setPending(false);setSteering(false)
    window.clearTimeout(state.timer)
    move('idle')
    calling(state.call=false)
    callAccount.current=undefined
    selection.current=undefined
    mute(state.muted=false)
    track(''); configure(false);read(false)
    capture.current?.cancel()
    if(before==='speaking'||output.current||playback.current) stopAudio()
  }
  function stopAudio(){
    output.current?.abort()
    output.current=undefined
    if(playback.current){
      void playback.current.close()
      playback.current=undefined
    }else runtime().stopSpeaking(true)
  }
  function fail(e:unknown){stop();latest.current.fail(typeof e==='string'?new Error(e):e)}
  function captureFailed(error:unknown) {
    if(error instanceof Error){
      if(error.message==='Microphone idle'||error.message==='Microphone disconnected')
        return fail(tr('没有收到麦克风声音，请检查输入设备和音量。','No microphone signal. Check your input device and volume.'))
      if(error.message.startsWith('Voice transcription failed')||error.name==='TimeoutError'||error instanceof TypeError)
        return fail(tr('语音识别暂时不可用，请检查网络后重试。','Transcription unavailable. Check your connection and try again.'))
    }
    fail(microphoneError(error,tr)||error)
  }
  async function say(answer:string){
    const synthesize=getDesktopBridge()?.synthesizeSpeech || window.wttBotWindow?.synthesizeSpeech
    const cloud=!options.voice&&!options.lang.startsWith('zh')&&canSpeakOnline(answer)
    if(!synthesize&&!cloud){runtime().speak(answer,{...options,system:true});return}
    const ctx=playback.current=new AudioContext()
    const request=output.current=new AbortController()
    const voice=voices.find(v=>v.voiceURI===options.voice)?.name||''
    try{
      await ctx.resume()
      const chars=Array.from(answer)
      let online=cloud
      for(let offset=0;offset<chars.length;){
        if(playback.current!==ctx)return
        const size=online?1200:250
        let bytes:ArrayBuffer
        try{
          bytes=online?await (await spokenAudio(state.owner,send,
            chars.slice(offset,offset+size).join(''),'luna',request.signal)).arrayBuffer():
            new Uint8Array(await synthesize!(chars.slice(offset,offset+size).join(''),voice,options.rate)).buffer
        }catch(error){
          if(!online||request.signal.aborted)throw error
          if(synthesize){online=false;continue}
          stopAudio();runtime().speak(chars.slice(offset).join(''),{...options,system:true});return
        }
        if(playback.current!==ctx)return
        const source=ctx.createBufferSource()
        source.buffer=await ctx.decodeAudioData(bytes)
        if(online)source.playbackRate.value=options.rate
        if(playback.current!==ctx)return
        source.connect(ctx.destination)
        await new Promise<void>(resolve=>{
          source.onended=()=>resolve()
          ctx.onstatechange=()=>{if(ctx.state==='closed')resolve()}
          source.start()
        })
        offset+=size
      }
      if(playback.current===ctx){ stopAudio();resume() }
    }catch(e){if(playback.current===ctx)fail(e)}
  }
  function listenLegacy(){
    if(state.muted){move('muted');return}
    move('starting')
    const generation=state.generation
    const current=()=>state.generation===generation && capture.current===stream
    const stream=capture.current=new OnlineSpeech(state.owner,send,
      text=>{if(current())handler.current({state:'final',text})},
      error=>{if(current())captureFailed(error)},next=>{
        if(!current())return
        if(next==='listening'&&state.call&&!state.callId)state.callId=crypto.randomUUID()
        move(next)
      },latest.current.microphone,state.call)
    void stream.start()
  }
  function resume(){
    if(stream.current){
      stream.current.setBusy(false)
      move(state.muted?'muted':'listening')
      return
    }
    if(!state.call)return
    move('muted')
    window.clearTimeout(state.timer)
    if(!state.muted) state.timer=window.setTimeout(listenLegacy,350)
  }
  function start(chat:boolean,screen?:Props['selection']){
    if(!bot||state.phase!=='idle'||latest.current.blocked||chat&&latest.current.callBlocked)return
    if(!ready)return fail(tr('当前环境不支持录音','Voice capture is unavailable'))
    latest.current.clearError()
    window.dispatchEvent(new CustomEvent('wtt-bot-reply-audio'))
    state.generation++
    state.started=Date.now()
    state.owner=bot
    selection.current=screen
    const route=latest.current.route
    state.callId=chat?crypto.randomUUID():''
    native.current=!!(chat&&route.native&&!screen&&getBotBridge()?.startVoiceRoute?.(bot,state.callId))
    if(chat&&route.native&&route.external&&!native.current){
      state.callId=''
      return fail(tr('请更新桌面版并点击通话按钮使用所选执行器','Update the desktop app and start a call to use this agent'))
    }
    if(chat)callAccount.current={api:latest.current.api,route}
    tick(0); record([])
    calling(state.call=chat)
    state.base=latest.current.value
    state.from=input.current?.selectionStart??state.base.length
    state.to=input.current?.selectionEnd??state.from
    move('starting')
    const generation=state.generation
    let started=false
    const current=()=>generation===state.generation&&stream.current===live
    const failed=(error:unknown)=>{
      if(!current())return
      if(!started&&!native.current&&error instanceof Error&&error.message.startsWith('Voice transcription failed')){
        live.cancel()
        stream.current=undefined
        listenLegacy()
        return
      }
      captureFailed(error)
    }
    let spokenTurn=0
    function updateLine(id:string,text:string,append=false){
      record(old=>{
        const index=old.findLastIndex(line=>line.id===id)
        if(index<0)return [...old,{id,text}]
        const next=old.slice()
        next[index]={id,text:append?old[index].text+text:text}
        return next
      })
    }
    const live=new LiveSpeech({
      history:()=>{
        if(!current())return
        void mutate(['bot',latest.current.chatCache,bot]).catch(latest.current.fail)
        void mutate(['bots',latest.current.chatCache]).catch(latest.current.fail)
      },
      phase:next=>{
        if(!current())return
        started=true
        if(!state.muted)move(next==='listening'&&activeRun.current?'waiting':next)
      },
      partial:(text,turn)=>{
        if(!current())return
        caption(text)
        if(text)subtitle('')
        if(chat&&turn&&text)updateLine('input:'+turn,text)
      },
      spoken:(text,fresh)=>{
        if(!current())return
        if(fresh)spokenTurn++
        caption('')
        subtitle(s=>((fresh?'':s)+text).slice(-280))
        updateLine('output:'+spokenTurn,text,true)
      },
      interrupt:()=>{if(current()&&state.phase==='speaking'){stopAudio();move('listening')}},
      level:n=>{if(current())volume(n)},
      final:turn=>{
        if(!current())return
        if(!chat)return handler.current({state:'final',text:turn.text})
        if(!turn.text.trim())return resume()
        queue.current=queue.current.then(async()=>{
          if(current())await submit(turn.text.trim(),turn.receipt,turn.delegation)
        }).catch(failed)
      },fail:failed,
    },state.callId,latest.current.microphone)
    stream.current=live
    void live.start(bot,send).catch(failed)
  }
  function toggleMute(){
    mute(state.muted=!state.muted)
    if(stream.current){
      stream.current.mute(state.muted)
      if(state.phase!=='speaking')move(state.muted?'muted':activeRun.current?'waiting':'listening')
      return
    }
    if(state.muted && ['starting','listening','recognizing','muted'].includes(state.phase)){
      window.clearTimeout(state.timer)
      move('muted')
      capture.current?.cancel()
    }else if(!state.muted && state.phase==='muted') resume()
  }
  async function submit(text:string,receipt?:string,delegated?:string){
    const generation=state.generation
    const owner=state.owner
    const account=callAccount.current
    if(!account)return
    if(withoutChatPassword(text)!==undefined || text.startsWith('/')||account.route.textOnly&&text.startsWith('@')){
      fail(tr('请在输入框中检查指令','Please review the instruction in the composer'))
      return
    }
    move('waiting')
    setPending(true)
    stream.current?.setBusy(true)
    if(!delegated)record(old=>[...old,{text}])
    try{
      const bridge=getBotBridge(), request_id=crypto.randomUUID()
      if(activeRun.current){
        const run=activeRun.current
        const path='/'+owner+'/runs/'+run
        setSteering(true)
        try{
          await account.api(path+'/steer','POST',{request_id,prompt:text})
          if(state.generation!==generation)return
          void bridge?.wakeBotJob?.(run).catch(()=>{})
          if(delegated)delegation.current=delegated
          void latest.current.refresh()
          return
        }catch(error){
          // Only an explicit rejection plus a confirmed finished turn permits
          // a new submission. A lost acknowledgement is not a rejection.
          if(!(error instanceof TurnClosed)||state.generation!==generation)throw error
          const previous=await account.api<Run>(path)
          if(state.generation!==generation)return
          if(previous.id!==run||previous.status!=='done'||previous.updates?.some(u=>u.id===request_id))throw error
          if(delegation.current&&previous.answer)stream.current?.result(delegation.current,previous.answer)
          delegation.current=activeRun.current=''
          track('')
        }finally{
          if(state.generation===generation)setSteering(false)
        }
      }
      let files=selection.current
      if(files&&(latest.current.bot!==owner||files.length!==latest.current.selection?.length||
          files.some((f,i)=>{
            const other=latest.current.selection?.[i]
            return other?.upload_id!==f.upload_id||other?.name!==f.name||other?.content!==f.content||other?.window!==f.window
          }))){
        stop();return
      }
      if(files&&latest.current.prepareSelection){
        files=await latest.current.prepareSelection()
        if(state.generation!==generation)return
        if(latest.current.bot!==owner||callAccount.current!==account){stop();return}
      }
      const {other,fixed,device,mode,agentModel}=account.route
      const base={attachment:files?.[0],files:files?.slice(1),prompt:text,request_id,voice_call:state.callId}
      let id:string
      if(native.current){
        if(!receipt||!bridge?.sendVoiceTurn)throw Error(tr('语音验证失败','Speech verification failed'))
        id=await bridge.sendVoiceTurn(owner,latest.current.route.token,state.callId,text,receipt,request_id)
      }else if(other){
        if(!device||device!==await bridge?.botDevice?.())throw Error(tr('发起设备已改变','Sending device changed'))
        if(state.generation!==generation)return
        id=(await account.api<Run>('/'+owner+'/dispatch-computer','POST',{...base,
          computer:{origin:device,platform:bridge?.platform,device:other.device,adapter:other.adapter,profile:other.profile}})).id
      }else{
        id=(await account.api<Run>('/'+owner+'/send','POST',{...base,mode,binding_version:fixed?.version,
          ...(mode==='agent'&&agentModel?{agent_model:agentModel}:{}),
          ...(device&&fixed&&device!==fixed.device?{desktop:device,platform:bridge?.platform}:{})})).id
      }
      if(!id)throw Error(tr('任务未接收','No task receipt'))
      if(latest.current.bot===owner)files?.forEach(f=>latest.current.consumed(f))
      if(state.generation!==generation)return
      selection.current=undefined
      activeRun.current=id
      delegation.current=delegated||''
      track(id)
      await latest.current.refresh()
    } catch(e){
      if(state.generation===generation){
        if(latest.current.bot===owner&&!latest.current.value)latest.current.setValue(text)
        fail(e)
      }
    }
  }
  function handle(event:SpeechRuntimeEvent){
    if(state.phase==='idle'||state.phase==='muted')return
    if(event.state==='error' && state.phase==='speaking'){
      fail(event.error || tr('语音不可用','Voice unavailable'))
      return
    }
    if(state.phase==='speaking'){
      if(event.state==='speaking')state.spoken=true
      if(event.state==='idle' && (event.model==='tts'||state.spoken)) resume()
      return
    }
    if(state.phase==='waiting'||event.model==='tts')return
    if(event.state!=='final')return
    const text=event.text?.trim()||''
    if(state.call){
      if(text)void submit(text)
      else resume()
      return
    }
    stream.current?.cancel()
    stream.current=undefined
    caption('');volume(0)
    move('idle')
    if(!text)return fail(tr('未识别到语音，请靠近麦克风再试一次。','No speech recognized. Move closer to the microphone and try again.'))
    // A textarea without maxlength reports -1. Never truncate the existing draft.
    const limit=input.current?.maxLength??-1
    const value=state.base.slice(0,state.from)+text+state.base.slice(state.to)
    if(limit>=0&&value.length>limit)
      return fail(tr('文字超过输入上限，已保留原草稿。','Text exceeds the limit. Your original draft was kept.'))
    latest.current.setValue(value)
    requestAnimationFrame(()=>{
      input.current?.focus()
      input.current?.setSelectionRange(state.from+text.length,state.from+text.length)
    })
  }
  const handler=useRef(handle)
  handler.current=handle
  useEffect(()=>{
    const speech=runtime()
    const sync=()=>{
      enable(process.env.NEXT_PUBLIC_WTT_SPEECH_ENABLED!=='0' && !!navigator.mediaDevices?.getUserMedia && !!window.AudioWorkletNode)
      const list=window.speechSynthesis?.getVoices() || []
      setVoices(list.filter(v=>/^(zh|cmn|en)/i.test(v.lang)).slice(0,100))
    }
    sync()
    const off=speech.subscribe(event=>{if(event.model==='tts')handler.current(event)})
    window.addEventListener('wtt-native-speech-ready',sync)
    window.speechSynthesis?.addEventListener('voiceschanged',sync)
    window.addEventListener('pagehide',stop)
    return ()=>{
      off();stop()
      window.removeEventListener('pagehide',stop)
      window.removeEventListener('wtt-native-speech-ready',sync)
      window.speechSynthesis?.removeEventListener('voiceschanged',sync)
    }
    // A call survives chat navigation, but not logout or navigation away from Bot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[props.chatCache])
  useEffect(()=>{
    if(!state.call && state.owner!==bot)stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[bot])
  useEffect(()=>{
    if(!call)return
    const timer=setInterval(()=>tick(Math.floor((Date.now()-state.started)/1000)),1000)
    return ()=>clearInterval(timer)
  },[call,state])
  const detached=call && state.owner!==bot
  const ongoing=props.runs.findLast(r=>active(r.status))
  const latestRun=ongoing||props.runs.at(-1)
  const watching=!!latestRun&&!detached&&call&&phase!=='starting'&&
    !latestRun.steps.some(s=>s.name==='live_chat')&&
    (processing(latestRun)||Date.parse(latestRun.updated)>=state.started||observed.current.startsWith(latestRun.id+':'))
  const revision=watching&&latestRun?[latestRun.id,latestRun.status,latestRun.steps.length,latestRun.updates?.length].join(':'):''
  useEffect(()=>{
    if(!revision||!latestRun||!stream.current?.duplex||observed.current===revision)return
    const run=latestRun
    // Reuse the normal Chat stream. Do not poll a second time for voice.
    if(!activeRun.current&&processing(run)&&!pending){
      activeRun.current=run.id
      track(run.id)
    }
    const notify=()=>{
      observed.current=revision
      if(!delegation.current||processing(run))stream.current?.activity(run.id)
    }
    if(!processing(run)){notify();return}
    const timer=window.setTimeout(notify,350)
    return ()=>window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[revision,pending])
  const [background,setBackground]=useState<Run>()
  const visible=props.runs.find(run=>run.id===runId)
  const needsReply=!!runId && (detached || !visible)
  useEffect(()=>{
    if(!needsReply)return
    const owner=state.owner
    const generation=state.generation
    let closed=false
    let timer:number
    let errors=0
    let progress=''
    const expired=()=>closed || generation!==state.generation || activeRun.current!==runId
    async function check(){
      if(expired())return
      try{
        const answer=await latest.current.api<Run>('/'+owner+'/runs/'+runId)
        if(expired())return
        errors=0
        if(processing(answer)){
          const next=answer.status+':'+answer.steps.length
          if(progress!==next){
            progress=next
            stream.current?.activity(answer.id)
          }
        }else{
          setBackground(answer)
          return
        }
      }catch(error){
        if(expired())return
        if(++errors>=3)return fail(error)
      }
      timer=window.setTimeout(check,errors?3000:1500)
    }
    void check()
    return ()=>{closed=true;window.clearTimeout(timer)}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[needsReply,runId])
  const reply=visible|| (background?.id===runId?background:undefined)
  useEffect(()=>{
    if(steering||!reply||reply.id!==activeRun.current||processing(reply))return
    activeRun.current=''
    stream.current?.setBusy(false)
    setPending(false)
    track('')
    if(stream.current?.duplex&&!delegation.current){
      stream.current.activity(reply.id)
      resume()
      return
    }
    if(reply.status!=='done'){
      if(stream.current?.duplex&&delegation.current){
        stream.current.result(delegation.current,JSON.stringify({status:reply.status,
          message:reply.status==='approval'?tr('请查看待确认的操作','Review the pending action'):reply.answer}))
        delegation.current=''
        resume()
        return
      }
      fail(reply.status==='approval'?tr('请查看待确认的操作','Review the pending action'):reply.answer||tr('通话中断','Call interrupted'))
      return
    }
    const answer=cleanSpeechText(reply.answer)
    if(stream.current?.duplex&&delegation.current){
      stream.current.result(delegation.current,reply.answer||tr('任务已结束','Task finished'))
      delegation.current=''
      resume()
      return
    }
    record(old=>[...old,{text:reply.answer}])
    if(!answer){resume();return}
    move('speaking')
    state.spoken=false
    void say(answer).catch(fail)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[reply,steering])
  const activeVoice=phase!=='idle'&&!detached
  const dictating=activeVoice&&!call
  const button=(label:string,icon:React.ReactNode,click:()=>void,selected=false)=>
    <button type="button" className={s.icon} title={label} aria-label={label} aria-pressed={selected} onClick={click}>{icon}</button>
  const labels={idle:'',starting:tr('连接中…','Connecting…'),listening:tr('正在听','Listening'),recognizing:tr('识别中','Transcribing'),
    waiting:tr('思考中','Thinking'),speaking:tr('正在说话','Speaking'),muted:muted?tr('已静音','Muted'):'…'}
  const canQuickCall=ready&&!!bot&&!call&&!activeVoice&&!props.blocked&&!props.callBlocked
  const startAttrs={'data-voice-start':bot,'data-binding-version':props.route.fixed?.version}
  const controls=<>
    <button type="button" className={s.icon} onMouseDown={e=>e.preventDefault()}
      data-composer-control="dictate" title={tr('开始语音输入','Start voice input')}
      aria-label={tr('开始语音输入','Start voice input')} disabled={!bot||props.blocked||activeVoice} onClick={()=>start(false)}><Mic size={18}/></button>
    <button type="button" className={s.icon} onMouseDown={e=>e.preventDefault()}
      {...startAttrs} data-composer-control="call" title={tr('发起语音聊天','Start voice chat')}
      aria-label={tr('发起语音聊天','Start voice chat')} disabled={!bot||props.blocked||props.callBlocked||activeVoice} onClick={()=>start(true,props.selection)}><AudioLines size={18}/></button>
  </>
  const bar=activeVoice && <div className={s.voiceBar} data-phase={phase}>
    {(partial||spoken||pending&&turns.length>0)&&<div className={s.liveCaption} aria-live="polite"
      ref={el=>{if(el)el.scrollTop=el.scrollHeight}} data-interim={!!partial}>
      {partial||spoken||turns.at(-1)?.text}
    </div>}
    {transcript && <div className={s.transcript} role="log" aria-label={tr('通话记录','Show transcript')}>
      {turns.length?turns.map((line,index)=><p key={index}>{line.text}</p>):<small>{tr('暂无通话记录','No transcript yet')}</small>}</div>}
    {settings && !stream.current?.duplex && <div className={s.form} data-voice-settings>
      <label>{tr('声音','Voice')}<span className={s.voiceSelect}><select value={options.voice} onChange={e=>change({...options,voice:e.target.value})}>
        <option value="">{tr('系统默认','System default')}</option>
        {voices.map(v=><option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
      </select><ChevronDown size={14}/></span></label>
      <label>{tr('语言','Language')}<span className={s.voiceSelect}><select value={options.lang} onChange={e=>change({...options,lang:e.target.value,voice:''})}>
        <option value="">{tr('自动','Auto')}</option><option value="zh-CN">中文</option><option value="en-US">English</option>
      </select><ChevronDown size={14}/></span></label>
      <label>{tr('语速','Speed')} · {options.rate}x<input type="range" min=".6" max="1.6" step=".1" value={options.rate}
        style={{'--range-progress':(options.rate-.6)*100+'%'} as CSSProperties}
        onChange={e=>change({...options,rate:+e.target.value})}/></label>
    </div>}
    <div className={s.voiceRow}>
      <div className={s.liveMeter} aria-hidden>{[.32,.72,1,.54,.83,.4].map((k,i)=>
        <i key={i} style={{height:3+level*k*22}}/>)}</div>
      <span role="status">{labels[phase]}</span>
      {call ? <>
        <time>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</time>
        {phase==='speaking' && button(tr('跳过朗读','Skip reply'),<SkipForward/>,()=>{stream.current?.silence();resume();stopAudio()})}
        {button(tr('通话记录','Show transcript'),<Captions/>,()=>{configure(false);read(!transcript)},transcript)}
        {!stream.current?.duplex && button(tr('语音设置','Voice settings'),<Settings2/>,()=>{read(false);configure(!settings)},settings)}
        {button(muted?tr('取消静音','Unmute'):tr('静音','Mute'),muted?<MicOff/>:<Mic/>,toggleMute,muted)}
        <button type="button" className={s.hangup} aria-label={tr('挂断','Hang up')} title={tr('挂断','Hang up')} onClick={stop}><PhoneOff size={17}/></button>
      </> : <>
        {button(tr('取消语音输入','Cancel voice input'),<X/>,stop)}
        {phase==='listening' && button(tr('结束语音输入','Finish voice input'),<Check/>,()=>{
          if(stream.current)stream.current.finish()
          else void capture.current?.finish()
        })}
      </>}
    </div>
  </div>
  const banner=(name:string,back:()=>void)=>detached&&<div className={s.callBanner} data-phase={phase}>
    <button type="button" aria-label={tr('返回通话','Return to call')} onClick={back}>
      <AudioLines size={16}/><b>{name}</b><span>{labels[phase]}</span>
      <time>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</time>
    </button>
    {bot&&!props.blocked&&!props.callBlocked&&<button type="button" className={s.icon} {...startAttrs}
      aria-label={tr('切换通话到当前 Bot','Switch call to this Bot')} onClick={()=>{
      stop()
      start(true)
    }}><ArrowRightLeft/></button>}
    {button(muted?tr('取消静音','Unmute'):tr('静音','Mute'),muted?<MicOff/>:<Mic/>,toggleMute,muted)}
    <button type="button" className={s.hangup} aria-label={tr('挂断','Hang up')} onClick={stop}><PhoneOff size={16}/></button>
  </div>
  return {controls,canQuickCall,bar,call:call&&!detached,owner:call?state.owner:'',phase,banner,dictating,active:activeVoice,stop,
    closePanel:()=>{if(!activeVoice||!(settings||transcript))return false;configure(false);read(false);return true},
    quickCall:(screen?:Props['selection'])=>start(true,screen??props.selection),
    dictate:()=>{if(!activeVoice)start(false);else if(dictating&&phase==='listening')void (stream.current||capture.current)?.finish()}}
}
