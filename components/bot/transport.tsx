'use client'

import {createContext, useCallback, useContext, useEffect, useRef, type ReactNode} from 'react'
import {CLIENT_WTT_API_BASE} from '@/lib/api/base-url'
import {getBotBridge} from '@/lib/desktop'

export type BotRequest = (path:string, options?:RequestInit)=>Promise<Response>
const Transport=createContext<BotRequest|null>(null)

// Roster and history can block sending. Run status already has a poll loop.
export async function requestBotJson(request:BotRequest,path:string,options:RequestInit,offline:string){
  const retry=options.method==='GET'&&(path===''||path.endsWith('?limit=8'))
  const bounded=retry||(options.method==='GET'&&/^\/[^/]+\/runs\/[^/]+$/.test(path))
  for(let attempt=0;;attempt++){
    const controller=bounded?new AbortController():undefined
    const timer=controller&&setTimeout(()=>controller.abort(),10000)
    let res:Response|undefined
    try{
      res=await request('/bot'+path,controller?{...options,signal:controller.signal}:options)
      if([502,503,504].includes(res.status)){
        if(!retry||attempt)return {res,json:null}
        throw Error(offline)
      }
      return {res,json:await res.json()}
    }catch(error){
      if(!bounded)throw error
      if(!retry||attempt||!navigator.onLine||(res&&res.status>=400&&res.status<500))throw Error(offline)
    }finally{clearTimeout(timer)}
    await new Promise(resolve=>setTimeout(resolve,400))
  }
}

// The provider is keyed by account, not the short-lived desktop credential.
// Existing media streams and uploads keep one transport across silent renewals.
export function BotTransport({token,user,session,children}:{
  token:string;user?:string;session?:string;children:ReactNode
}){
  const current=useRef({token,session})
  const mounted=useRef(true)
  useEffect(()=>{
    mounted.current=true
    return ()=>{mounted.current=false}
  },[])
  useEffect(()=>{current.current={token,session}},[token,session])
  const request=useCallback<BotRequest>(async(path,options={})=>{
    const send=(access:string)=>{
      const headers=new Headers(options.headers)
      headers.set('Authorization','Bearer '+access)
      return fetch(CLIENT_WTT_API_BASE+path,{cache:'no-store',...options,headers})
    }
    const start=current.current
    const response=await send(start.token)
    // Only WTT's pre-handler rejection is safe to retry. A connector's own
    // 401, an ambiguous write or a cancelled transfer must never be replayed.
    if(response.status!==401||!start.session||!user||!mounted.current||options.signal?.aborted||
       (await response.clone().json().catch(()=>null))?.detail!=='Invalid or expired token')return response
    if(current.current===start){
      const next=await getBotBridge()?.renewBotSession?.(user,start.session,true).catch(()=>undefined)
      if(current.current===start&&mounted.current&&next?.userId===user&&next.accessToken&&next.mobileWebSessionId)
        current.current={token:next.accessToken,session:next.mobileWebSessionId}
    }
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
