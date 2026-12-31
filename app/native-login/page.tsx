'use client'

import { signIn, useSession } from 'next-auth/react'
import type { Session } from 'next-auth'
import { useSearchParams } from 'next/navigation'
import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, Github, LoaderCircle, Smartphone, Twitter } from 'lucide-react'
import { WttLogo } from '@/components/ui/wtt-logo'
import BotPhoneSignIn from '@/components/bot/phone-sign-in'

type Provider = 'github' | 'google' | 'twitter' | 'wtt'
const names = { github: 'GitHub', google: 'Google', twitter: 'X / Twitter' }
const botLoginKey = 'wtt-bot-browser-login'
const retryable = (status: number) => status >= 500 || status === 429 || status === 408

// NextAuth's client helpers collapse network failures into an empty result.
// Bound each read (including the body) and retry only transient failures.
async function readAuth<T>(endpoint:'providers'|'session', signal:AbortSignal):Promise<T|null> {
  for(let attempt=0;attempt<3;attempt++){
    if(attempt)await new Promise(resolve=>setTimeout(resolve,400*attempt))
    if(signal.aborted)return null
    try{
      const res=await fetch('/api/auth/'+endpoint,{
        cache:'no-store',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(4500)]),
      })
      if(res.ok)return await res.json()
      if(!retryable(res.status))return null
    }catch{if(signal.aborted)return null}
  }
  return null
}

