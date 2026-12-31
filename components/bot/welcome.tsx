'use client'

import { ArrowUpRight, LoaderCircle } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { WttLogo } from '@/components/ui/wtt-logo'
import { getDesktopBridge, type DesktopSignInResult } from '@/lib/desktop'
import LoginComposer from './login-composer'
import { useBotLoginDraft } from './login-draft'
import type {Tr} from './model'
import s from './welcome.module.css'

export default function BotWelcome({tr,loading}:{tr:Tr;loading:boolean}){
  const [pending,setPending]=useState(false)
  const [phase,setPhase]=useState<string>()
  const [saved,setSaved]=useState(false)
  const [reopen,setReopen]=useState(false)
  const [restoreFailures,setRestoreFailures]=useState(0)
  const [slowCheck,setSlowCheck]=useState(false)
  const checking=loading&&!slowCheck
  const [error,setError]=useState<DesktopSignInResult['errorCode']>()
  const running=useRef(false)
  const cancelled=useRef(false)
  const resuming=useRef(false)
  const clearDraft=useBotLoginDraft()?.write
  useEffect(()=>{
    if(!loading||!getDesktopBridge()?.auth?.reopen)return
    const timer=setTimeout(()=>setSlowCheck(true),3500)
    return ()=>clearTimeout(timer)
  },[loading])
  const login=useCallback(async (restore=false)=>{
    if(running.current||resuming.current)return
    const auth=getDesktopBridge()?.auth
    if(!auth){
      const back=location.pathname+location.search
      location.assign('/mobile/login?'+new URLSearchParams({callbackUrl:back}))
      return
    }
    running.current=true
    if(!restore){clearDraft?.('');setRestoreFailures(0)}
    cancelled.current=false
    setPending(true)
    setPhase(restore?'restoring':auth.reopen?'starting':'browser')
    setError(undefined)
    try{
      // Only resume a newly saved account. A failed switch must never restore
      // the previous user or carry the new user's draft into their session.
      const first=!restore&&!!auth.reopen&&(await auth.status().catch(()=>null))?.hasSavedAccount===false
      if(cancelled.current)return
      const result=restore?await auth.restore():await auth.login('wtt')
      if(!result.ok&&!cancelled.current&&result.errorCode!=='cancelled'){
        const state=result.errorCode==='session_expired'?null:await auth.status().catch(()=>null)
        if(cancelled.current)return
        if(result.errorCode==='network'&&(restore||(first&&state?.hasSavedAccount)))setRestoreFailures(n=>n+1)
        else clearDraft?.('')
        setError(result.errorCode ?? 'failed')
        if(result.errorCode==='session_expired')setSaved(false)
        else if(state)setSaved(state.hasSavedAccount)
      }
    }catch{clearDraft?.('');if(!cancelled.current)setError('failed')}
    finally{running.current=false;setPending(false)}
  },[clearDraft])
  useEffect(()=>{
    const auth=getDesktopBridge()?.auth
    if(checking||!auth)return
    let active=true
    setReopen(!!auth.reopen)
    void auth.status().then(state=>{
      if(!active)return
      setSaved(state.hasSavedAccount)
      if(auth.reopen&&state.pending&&!running.current){
        resuming.current=true
        setPending(true)
        setPhase(state.phase)
      }else if(auth.reopen&&state.hasSavedAccount&&!state.pending)void login(true)
    }).catch(()=>{})
    return ()=>{active=false}
  },[checking,login])
  useEffect(()=>{
    if(checking||pending||!saved||!reopen||!restoreFailures||error!=='network')return
    const retry=()=>{if(navigator.onLine&&!cancelled.current)void login(true)}
    window.addEventListener('online',retry)
    const timer=setTimeout(retry,Math.min(300000,5000*2**(restoreFailures-1)))
    return ()=>{clearTimeout(timer);window.removeEventListener('online',retry)}
  },[checking,pending,saved,reopen,restoreFailures,error,login])
  useEffect(()=>{
    const auth=getDesktopBridge()?.auth
    if(!pending||!auth?.reopen)return
    let active=true
    const off=auth.onPhase?.(current=>{if(active&&current!=='idle')setPhase(current)})
    const timer=setInterval(()=>void auth.status().then(state=>{
      if(!active)return
      if(state.phase&&state.phase!=='idle')setPhase(state.phase)
      if(!state.pending&&resuming.current){
        if(!state.hasSavedAccount)clearDraft?.('')
        resuming.current=false
        setPhase(undefined)
        setPending(false)
        setSaved(state.hasSavedAccount)
      }
    }).catch(()=>{}),450)
    return ()=>{active=false;off?.();clearInterval(timer)}
  },[pending,clearDraft])
  const text=phase==='restoring'?tr('正在恢复会话','Restoring your session'):
    phase==='connecting'?tr('正在进入聊天','Opening your chat'):
    phase==='browser'?tr('等待浏览器登录','Waiting for browser'):
    tr('正在打开浏览器','Opening your browser')
  const warning=error==='network'?tr('连接中断，请检查网络后重试。','Connection interrupted. Check your network and retry.'):
    error==='expired'?tr('本次登录已过期，请重新登录。','This sign-in expired. Try again.'):
    error==='session_expired'?tr('会话已过期，请重新登录。','Your session expired. Sign in again.'):
    error==='browser_unavailable'?tr('无法打开默认浏览器。请检查系统设置后重试。','Could not open your default browser. Check system settings and retry.'):
    error?.startsWith('credential_storage_')?tr('无法读取或保存本机会话，请检查应用数据目录。','Could not read or save the session. Check the app data folder.'):
    tr('登录未完成，请重试。','Sign-in did not complete. Try again.')
  if(phase==='connecting'&&!error)return <LoginComposer tr={tr}/>
  return <main className={s.screen} aria-label="WTT Bot">
    <section className={s.content}>
      <WttLogo size={68}/>
      <h1>WTT Bot</h1>
      {checking?<LoaderCircle className={s.spin} size={19} aria-label={tr('加载中','Loading')}/>:
      <div className={s.actions} aria-busy={pending}>
        <button className={s.primary} type="button" disabled={pending} onClick={()=>void login()}>
          {pending?<><LoaderCircle className={s.spin} size={15}/>{text}</>:
          <>{tr('登录','Sign in')}<ArrowUpRight size={16}/></>}
        </button>
        {pending?<div className={s.links}>
          {phase==='browser'&&reopen&&<button className={s.secondary} onClick={()=>void getDesktopBridge()?.auth?.reopen?.().then(()=>setError(undefined)).catch(()=>setError('browser_unavailable'))}>
            {tr('重新打开浏览器','Open browser again')}
          </button>}
          <button className={s.secondary} onClick={()=>{cancelled.current=true;clearDraft?.('');void getDesktopBridge()?.auth?.cancel().catch(()=>{})}}>{tr('取消','Cancel')}</button>
        </div>: saved&&<button className={s.secondary} onClick={()=>void login(true)}>{tr('恢复会话','Restore session')}</button>}
        {error&&<p className={s.error} role="alert">{warning}</p>}
      </div>}
    </section>
  </main>
}
