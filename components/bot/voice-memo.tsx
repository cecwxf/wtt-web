'use client'

import {useEffect,useRef,useState} from 'react'
import {Captions,LoaderCircle,Pause,Play,Volume2} from 'lucide-react'
import {getDesktopBridge} from '@/lib/desktop'
import {cleanSpeechText} from '@/lib/speech/runtime'
import Markdown from './markdown'
import type {Tr} from './model'
import {canSpeakOnline,spokenAudio} from './speech-output'
import s from './bot.module.css'

const startEvent='wtt-bot-reply-audio'

export function VoiceMemo({bot,token,text,tr,blocked=false}:{bot:string;token:string;text:string;tr:Tr;blocked?:boolean}){
  const [state,set]=useState<'idle'|'loading'|'playing'|'paused'>('idle')
  const [show,showText]=useState(false)
  const [error,fail]=useState(false)
  const playback=useRef<HTMLAudioElement>()
  const utterance=useRef<SpeechSynthesisUtterance>()
  const request=useRef<AbortController>()
  const url=useRef('')
  function stop(reset=true){
    request.current?.abort()
    request.current=undefined
    if(utterance.current){
      utterance.current.onend=null;utterance.current.onerror=null
      window.speechSynthesis.cancel()
      utterance.current=undefined
    }
    if(playback.current){
      playback.current.pause()
      playback.current.onended=null;playback.current.onerror=null
      playback.current=undefined
    }
    if(url.current){URL.revokeObjectURL(url.current);url.current=''}
    if(reset)set('idle')
  }
  useEffect(()=>{
    const replace=(e:Event)=>{if((e as CustomEvent).detail!==playback&&
      (playback.current||utterance.current||request.current))stop()}
    window.addEventListener(startEvent,replace)
    return ()=>{window.removeEventListener(startEvent,replace);stop(false)}
  },[bot,text])
  useEffect(()=>{if(blocked)stop()},[blocked])
  async function play(blob:Blob){
    url.current=URL.createObjectURL(blob)
    const audio=playback.current=new Audio(url.current)
    audio.onended=()=>stop()
    audio.onerror=()=>{stop();fail(true)}
    await audio.play()
    if(playback.current===audio)set('playing')
  }
  async function toggle(){
    if(state==='loading'||blocked)return
    if(state==='playing'){
      playback.current?.pause()
      if(utterance.current)window.speechSynthesis.pause()
      set('paused');return
    }
    if(state==='paused'){
      window.dispatchEvent(new CustomEvent(startEvent,{detail:playback}))
      try{
        if(playback.current)await playback.current.play()
        else if(utterance.current)window.speechSynthesis.resume()
        set('playing')
      }catch{stop();fail(true)}
      return
    }
    const value=cleanSpeechText(text)
    if(!value)return
    const words=Array.from(value).slice(0,3000).join('')
    window.dispatchEvent(new CustomEvent(startEvent,{detail:playback}))
    const req=request.current=new AbortController()
    fail(false);set('loading')
    try{
      if(canSpeakOnline(words)){
        try{
          const audio=await spokenAudio(bot,token,words,'luna',req.signal)
          if(!req.signal.aborted)await play(audio)
          return
        }catch{
          if(req.signal.aborted)return
          request.current=undefined
          stop(false)
          request.current=req
        }
      }
      if(req.signal.aborted)return
      const voices=window.speechSynthesis?.getVoices()||[]
      const lang=/[\u3400-\u9fff]/.test(words)?'zh-CN':'en-US'
      const chosen=voices.find(v=>v.lang.startsWith(lang.slice(0,2))||lang==='zh-CN'&&v.lang.startsWith('cmn'))
      if(chosen||!getDesktopBridge()?.synthesizeSpeech){
        if(!window.speechSynthesis)throw Error()
        const u=utterance.current=new SpeechSynthesisUtterance(words)
        u.lang=lang
        u.voice=chosen||null
        u.onstart=()=>{if(utterance.current===u)set('playing')}
        u.onend=()=>{if(utterance.current===u)stop()}
        u.onerror=()=>{if(utterance.current===u){stop();fail(true)}}
        window.speechSynthesis.speak(u)
      }else{
        const bytes=await getDesktopBridge()!.synthesizeSpeech!(Array.from(words).slice(0,250).join(''),'',1)
        if(!req.signal.aborted)await play(new Blob([new Uint8Array(bytes)],{type:'audio/wav'}))
      }
    }catch{if(!req.signal.aborted){stop();fail(true)}}
  }
  if(!cleanSpeechText(text))return null
  const label=state==='playing'?tr('暂停朗读','Pause reading'):tr('播放朗读','Read aloud')
  return <div className={s.memo}>
    <button className={s.icon} type="button" aria-label={label} title={label} disabled={blocked||state==='loading'} onClick={()=>void toggle()}>
      {state==='loading'?<LoaderCircle size={16}/>:state==='playing'?<Pause size={16}/>:state==='paused'?<Play size={16}/>:<Volume2 size={16}/>}
    </button>
    {(state!=='idle'||show)&&<button className={s.icon} type="button" aria-label={tr('朗读文字稿','Reading transcript')}
      title={tr('朗读文字稿','Reading transcript')} aria-expanded={show} onClick={()=>showText(!show)}><Captions size={16}/></button>}
    {error&&<small role="alert">{tr('无法播放朗读','Could not play audio')}</small>}
    {show&&<div className={s.memoTranscript}><Markdown text={text}/></div>}
  </div>
}