async function request(action: 'inspect' | 'approve', ticket: string, signal: AbortSignal, retry: boolean) {
  for (let attempt = 0;; attempt++) {
    try {
      const response = await fetch('/api/native-login/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_ticket: ticket }), cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      })
      if (!retry || attempt >= 2 || !retryable(response.status)) return response
    } catch (error) {
      if (signal.aborted || !retry || attempt >= 2) throw error
    }
    await new Promise(resolve => setTimeout(resolve, 500 * 2**attempt))
    signal.throwIfAborted()
  }
}

function NativeLogin() {
  const query = useSearchParams()
  const ticket = query.get('request') || ''
  const { data, status } = useSession()
  const [rechecked,setRechecked]=useState<{ticket:string;session:Session|null}>()
  const [slowProbe,setSlowProbe]=useState(false)
  const [provider, setProvider] = useState<Provider | null>(null)
  const [bot,setBot] = useState(false)
  const [deviceHandoff, setDeviceHandoff] = useState(false)
  const [providers, setProviders] = useState<string[]>([])
  const [providerFailure,setProviderFailure]=useState(false)
  const [reloadProviders,setReloadProviders]=useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [expired, setExpired] = useState(false)
  const [callback, setCallback] = useState('')
  const [approved,setApproved] = useState(false)
  const [approvalFailed, setApprovalFailed] = useState(false)
  const [english, setEnglish] = useState(false)
  const [phoneMode, setPhoneMode] = useState(false)
  const inFlight = useRef<AbortController | null>(null)
  useEffect(() => { setEnglish(!navigator.language.startsWith('zh')) }, [])
  const label = (zh: string, en: string) => english ? en : zh
  const returnPath = '/native-login?' + new URLSearchParams({ request: ticket })
  const autoComplete = bot && deviceHandoff
  const returnedFromLogin = query.get('signedIn') === '1'
  const loginReturnPath = autoComplete ? returnPath + '&signedIn=1' : returnPath
  const checked=rechecked?.ticket===ticket
  const checking=status==='loading'&&!checked&&!slowProbe
  const session=data || (checked?rechecked.session:null)
  const browserUser = !!session?.userId && !session.mobileWebSessionId

  useEffect(()=>{
    const abort=new AbortController()
    setProviderFailure(false)
    void readAuth<Record<string,unknown>>('providers',abort.signal).then(result=>{
      if(abort.signal.aborted)return
      setProviders(Object.keys(result||{}))
      setProviderFailure(!result)
    })
    return ()=>abort.abort()
  },[reloadProviders])

  useEffect(()=>{
    if(data){setRechecked(undefined);return}
    if(!provider||expired||phoneMode||approved||checked||busy)return
    if(status!=='loading'){
      if(!autoComplete||!returnedFromLogin)return
      try{if(sessionStorage.getItem(botLoginKey)!==ticket)return}catch{return}
    }
    const abort=new AbortController()
    const timer=setTimeout(()=>{
      // Don't leave sign-in buttons waiting on an unresponsive cookie probe.
      setSlowProbe(true)
      void readAuth<Session>('session',abort.signal).then(session=>{
        if(!abort.signal.aborted)setRechecked({ticket,session})
      })
    },status==='loading'?3000:350)
    return ()=>{clearTimeout(timer);abort.abort()}
  },[data,provider,status,expired,phoneMode,approved,busy,checked,autoComplete,returnedFromLogin,ticket])

  const rememberLogin = () => {
    if (!autoComplete) return
    try { sessionStorage.setItem(botLoginKey, ticket) }
    catch { /* Explicit sign-in is still available if tab storage is disabled. */ }
  }

  useEffect(() => {
    const abort = new AbortController()
    let expiry: ReturnType<typeof setTimeout> | undefined
    setProvider(null); setBot(false); setDeviceHandoff(false); setError(''); setExpired(false); setCallback(''); setApproved(false); setApprovalFailed(false); setBusy(false); setPhoneMode(false)
    if (!ticket || ticket.length > 2048 || query.getAll('request').length !== 1) {
      setError('Invalid login request'); return () => abort.abort()
    }
    void request('inspect', ticket, abort.signal, true)
      .then(async response => {
        if (!response.ok) throw new Error(retryable(response.status) ?
          'Login service unavailable. Refresh to retry.' : 'This login request has expired. Please restart from WTT.')
        const result = await response.json()
        if (abort.signal.aborted) return
        setProvider(result.provider)
        setBot(result.bot===true)
        setDeviceHandoff(result.deviceHandoff === true)
        expiry = setTimeout(() => setExpired(true), Math.max(0, result.remainingMs ?? (result.expiresAt - Date.now())))
      }).catch(reason => { if (!abort.signal.aborted) setError(reason.message) })
    return () => {
      abort.abort()
      inFlight.current?.abort()
      inFlight.current = null
      if (expiry) clearTimeout(expiry)
    }
  }, [ticket, query])

  const approve = useCallback(async () => {
    if (inFlight.current) return
    const abort = new AbortController()
    inFlight.current = abort
    setBusy(true); setError(''); setApprovalFailed(false)
    try {
      const response = await request('approve', ticket, abort.signal, autoComplete)
      if (!response.ok) throw new Error('Unable to authorize WTT. Please restart login from the app.')
      const result = await response.json()
      if (abort.signal.aborted) return
      if (result.approved === true) { setApproved(true); return }
      if (autoComplete) throw new Error('Unable to authorize WTT Bot. Please restart login from the app.')
      setCallback(result.callbackUrl)
      window.location.assign(result.callbackUrl)
    } catch (reason) {
      if (abort.signal.aborted) return
      setApprovalFailed(true)
      setError(reason instanceof Error ? reason.message : 'Unable to authorize WTT')
    }
    finally {
      if (inFlight.current === abort) { inFlight.current = null; setBusy(false) }
    }
  }, [autoComplete, ticket])

  useEffect(() => {
    if (!provider || !autoComplete || phoneMode || !returnedFromLogin || !browserUser || expired || busy || approved || approvalFailed) return
    // A forwarded device URL alone cannot authorize an already-signed-in browser.
    try {
      if (sessionStorage.getItem(botLoginKey) !== ticket) return
      sessionStorage.removeItem(botLoginKey)
    } catch { return }
    void approve()
  }, [provider, autoComplete, phoneMode, returnedFromLogin, browserUser, expired, busy, approved, approvalFailed, ticket, approve])

  return <main className="flex min-h-[100dvh] items-center justify-center bg-white px-6 py-12 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
    <section className={`w-full max-w-sm space-y-6 ${bot?'text-center':''}`}>
      <div className={bot?'flex justify-center':undefined}><WttLogo size={48} /></div>
      <div><h1 className="text-2xl font-semibold">{bot?label('登录 WTT Bot','Sign in to WTT Bot'):label('登录 WTT', 'Sign In to WTT')}</h1>
        {!approved&&<p className="mt-2 text-sm text-zinc-500">{phoneMode
          ? label('使用手机号登录','Sign in with your phone number')
          : label('授权此设备使用你的 WTT 账号', 'Authorize this device to use your WTT account')}</p>}</div>
      {error && <p role="alert" className="break-words text-sm leading-6 text-red-600 dark:text-red-400">{error}</p>}
      {expired && !approved && <p role="alert" className="text-sm text-red-600">{label('请求已过期，请返回 App 重新登录。', 'Request expired. Restart login from the app.')}</p>}
      {!provider && !error && <LoaderCircle aria-label="Loading" className="h-5 w-5 animate-spin" />}
      {approved&&<p role="status" className="flex items-center justify-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
        <Check className="h-4 w-4" aria-hidden="true" />{label('已授权，WTT Bot 正在打开聊天。','Approved. WTT Bot is opening your chat.')}
      </p>}
      {provider && !expired && !approved && (autoComplete && phoneMode
        ? <BotPhoneSignIn tr={label} ticket={ticket} back={() => {setError('');setPhoneMode(false)}} approved={async () => {
            setPhoneMode(false)
            await approve()
          }}/>
        : <>
        {checking ? <LoaderCircle aria-label="Loading account" className="h-5 w-5 animate-spin" />
          : browserUser ? <>
            <div className="border-y border-zinc-200 py-4 dark:border-zinc-800">
              <p className="text-xs text-zinc-500">{label('当前账号', 'Current account')}</p>
              <p className="mt-1 break-words font-medium">{session?.user?.name || session?.user?.email || session?.userId}</p>
            </div>
            {autoComplete && busy
              ? <p role="status" className="flex items-center gap-2 text-sm text-zinc-500">
                  <LoaderCircle className="h-4 w-4 animate-spin" />{label('正在登录 WTT Bot…', 'Signing in to WTT Bot…')}
                </p>
              : <button onClick={approve} disabled={busy || !!callback} className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-md px-4 py-3 text-sm font-medium disabled:opacity-50 ${bot?'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900':'bg-emerald-700 text-white'}`}>
                  {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Smartphone className="h-4 w-4" />}
                  {autoComplete
                    ? approvalFailed ? label('重试登录', 'Retry sign-in') : label('用此账号登录', 'Sign in with this account')
                    : bot ? label('打开 WTT Bot','Open WTT Bot') : label('确认并返回 WTT', 'Confirm and Return to WTT')}
                </button>}
          </> : null}
        {providerFailure&&!callback&&<button type="button" disabled={busy} onClick={()=>setReloadProviders(n=>n+1)} className="text-sm underline">
          {label('重新加载登录方式','Reload sign-in options')}
        </button>}
        {!callback && (provider==='wtt'?(['github','google','twitter'] as const):[provider]).filter(method=>providers.includes(method)).map(method=><button key={method} onClick={() => { rememberLogin(); void signIn(method, { callbackUrl: loginReturnPath }) }} disabled={busy || checking}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-zinc-300 px-4 py-3 text-sm font-medium dark:border-zinc-700 disabled:opacity-50">
          {method === 'github' ? <Github className="h-4 w-4" /> : method === 'twitter' ? <Twitter className="h-4 w-4" /> : <span aria-hidden="true" className="font-semibold">G</span>}
          {label('使用', 'Continue with')} {names[method]}
        </button>)}
        {!callback && (autoComplete ? <button type="button" disabled={busy || checking}
          onClick={() => {setError('');setPhoneMode(true)}} className="mx-auto flex min-h-10 items-center justify-center gap-2 px-2 text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-white">
          {label('使用其他手机号账号', 'Use Another Phone Account')}<ArrowRight className="h-4 w-4" />
        </button> : <a href={'/mobile/login?' + new URLSearchParams({ callbackUrl: loginReturnPath })} className="flex min-h-10 items-center justify-center gap-2 text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-white">
          {label('使用手机号或其他账号', 'Use Phone or Another Account')}<ArrowRight className="h-4 w-4" />
        </a>)}
      </>)}
      {callback && <a href={callback} className="flex min-h-11 items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 py-3 text-sm text-white">
        <Smartphone className="h-4 w-4" />{bot?label('返回 WTT Bot','Return to WTT Bot'):label('返回 WTT App', 'Return to WTT App')}
      </a>}
    </section>
  </main>
}

export default function Page() { return <Suspense><NativeLogin /></Suspense> }
