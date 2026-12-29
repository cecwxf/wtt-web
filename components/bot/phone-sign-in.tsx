'use client'

import { getSession, signIn } from 'next-auth/react'
import { ArrowLeft, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Tr } from './model'

type Mode = 'password' | 'code'
const phonePattern = /^(?:1\d{10}|(?:\+|00)[1-9]\d{7,14}|861\d{10})$/
const normalize = (phone: string) => phone.replace(/[\s().-]/g, '')
const field = 'min-h-11 w-full rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-base dark:border-zinc-700'

export default function BotPhoneSignIn({ tr, back, approved, ticket }: {
  tr: Tr
  ticket: string
  back: () => void
  approved: () => Promise<void>
}) {
  const [mode, setMode] = useState<Mode>('code')
  const [phone, setPhone] = useState('')
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [setup, setSetup] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [cooldownUntil, setCooldownUntil] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const phoneField = useRef<HTMLInputElement>(null)
  const codeField = useRef<HTMLInputElement>(null)
  const normalized = normalize(phone)
  useEffect(() => { phoneField.current?.focus() }, [])
  useEffect(() => {
    if (!cooldownUntil) return
    const update = () => {
      const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000))
      setSeconds(remaining)
      if (!remaining) setCooldownUntil(0)
    }
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [cooldownUntil])

  const changeMode = (next: Mode) => {
    if (mode === next) return
    setMode(next); setSecret(''); setError(''); setNotice('')
  }

  const sendCode = async () => {
    if (sending || busy || Date.now() < cooldownUntil) return
    if (!phonePattern.test(normalized)) {
      setError(tr('请输入有效手机号。', 'Enter a valid phone number.'))
      phoneField.current?.focus()
      return
    }
    setSending(true); setNotice(''); setError('')
    try {
      const res = await fetch('/api/native-login/phone-code', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: normalized, request_ticket: ticket }),
        signal: AbortSignal.timeout(15_000),
      })
      if (res.ok || res.status === 429) setCooldownUntil(Date.now() + 60_000)
      if (!res.ok) {
        setError(res.status === 429 ? tr('发送过于频繁，请稍后重试。', 'Too many requests. Try again shortly.')
          : [401,403].includes(res.status) ? tr('登录请求已失效，请从 WTT Bot 重新发起。', 'This sign-in request is no longer valid. Start again in WTT Bot.')
          : tr('无法发送验证码，请稍后重试或使用密码。', 'Could not send a code. Try again or use your password.'))
        return
      }
      setNotice(tr('验证码已发送。', 'Verification code sent.'))
      requestAnimationFrame(() => codeField.current?.focus())
    } catch {
      setError(tr('短信服务暂不可用，请稍后重试。', 'The SMS service is unavailable. Try again shortly.'))
    } finally { setSending(false) }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || sending) return
    setError(''); setNotice('')
    if (!phonePattern.test(normalized)) {
      setError(tr('请输入有效手机号。', 'Enter a valid phone number.'))
      phoneField.current?.focus()
      return
    }
    if (mode === 'code' && !/^\d{4,8}$/.test(secret.trim())) {
      setError(tr('请输入短信验证码。', 'Enter your SMS verification code.'))
      return
    }
    setBusy(true)
    try {
      const result = await signIn('credentials', {
        redirect: false, authType: mode === 'password' ? 'phone_password' : 'bot_phone_code',
        phone: normalized,
        ...(mode === 'password' ? {password: secret} : {code: secret.trim(), request_ticket:ticket}),
      })
      if (!result?.ok || result.error) {
        setError(mode === 'password' ? tr('手机号或密码不正确。', 'Incorrect phone number or password.')
          : tr('手机号或验证码不正确，或验证码已过期。', 'Incorrect phone number or code, or the code expired.'))
        return
      }
      setSecret('')
      const session = mode === 'code' ? await getSession({broadcast:false}).catch(()=>null) : null
      if (session?.botPasswordSetupAvailable) {
        setSetup(true)
        return
      }
      await approved()
    } catch {
      setError(tr('登录暂不可用，请稍后重试。', 'Sign-in is unavailable. Try again shortly.'))
    } finally { setBusy(false) }
  }

  const finishSetup = async (save: boolean) => {
    if (busy) return
    setError('')
    if (save && (Array.from(secret).length < 8 || new TextEncoder().encode(secret).length > 72 || !secret.trim())) {
      setError(tr('密码至少 8 个字符，且不超过 72 字节。','Use at least 8 characters and at most 72 bytes.'))
      return
    }
    if (save && secret !== confirmation) {
      setError(tr('两次输入的密码不一致。','The passwords do not match.'))
      return
    }
    setBusy(true)
    try {
      if (save) {
        const res = await fetch('/api/native-login/phone-password', {
          method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({request_ticket:ticket,password:secret}),
          signal:AbortSignal.timeout(15_000),
        })
        if (!res.ok && res.status !== 409) {
          setError(tr('未能设置密码，请重试或暂时跳过。','Could not set the password. Try again or skip for now.'))
          return
        }
      }
      setSecret(''); setConfirmation('')
      await approved()
    } catch {
      setError(tr('连接失败，请稍后重试。','Connection interrupted. Try again shortly.'))
    } finally { setBusy(false) }
  }

  if (setup) return <form className="space-y-4 text-left" onSubmit={event=>{event.preventDefault();void finishSetup(true)}}>
    <h2 className="text-center text-lg font-semibold">{tr('设置登录密码','Set a password')}</h2>
    <label className="block space-y-1.5 text-sm font-medium">
      <span>{tr('新密码','New password')}</span>
      <input autoFocus type="password" className={field} autoComplete="new-password" required minLength={8}
        disabled={busy} value={secret} onChange={e=>setSecret(e.target.value)}/>
    </label>
    <label className="block space-y-1.5 text-sm font-medium">
      <span>{tr('确认密码','Confirm password')}</span>
      <input type="password" className={field} autoComplete="new-password" required minLength={8}
        disabled={busy} value={confirmation} onChange={e=>setConfirmation(e.target.value)}/>
    </label>
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    <button type="submit" disabled={busy} className="min-h-11 w-full rounded-md bg-zinc-900 px-4 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900 disabled:opacity-50">
      {tr('保存并继续','Save and continue')}
    </button>
    <button type="button" onClick={()=>void finishSetup(false)} disabled={busy}
      className="mx-auto block min-h-10 px-2 text-sm text-zinc-600 dark:text-zinc-300">
      {tr('暂时跳过','Skip for now')}
    </button>
  </form>

  return <form onSubmit={submit} className="space-y-4 text-left">
    <div className="grid grid-cols-2 rounded-md bg-zinc-100 p-1 text-sm dark:bg-zinc-800">
      {(['password','code'] as const).map(item => <button key={item} type="button" disabled={busy || sending}
        aria-pressed={mode === item} onClick={() => changeMode(item)}
        className={`min-h-9 rounded font-medium ${mode === item ? 'bg-white shadow-sm dark:bg-zinc-700' : 'text-zinc-500 dark:text-zinc-300'}`}>
        {item === 'password' ? tr('密码登录','Use password') : tr('短信验证码','Use SMS code')}
      </button>)}
    </div>
    <label className="block space-y-1.5 text-sm font-medium">
      <span>{tr('手机号','Phone number')}</span>
      <input ref={phoneField} className={field} type="tel" autoComplete="tel" required disabled={busy || sending}
        maxLength={24} value={phone} onChange={e => setPhone(e.target.value)} placeholder="+86"/>
    </label>
    <div className={mode === 'code' ? 'flex items-end gap-2' : ''}>
      <label className="block min-w-0 flex-1 space-y-1.5 text-sm font-medium">
        <span>{mode === 'password' ? tr('密码','Password') : tr('验证码','Verification code')}</span>
        <input key={mode} ref={codeField} className={field} type={mode === 'password' ? 'password' : 'text'}
          inputMode={mode === 'code' ? 'numeric' : undefined} autoComplete={mode === 'password' ? 'current-password' : 'one-time-code'}
          required disabled={busy} maxLength={mode === 'code' ? 8 : undefined}
          value={secret} onChange={e => setSecret(e.target.value)}/>
      </label>
      {mode === 'code' && <button type="button" onClick={() => void sendCode()} disabled={busy || sending || seconds > 0}
        className="min-h-11 shrink-0 rounded-md border border-zinc-300 px-3 text-sm dark:border-zinc-700 disabled:opacity-50">
        {sending ? tr('发送中…','Sending…') : seconds > 0 ? `${seconds}s` : tr('发送验证码','Send code')}
      </button>}
    </div>
    {mode === 'code' && <p className="text-xs text-zinc-600 dark:text-zinc-300">
      {tr('未注册的手机号验证后将创建 WTT 账号。','Verifying a new phone number creates a WTT account.')}
    </p>}
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    {notice && <p role="status" className="text-sm text-zinc-600 dark:text-zinc-300">{notice}</p>}
    <button type="submit" disabled={busy || sending}
      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-zinc-900 px-4 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900 disabled:opacity-50">
      {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true"/>}
      {busy ? tr('正在登录…','Signing in…') : tr('登录 WTT Bot','Sign in to WTT Bot')}
    </button>
    <button type="button" onClick={back} disabled={busy || sending}
      className="mx-auto flex min-h-10 items-center gap-2 px-2 text-sm text-zinc-600 dark:text-zinc-300">
      <ArrowLeft className="h-4 w-4" aria-hidden="true"/>{tr('返回','Back')}
    </button>
  </form>
}
