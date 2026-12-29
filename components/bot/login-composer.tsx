'use client'

import { ArrowUp } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { WttLogo } from '@/components/ui/wtt-logo'
import { useBotLoginDraft } from './login-draft'
import type { Tr } from './model'
import { usePreferences } from './preferences'
import s from './bot.module.css'

export default function LoginComposer({ tr }: { tr: Tr }) {
  const draft = useBotLoginDraft()
  const input = useRef<HTMLTextAreaElement>(null)
  const { dark } = usePreferences()
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true })
    const end = input.current?.value.length ?? 0
    input.current?.setSelectionRange(end, end)
  }, [])
  return <main className={s.app} data-dark={dark} data-login-composer>
    <aside className={s.roster} aria-hidden="true"><header><strong>WTT Bot</strong></header></aside>
    <section className={s.chat}>
      <header><strong>WTT Bot</strong></header>
      <div className={s.stream}><div className={s.welcome}><WttLogo size={64}/></div></div>
      <footer>
        <div className={s.composer}>
          <div className={s.input}>
            <textarea ref={input} data-bot-input data-login-input rows={1}
              aria-label={tr('发消息给 WTT Bot','Message WTT Bot')}
              placeholder={tr('发消息给 WTT Bot','Message WTT Bot')}
              value={draft?.text ?? ''} onChange={event=>draft?.write(event.target.value)}/>
          </div>
          <div className={s.toolbar}>
            <div/>
            <div className={s.composerControls}><button className={s.send} disabled type="button"
              aria-label={tr('发送','Send')}><ArrowUp size={19}/></button></div>
          </div>
        </div>
      </footer>
    </section>
  </main>
}
