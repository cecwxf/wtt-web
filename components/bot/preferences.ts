import { useEffect, useState } from 'react'

const key = 'wtt.bot.preferences.v1'
export const accents = {bot:'', blue:'#2386ff',green:'#00aa77',orange:'#ec7115',pink:'#e44382',violet:'#8960df',gray:'#83838b'}
export type Preferences = {
  theme:'system'|'dark'|'light'
  language:'system'|'zh'|'en'|'wtt'
  accent:keyof typeof accents
  spell:boolean
  modifiedEnter:boolean
  microphone:string
  quickVoice:boolean
  pointVoice:boolean
  motion:boolean
  taskAlerts:boolean
}
const defaults:Preferences={theme:'system',language:'wtt',accent:'bot',spell:true,
  modifiedEnter:false,microphone:'',quickVoice:false,pointVoice:false,motion:true,taskAlerts:false}
function read():Preferences{
  try{
    const data=JSON.parse(localStorage.getItem(key)||'{}')
    return {...defaults,...data}
  }catch{return defaults}
}
export function usePreferences(){
  const [prefs,set]=useState(read)
  const [dark,change]=useState(()=>matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(()=>{
    const media=matchMedia('(prefers-color-scheme: dark)')
    const scheme=()=>change(media.matches)
    const sync=(event:StorageEvent)=>{if(event.key===key||event.key===null)set(read())}
    media.addEventListener('change',scheme)
    window.addEventListener('storage',sync)
    return ()=>{media.removeEventListener('change',scheme);window.removeEventListener('storage',sync)}
  },[])
  function update(patch:Partial<Preferences>){
    const next={...prefs,...patch}
    set(next)
    try{localStorage.setItem(key,JSON.stringify(next))}catch{/* session only */}
  }
  return {prefs,update,dark:prefs.theme==='system'?dark:prefs.theme==='dark'}
}

export function sendsMessage(e:React.KeyboardEvent, modified:boolean){
  return e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&!e.repeat&&
    (modified ? (e.metaKey||e.ctrlKey) : !matchMedia('(pointer: coarse)').matches)
}
