'use client'

import dynamic from 'next/dynamic'
import {useSession} from 'next-auth/react'
import {useI18n} from '@/lib/i18n-provider'
import BotWelcome from './welcome'

const Chat = dynamic(() => import('./home'),{ssr:false})

export default function BotStandalone(){
  const {data:session,status}=useSession()
  const {locale}=useI18n()
  const tr=(zh:string,en:string)=>locale==='en'?en:zh
  if(!session?.accessToken)return <BotWelcome tr={tr} loading={status==='loading'}/>
  return <Chat standalone/>
}
