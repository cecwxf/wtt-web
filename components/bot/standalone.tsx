'use client'

import dynamic from 'next/dynamic'
import {useEffect} from 'react'
import {getBotBridge} from '@/lib/desktop'
import {useSession} from 'next-auth/react'
import {useI18n} from '@/lib/i18n-provider'
import BotWelcome from './welcome'

const loadChat = () => import('./home')
const Chat = dynamic(() => import('./home'),{ssr:false})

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
  if(!session?.accessToken)return <BotWelcome tr={tr} loading={status==='loading'}/>
  return <Chat standalone/>
}
