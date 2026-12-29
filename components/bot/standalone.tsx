'use client'

import dynamic from 'next/dynamic'
import {useEffect} from 'react'
import {getBotBridge,getDesktopBridge} from '@/lib/desktop'
import {useSession} from 'next-auth/react'
import {useI18n} from '@/lib/i18n-provider'
import BotWelcome from './welcome'
import LoginComposer from './login-composer'

const loadChat = () => import('./home')
const Chat = dynamic(() => import('./home'),{ssr:false,loading:()=><LoadingChat/>})

function LoadingChat() {
  const {locale}=useI18n()
  return <LoginComposer tr={(zh,en)=>locale==='en'?en:zh}/>
}

export default function BotStandalone(){
  const {data:session,status}=useSession()
  const {locale}=useI18n()
  const tr=(zh:string,en:string)=>locale==='en'?en:zh
  useEffect(()=>{
    if(status!=='unauthenticated')return
    const bridge = getBotBridge()
    bridge?.botReady?.()
    if(bridge)void loadChat().catch(()=>{})
  },[status])
  useEffect(()=>{
    if(session?.accessToken)getDesktopBridge()?.auth?.sessionRendered?.()
  },[session?.accessToken])
  if(!session?.accessToken)return <BotWelcome tr={tr} loading={status==='loading'}/>
  return <Chat standalone/>
}
