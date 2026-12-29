'use client'

import { signIn } from 'next-auth/react'
import { ArrowLeft, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CLIENT_WTT_API_BASE } from '@/lib/api/base-url'
import type { Tr } from './model'

type Mode = 'password' | 'code'
const phonePattern = /^(?:1\d{10}|(?:\+|00)[1-9]\d{7,14}|861\d{10})$/
const normalize = (phone: string) => phone.replace(/[\s().-]/g, '')
const field = 'min-h-11 w-full rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-base dark:border-zinc-700'

export default function BotPhoneSignIn({ tr, back, approved }: {
  tr: Tr
  back: () => void
  approved: () => Promise<void>
}) {
  const [mode, setMode] = useState<Mode>('password')
  const [phone, setPhone] = useState('')
  const [secret, setSecret] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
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
      const res = await fetch(CLIENT_WTT_API_BASE + '/auth/phone/send-code', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: normalized, purpose: 'login' }),
        signal: AbortSignal.timeout(15_000),
      })
      if (res.ok || res.status === 429) setCooldownUntil(Date.now() + 60_000)
      if (!res.ok) {
        setError(res.status === 429 ? tr('发送过于频繁，请稍后重试。', 'Too many requests. Try again shortly.')
          : res.status === 404 ? tr('此手机号尚未注册。', 'This phone number is not registered.')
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
        redirect: false, authType: mode === 'password' ? 'phone_password' : 'phone_code',
        phone: normalized,
        ...(mode === 'password' ? {password: secret} : {code: secret.trim()}),
      })
      if (!result?.ok || result.error) {
        setError(mode === 'password' ? tr('手机号或密码不正确。', 'Incorrect phone number or password.')
          : tr('手机号或验证码不正确，或验证码已过期。', 'Incorrect phone number or code, or the code expired.'))
        return
      }
      setSecret('')
      await approved()
    } catch {
      setError(tr('登录暂不可用，请稍后重试。', 'Sign-in is unavailable. Try again shortly.'))
    } finally { setBusy(false) }
  }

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
