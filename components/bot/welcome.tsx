'use client'

import { ArrowUpRight, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { WttLogo } from '@/components/ui/wtt-logo'
import { getDesktopBridge } from '@/lib/desktop'
import type {Tr} from './model'
import s from './welcome.module.css'

export default function BotWelcome({tr,loading}:{tr:Tr;loading:boolean}){
  const [pending,setPending]=useState(false)
  const [saved,setSaved]=useState(false)
  const [error,setError]=useState('')
  useEffect(()=>{
    if(loading)return
    let active=true
    void getDesktopBridge()?.auth?.status().then(status=>{if(active)setSaved(status.hasSavedAccount)}).catch(()=>{})
    return ()=>{active=false}
  },[loading])
  async function login(restore=false){
    const auth=getDesktopBridge()?.auth
    if(!auth){
      const back=location.pathname+location.search
      location.assign('/mobile/login?'+new URLSearchParams({callbackUrl:back}))
      return
    }
    setPending(true)
    setError('')
    try{
      const result=restore?await auth.restore():await auth.login('wtt')
      if(!result.ok)setError(tr('登录未完成，请重试。','Sign-in was not completed. Try again.'))
    }catch{setError(tr('无法登录，请重试。','Unable to sign in. Try again.'))}
    finally{setPending(false)}
  }
  return <main className={s.screen} aria-label="WTT Bot">
    <section className={s.content}>
      <WttLogo size={68}/>
      <h1>WTT Bot</h1>
      {loading?<LoaderCircle className={s.spin} size={19} aria-label={tr('加载中','Loading')}/>:
      <div className={s.actions}>
        <button className={s.primary} type="button" disabled={pending} onClick={()=>void login()}>
          {pending?<><LoaderCircle className={s.spin} size={15}/>{tr('等待浏览器登录','Waiting for browser')}</>:
          <>{tr('登录','Sign in')}<ArrowUpRight size={16}/></>}
        </button>
        {pending?<button className={s.secondary} onClick={()=>void getDesktopBridge()?.auth?.cancel()}>{tr('取消','Cancel')}</button>:
        saved&&<button className={s.secondary} onClick={()=>void login(true)}>{tr('恢复登录','Restore session')}</button>}
        {error&&<p className={s.error} role="alert">{error}</p>}
      </div>}
    </section>
  </main>
}
