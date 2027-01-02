'use client'

import {createContext, useCallback, useContext, useEffect, useRef, type ReactNode} from 'react'
import {CLIENT_WTT_API_BASE, DEFAULT_PUBLIC_WTT_API_ORIGIN} from '@/lib/api/base-url'
import {getBotBridge} from '@/lib/desktop'

export type BotRequest = (path:string, options?:RequestInit, renewing?:(waiting:boolean)=>void)=>Promise<Response>
const Transport=createContext<BotRequest|null>(null)

// Only the standalone desktop has this combination of native capabilities.
// Use the same pinned API as its execution process, not the Next.js relay.
function directChat(session:string|undefined,path:string){
  const bridge=getBotBridge()
  return !!(session&&bridge?.localDsh&&bridge.onBotSession&&bridge.renewBotSession&&
    /^\/bot(?:\/|$)/.test(path))
}

// Replay only serialized submissions with server-side deduplication, never a tool action.
function keyedSubmission(path:string,options:RequestInit){
  if(options.method!=='POST'||typeof options.body!=='string'||
    !/^\/(?:rooms\/[^/]+\/send|[^/]+\/(?:send|preview|dispatch-computer))$/.test(path))return false
  try{
    const id=JSON.parse(options.body)?.request_id
    return typeof id==='string'&&!!id
  }catch{return false}
}

export async function requestBotJson(request:BotRequest,path:string,options:RequestInit,offline:string){
  const submission=keyedSubmission(path,options)
  const chatRead=options.method==='GET'&&(path.startsWith('?receiver=')||['','/directory','/skills','/teams','/rooms','/devices/computers'].includes(path)||
    path.endsWith('?limit=8')||/^\/[^/?]+\?before=/.test(path)||/^\/[^/]+\/runs\/[^/]+$/.test(path))
  const retries=chatRead?2:submission?1:0
  const heartbeat=options.method==='POST'&&path==='/devices/register'
  const bounded=retries>0||heartbeat||
    (['GET','DELETE'].includes(options.method||'GET')&&/^\/[^/]+\/preview(?:\?|$)/.test(path))
  for(let attempt=0;;attempt++){
    options.signal?.throwIfAborted()
    const controller=bounded?new AbortController():undefined
    const cancel=()=>controller?.abort()
    if(controller)options.signal?.addEventListener('abort',cancel)
    const budget=options.method==='GET'||heartbeat?10000:25000
    let timer:ReturnType<typeof setTimeout>|undefined
    const deadline=(renewing:boolean)=>{
      clearTimeout(timer)
      if(controller)timer=setTimeout(cancel,renewing?60000:budget)
    }
    deadline(false)
    let res:Response|undefined
    try{
      res=await request('/bot'+path,controller?{...options,signal:controller.signal}:options,deadline)
      if([502,503,504].includes(res.status)){
        if(attempt>=retries)return {res,json:null}
        throw Error(offline)
      }
      // An HTTP rejection with a non-JSON body is not an offline client.
      if(!res.ok){
        const json=await res.json().catch(()=>null)
        return {res,json:json??{detail:'WTT · '+res.status}}
      }
      const json=res.status===204?null:await res.json()
      if(submission&&res.ok&&(!json||typeof json!=='object'))throw Error(offline)
      return {res,json}
    }catch(error){
      if(!bounded||options.signal?.aborted)throw error
      if(attempt>=retries||!navigator.onLine||(res&&!res.ok&&![502,503,504].includes(res.status)))throw Error(offline)
    }finally{
      clearTimeout(timer)
      options.signal?.removeEventListener('abort',cancel)
    }
    await new Promise(resolve=>setTimeout(resolve,attempt===0?400:1200))
  }
}

// The provider is keyed by account, not the short-lived desktop credential.
// Existing media streams and uploads keep one transport across silent renewals.
export function BotTransport({token,user,session,children}:{
  token:string;user?:string;session?:string;children:ReactNode
}){
  const current=useRef({token,session})
  const renewal=useRef<{start:typeof current.current;done:Promise<void>}>()
  const mounted=useRef(true)
  useEffect(()=>{
    mounted.current=true
    return ()=>{mounted.current=false}
  },[])
  useEffect(()=>{
    // The first SWR reads can precede this effect. Preserve their identity
    // until the credential really changes, or a cold-start 401 skips renewal.
    if(current.current.token!==token||current.current.session!==session)current.current={token,session}
  },[token,session])
  const request=useCallback<BotRequest>(async(path,options={},renewing)=>{
    const start=current.current
    const direct=directChat(start.session,path)
    const send=(access:string)=>{
      const headers=new Headers(options.headers)
      headers.set('Authorization','Bearer '+access)
      if(direct){
        // These authenticated JSON routes already return private, no-store.
        // Request-side no-store also bypasses Chromium's CORS preflight cache.
        const chatRead=options.method==='GET'&&/^\/bot(?:\/[a-f0-9-]{36}(?:\?limit=8|\/device-rules\?device=[a-f0-9-]+|\/runs\/[a-f0-9-]{36}))?$/.test(path)
        return fetch(DEFAULT_PUBLIC_WTT_API_ORIGIN+path,{
          ...options,cache:chatRead?'default':'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',headers,
        })
      }
      return fetch(CLIENT_WTT_API_BASE+path,{cache:'no-store',...options,headers})
    }
    const response=await send(start.token)
    // Only WTT's pre-handler rejection is safe to retry. A connector's own
    // 401, an ambiguous write or a cancelled transfer must never be replayed.
    if(response.status!==401||!start.session||!user||!mounted.current||options.signal?.aborted||
       (await response.clone().json().catch(()=>null))?.detail!=='Invalid or expired token')return response
    // A native renewal can span multiple network calls. Its duration must
    // not consume the next fetch's timeout or cause another concurrent send.
    renewing?.(true)
    if(current.current===start){
      if(renewal.current?.start!==start){
        const child=start.session
        const done=(async()=>{
          const next=await getBotBridge()?.renewBotSession?.(user,child,true).catch(()=>undefined)
          if(current.current===start&&mounted.current&&next?.userId===user&&next.accessToken&&next.mobileWebSessionId)
            current.current={token:next.accessToken,session:next.mobileWebSessionId}
        })()
        renewal.current={start,done}
      }
      try{await renewal.current.done}
      finally{if(renewal.current?.start===start)renewal.current=undefined}
    }
    renewing?.(false)
    if(!mounted.current||options.signal?.aborted||current.current.token===start.token)return response
    return send(current.current.token)
  },[user])
  return <Transport.Provider value={request}>{children}</Transport.Provider>
}

export function useBotRequest(){
  const request=useContext(Transport)
  if(!request)throw Error('Missing Bot transport')
  return request
}
