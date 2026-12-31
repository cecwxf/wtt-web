'use client'

import {useEffect,useRef,useState} from 'react'
import {Captions,LoaderCircle,Pause,Play,Volume2} from 'lucide-react'
import {getBotBridge,getDesktopBridge} from '@/lib/desktop'
import {cleanSpeechText} from '@/lib/speech/runtime'
import Markdown from './markdown'
import type {Tr} from './model'
import {canSpeakOnline,spokenAudio} from './speech-output'
import {useBotRequest} from './transport'
import s from './bot.module.css'

const startEvent='wtt-bot-reply-audio'

export function VoiceMemo({bot,text,tr,blocked=false}:{bot:string;text:string;tr:Tr;blocked?:boolean}){
  const send=useBotRequest()
  const [state,set]=useState<'idle'|'loading'|'playing'|'paused'>('idle')
  const [show,showText]=useState(false)
  const [error,fail]=useState(false)
  const playback=useRef<HTMLAudioElement>()
  const utterance=useRef<SpeechSynthesisUtterance>()
  const restartClause=useRef<()=>void>()
  const request=useRef<AbortController>()
  const url=useRef('')
  const startTimeout=useRef<number>()
  function stop(reset=true){
    request.current?.abort()
    request.current=undefined
    restartClause.current=undefined
    window.clearTimeout(startTimeout.current)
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
  async function play(blob:Blob,ended=()=>stop()){
    url.current=URL.createObjectURL(blob)
    const audio=playback.current=new Audio(url.current)
    audio.onended=ended
    audio.onerror=()=>{stop();fail(true)}
    await audio.play()
    if(playback.current===audio)set('playing')
  }
  async function toggle(){
    if(state==='loading'||blocked)return
    if(state==='playing'){
      playback.current?.pause()
      if(utterance.current&&restartClause.current){
        // Speech Dispatcher may emit end or canceled instead of pause.
        utterance.current=undefined
        window.speechSynthesis.cancel()
      }else if(utterance.current)window.speechSynthesis.pause()
      set('paused');return
    }
    if(state==='paused'){
      window.dispatchEvent(new CustomEvent(startEvent,{detail:playback}))
      try{
        if(restartClause.current){set('loading');restartClause.current();return}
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
          const audio=await spokenAudio(bot,send,words,'luna',req.signal)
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
      const synthesize=getDesktopBridge()?.synthesizeSpeech||window.wttBotWindow?.synthesizeSpeech
      if(chosen||lang==='zh-CN'||!synthesize){
        if(!window.speechSynthesis)throw Error()
        const chunked=getBotBridge()?.platform==='linux'
        const parts=chunked?words.match(new RegExp('.{1,48}(?:[，。；！？,;!?]|\\s|$)|.{1,48}','gu'))||[words]:[words]
        const speak=(index:number)=>{
          if(req.signal.aborted)return
          if(index>=parts.length){stop();return}
          const u=utterance.current=new SpeechSynthesisUtterance(parts[index])
          u.lang=lang
          u.voice=chosen||null
          if(chunked)restartClause.current=()=>speak(index)
          const failed=()=>{if(utterance.current===u){stop();fail(true)}}
          startTimeout.current=window.setTimeout(failed,8000)
          u.onstart=()=>{if(utterance.current===u){window.clearTimeout(startTimeout.current);set('playing')}}
          u.onend=()=>{if(utterance.current===u){window.clearTimeout(startTimeout.current);speak(index+1)}}
          u.onerror=failed
          try{window.speechSynthesis.speak(u)}catch{failed()}
        }
        speak(0)
      }else{
        const chars=Array.from(words)
        const next=async(offset:number)=>{
          if(req.signal.aborted)return
          if(offset>=chars.length){stop();return}
          if(url.current){URL.revokeObjectURL(url.current);url.current=''}
          set('loading')
          let end=Math.min(offset+240,chars.length)
          if(end<chars.length){
            const space=chars.lastIndexOf(' ',end)
            if(space>offset)end=space+1
          }
          try{
            const bytes=await synthesize(chars.slice(offset,end).join(''),'',1)
            if(!req.signal.aborted)await play(new Blob([new Uint8Array(bytes)],{type:'audio/wav'}),()=>void next(end))
          }catch{if(!req.signal.aborted){stop();fail(true)}}
        }
        await next(0)
      }
    }catch{if(!req.signal.aborted){stop();fail(true)}}
  }
  if(!cleanSpeechText(text))return null
  const label=state==='playing'?tr('暂停朗读','Pause reading'):tr('播放朗读','Read aloud')
  return <div className={s.memo} data-reading={state!=='idle'||show||error}>
    <button className={s.icon} type="button" aria-label={label} title={label} disabled={blocked||state==='loading'} onClick={()=>void toggle()}>
      {state==='loading'?<LoaderCircle size={16}/>:state==='playing'?<Pause size={16}/>:state==='paused'?<Play size={16}/>:<Volume2 size={16}/>}
    </button>
    {(state!=='idle'||show)&&<button className={s.icon} type="button" aria-label={tr('朗读文字稿','Reading transcript')}
      title={tr('朗读文字稿','Reading transcript')} aria-expanded={show} onClick={()=>showText(!show)}><Captions size={16}/></button>}
    {error&&<small role="alert">{tr('无法播放朗读','Could not play audio')}</small>}
    {show&&<div className={s.memoTranscript}><Markdown text={text}/></div>}
  </div>
}
