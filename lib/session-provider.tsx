'use client'

import type { Session } from 'next-auth'
import { SessionContext, SessionProvider, getSession, useSession } from 'next-auth/react'
import { useEffect, useState } from 'react'
import { DesktopSessionSync } from '@/components/desktop/desktop-session-sync'
import { getBotBridge, getDesktopBridge } from '@/lib/desktop'
import { BotLoginDraftProvider } from '@/components/bot/login-draft'

// The native process owns renewal. Updating the same account in place keeps the
// composer and running tools mounted, including in detached chat windows.
function BotSessionSync({children}:{children:React.ReactNode}){
  const auth=useSession()
  const [fresh,setFresh]=useState<Session>()
  const user=auth.data?.userId
  const child=auth.data?.mobileWebSessionId
  useEffect(()=>{
    if(!user||!child||location.pathname!=='/bot'){
      setFresh(undefined)
      return
    }
    const bridge=getBotBridge()
    if(!bridge?.onBotSession||!bridge.renewBotSession)return
    let disposed=false
    const receive=(session?:Session)=>{
      if(!disposed&&session?.userId===user&&session.mobileWebSessionId&&session.accessToken)
        setFresh(prev=>prev?.userId===user&&Number(prev.accessTokenExpiresAt)>Number(session.accessTokenExpiresAt)?prev:session)
    }
    const off=bridge.onBotSession(receive)
    const check=()=>{
      if(Number(auth.data?.accessTokenExpiresAt)<=Date.now()+600_000)
        void bridge.renewBotSession?.(user,child,false).then(receive).catch(()=>{})
    }
    check()
    window.addEventListener('online',check)
    window.addEventListener('focus',check)
    return ()=>{
      disposed=true
      off()
      window.removeEventListener('online',check)
      window.removeEventListener('focus',check)
    }
  },[user,child,auth.data?.accessTokenExpiresAt])
  const useFresh=child&&user&&fresh?.userId===user&&fresh.mobileWebSessionId!==child&&
    Number(fresh.accessTokenExpiresAt)>=Number(auth.data?.accessTokenExpiresAt)
  return <SessionContext.Provider value={useFresh?{...auth,data:fresh,status:'authenticated'}:auth}>
    {children}
  </SessionContext.Provider>
}

export function NextAuthProvider({ children }: { children: React.ReactNode }) {
  const [handoff, setHandoff] = useState<{epoch: number; session: Session}>()
  // The native Bot renews in the background and broadcasts to every window.
  // NextAuth turns a failed focus/poll fetch into a null session, which would
  // otherwise unmount Chat and detach all active tools during a network outage.
  const nativeRenewal=typeof window!=='undefined'&&location.pathname==='/bot'&&
    !!getBotBridge()?.onBotSession&&!!getBotBridge()?.renewBotSession
  useEffect(() => {
    const auth = getDesktopBridge()?.auth
    if (!auth?.onSessionReady) return
    let epoch = 0
    const off = auth.onSessionReady((verified) => {
      const expected = ++epoch
      if (verified?.accessToken && verified.mobileWebSessionId) {
        setHandoff({epoch:expected,session:verified})
        return
      }
      void getSession({broadcast:false}).then(session => {
        if (expected === epoch && session?.accessToken && session.mobileWebSessionId)
          setHandoff({epoch:expected,session})
      }).catch(() => {})
    })
    return () => { epoch++; off() }
  }, [])
  return (
    <BotLoginDraftProvider>
      <SessionProvider key={handoff?.epoch ?? 0} session={handoff?.session}
        refetchInterval={nativeRenewal?0:5*60} refetchOnWindowFocus={!nativeRenewal}>
        <BotSessionSync>
          <DesktopSessionSync />
          {children}
        </BotSessionSync>
      </SessionProvider>
    </BotLoginDraftProvider>
  )
}
