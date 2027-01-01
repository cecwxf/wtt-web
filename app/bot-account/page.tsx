'use client'

import { useState, useEffect } from 'react'
import { useSession } from 'next-auth/react'
import { CLIENT_WTT_API_BASE } from '@/lib/api/base-url'
import docs from './policies.json'

export default function AccountSupport(){
  const {data:session,status}=useSession()
  const [en,english]=useState(true)
  const [confirmed,confirm]=useState(false)
  const [message,write]=useState('')
  const [working,set]=useState(false)
  const [ticket,show]=useState('')
  const [error,fail]=useState(false)
  const [cases,list]=useState<{id:string;kind:string;status:string;response?:string}[]>([])
  useEffect(()=>{
    list([])
    if(!session?.accessToken) return
    const abort=new AbortController()
    void fetch(CLIENT_WTT_API_BASE+'/bot/mobile/cases',{
      headers:{Authorization:'Bearer '+session.accessToken},cache:'no-store',signal:abort.signal
    }).then(async res=>{
      if(res.ok){
        const rows=await res.json()
        if(!abort.signal.aborted && Array.isArray(rows)) list(rows)
      }
    }).catch(()=>{})
    return ()=>abort.abort()
  },[session?.accessToken,ticket])
  const t=(a:string,b:string)=>en?a:b
  async function submit(deletion:boolean){
    if(!session?.accessToken||working|| (deletion?!confirmed:!message.trim())) return
    set(true)
    fail(false)
    show('')
    try {
      const res=await fetch(CLIENT_WTT_API_BASE+'/bot/mobile/'+(deletion?'deletion':'reports'),{
        method:'POST',headers:{Authorization:'Bearer '+session.accessToken,'Content-Type':'application/json'},
        body:JSON.stringify(deletion?{confirm:true}:{kind:'support',target:crypto.randomUUID(),reason:'Support',excerpt:message.trim()})
      })
      if(!res.ok) throw Error()
      const data=await res.json()
      if(!data.id) throw Error()
      show(data.id)
      confirm(false)
      write('')
    }catch{fail(true)}finally{set(false)}
  }
  const button='rounded-md bg-neutral-900 px-4 py-3 text-white disabled:opacity-40'
  return <main className="min-h-screen bg-white text-neutral-900">
    <article lang={en?'en':'zh'} className="mx-auto max-w-2xl space-y-6 px-6 py-12 leading-7">
      <header className="flex items-center justify-between">
        <strong>WTT Bot</strong>
        <button onClick={()=>english(!en)} className="underline">{t('中文','English')}</button>
      </header>
      <h1 className="text-3xl font-semibold">{t('Account deletion and support','账号注销与支持')}</h1>
      <p>{t('Request permanent deletion of your WTT account across all devices, including conversations, memory, knowledge base, cloud files and connected accounts. We verify your request before deletion. Records required for legal, payment or security purposes may be retained.','申请永久删除所有设备上的 WTT 账号、对话、记忆、知识库、云文件和应用连接。处理前会核实申请。依法需保存的账务、争议及安全记录可能保留。')}</p>
      <p>{t('Deleting WTT does not cancel your Apple or Google subscription. Cancel it separately in the store.','删除账号不会取消商店订阅，请在 Apple 或 Google 商店另行取消。')}</p>
      {status==='loading'?null:!session?.accessToken?
        <a className={button+' inline-block'} href="/login?callbackUrl=%2Fbot-account">{t('Sign in to submit a request','登录后申请')}</a>:
        <>
          <p>{t('Signed in as ','当前账号：')}{session.user?.name||session.userId}</p>
          <label className="flex gap-3">
            <input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)} />
            {t('I understand that permanent deletion cannot be undone.','我了解账号删除后无法恢复。')}
          </label>
          <button className={button} disabled={!confirmed||working} onClick={()=>submit(true)}>{t('Request permanent deletion','提交永久注销申请')}</button>
          <h2 className="text-xl font-semibold">{t('Contact support','联系支持')}</h2>
          <textarea className="block w-full rounded-md border p-3" rows={4} maxLength={500} value={message}
            aria-label={t('Message','留言')} onChange={e=>write(e.target.value)}
            placeholder={t('Do not include passwords or verification codes.','请勿填写密码或验证码。')}/>
          <button className={button} disabled={working||!message.trim()} onClick={()=>submit(false)}>{t('Send message','提交留言')}</button>
          <p role="status">{ticket?t('Request received. Reference: ','已受理，编号：')+ticket:error?t('Not submitted. Please retry.','未提交，请重试。'):''}</p>
          {!!cases.length && <h2 className="text-xl font-semibold">{t('Your requests','我的申请')}</h2>}
          {cases.map(item=><div key={item.id} className="break-words border-t pt-3">
            <p>{item.kind} · {item.status}</p>
            <small>{item.id}</small>
            {item.response && <p>{item.response}</p>}
          </div>)}
        </>}
      {(['privacy','terms'] as const).map(section=>
        <section key={section} id={section} className="space-y-4 border-t pt-6">
          {docs[section][en?'en':'zh'].map((line,i)=>i?<p key={i}>{line}</p>:<h2 key={i} className="text-xl font-semibold">{line}</h2>)}
        </section>)}
    </article>
  </main>
}
