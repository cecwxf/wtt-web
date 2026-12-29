'use client'

import type { Session } from 'next-auth'
import { SessionProvider, getSession } from 'next-auth/react'
import { useEffect, useState } from 'react'
import { DesktopSessionSync } from '@/components/desktop/desktop-session-sync'
import { getDesktopBridge } from '@/lib/desktop'
import { BotLoginDraftProvider } from '@/components/bot/login-draft'

export function NextAuthProvider({ children }: { children: React.ReactNode }) {
  const [handoff, setHandoff] = useState<{epoch: number; session: Session}>()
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
      <SessionProvider key={handoff?.epoch ?? 0} session={handoff?.session} refetchInterval={5 * 60} refetchOnWindowFocus>
        <DesktopSessionSync />
        {children}
      </SessionProvider>
    </BotLoginDraftProvider>
  )
}
