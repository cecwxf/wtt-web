import { useEffect, useState } from 'react'
import { ArrowUpRight, BookOpen, CalendarDays, ChartNoAxesColumn, Check, Cloud, Github, Mail, MessageSquare, Search, Unplug, LayoutGrid } from 'lucide-react'
import useSWR from 'swr'
import type {Api,Tr} from './model'
import s from './bot.module.css'
import {Marketplace} from './market'
import {ConnectionCheck} from './connection-check'
import {Brand,keywords} from './brand'

const catalog = {
  notion: ['Notion', '搜索页面', 'Page search', BookOpen],
  linear: ['Linear', '查询工单', 'Issue search', ChartNoAxesColumn],
  github: ['GitHub', '公开 Issue 和 PR', 'Public issues and PRs', Github],
  gmail: ['Gmail', '邮件搜索和摘要', 'Email search and snippets', Mail],
  'google-drive': ['Google Drive', '搜索文件', 'File search', Cloud],
  'google-calendar': ['Google Calendar', '查询日程', 'Event search', CalendarDays],
  slack: ['Slack', '搜索公开频道消息，结果临时显示', 'Public channel search, temporary results', MessageSquare],
  'microsoft-365': ['Microsoft 365', '查找邮件、日程和 OneDrive 文件', 'Find mail, events and OneDrive files', LayoutGrid],
} as const
type App={id:keyof typeof catalog;connected:boolean;available?:boolean;updated?:string|null;blocked?:'restricted'|'configuration'|null
  authStatus?:'start'|'waiting'|'cancelled'|'failed'|'expired'|null}
export const APP_MENTION = /^@(notion|linear|github|gmail|google-drive|google-calendar|slack|microsoft-365|mcp-[0-9a-f]{18})(?![a-z0-9_.-])/i
export function AppCatalog({api,tr,token,use,mention,manage,children,category,only}:{api:Api;tr:Tr;token:string;use:(name:string)=>void;only?:string
  mention?:string;category?:string;manage?:()=>void;children?:React.ReactNode}){
  const [filter,search]=useState('')
  const [pending,set]=useState('')
  const [error,fail]=useState('')
  const [link,wait]=useState<{url:string;id:string;before?:string|null}>()
  const [confirm,ask]=useState('')
  const {data,error:loadError,mutate}=useSWR<App[]>(['bot-apps',token],()=>api('/apps'),{
    refreshInterval:rows=>link||rows?.some(a=>a.authStatus==='start'||a.authStatus==='waiting')?5000:0,revalidateOnFocus:true})
  const current=data?.find(a=>a.id===link?.id)
  const status={
    start:tr('等待打开浏览器','Waiting for browser'),waiting:tr('等待浏览器授权','Waiting for authorization'),
    failed:tr('授权未完成，请重试','Authorization failed. Try again.'),
    cancelled:tr('已取消授权','Authorization cancelled'),expired:tr('授权已过期','Authorization expired')}
  useEffect(()=>{
    if(!link||pending||!current)return
    if(current.connected&&current.updated!==link.before){
      wait(undefined)
      if(!link.before||only)use(current.id)
    }else if(current.authStatus&&current.authStatus!=='start'&&current.authStatus!=='waiting')wait(undefined)
  },[current,link,pending,use,only])
  useEffect(()=>{
    if(!link)return
    const timer=setTimeout(()=>wait(undefined),720000)
    return ()=>clearTimeout(timer)
  },[link])
  async function update(item:App,remove=false){
    fail('');set(item.id);ask('');wait(undefined)
    try{
      if(remove){
        await api('/apps/'+item.id,'DELETE')
        await mutate()
      }else{
        const result=await api<{url:string}>('/apps/'+item.id,'POST',{})
        const url=new URL(result.url)
        const native = item.id!=='linear'&&item.id!=='notion'
        const origin=native?'https://www.ultraspace.ai':'https://www.waxbyte.com'
        const path=native?'/api/bot-oauth/':'/bot/apps/'
        if(url.origin!==origin||url.pathname!==path+item.id+'/start')throw Error('Invalid URL')
        wait({id:item.id,url:result.url,before:item.updated})
        window.open(result.url,'_blank','noopener,noreferrer')
        await mutate()
      }
    }catch(e){fail(e instanceof Error?e.message:tr('连接失败','Connection failed'))}
    finally{set('')}
  }
  const query=(mention??filter).trim().toLowerCase()
  const items=data?.filter(a=>(!only||a.id===only)&&catalog[a.id]&&(!category||category==='all'||(category==='oauth'?a.available:category==='installed'?a.connected:
    (['gmail','slack','microsoft-365'].includes(a.id)?'communication':a.id==='github'?'dev':'work')===category))&&
    (a.id.includes(query)||keywords(a.id).includes(query)||catalog[a.id].slice(0,3).some(x=>typeof x==='string'&&x.toLowerCase().includes(query))))
    .sort((a,b)=>Number(b.connected)-Number(a.connected)||Number(b.available!==false)-Number(a.available!==false))
  return <div className={s.catalog}>
    {!only&&mention===undefined&&!category&&<label><Search size={15}/><input type="search" placeholder={tr('搜索应用','Search apps')}
      value={filter} onChange={e=>search(e.target.value)}/></label>}
    {loadError?<button onClick={()=>void mutate()}>{tr('重新加载','Retry')}</button>:!data&&<small>{tr('加载中','Loading')}</small>}
    {category&&!!items?.length&&<b>{tr('个人应用','Personal apps')}</b>}
    <div className={category?s.personalGrid:undefined}>{items?.map(a=>{
      const [name,zh,en,Icon]=catalog[a.id]
      return <div key={a.id}>
        <div className={s.appRow}>
          <Brand id={a.id}><Icon size={18}/></Brand>
          <span><b>{name}</b><small>{tr(zh,en)}</small>
            {a.authStatus&&<small role="status">{status[a.authStatus]}{a.connected&&tr(' · 保留原连接',' · Previous connection kept')}</small>}
          </span>
          {a.connected&&<Check size={14} aria-label={tr('已连接','Connected')}/>}
          {a.available===false?<small>{a.blocked==='restricted'?
            tr('该账号暂未开放 Google 授权','Google access is not enabled for this account'):tr('等待平台配置 OAuth','Platform OAuth setup required')}</small>:
          <button disabled={!!pending||a.authStatus==='waiting'&&!!link} onClick={()=>a.connected?use(a.id):void update(a)}>
            {pending===a.id?'…':a.connected?tr('使用','Use'):tr('连接','Connect')}</button>}
          {a.connected&&(category||mention===undefined)&&<button title={tr('管理连接','Manage connection')} onClick={()=>ask(a.id===confirm?'':a.id)}><Unplug size={15}/></button>}
        </div>
        {confirm===a.id&&<ConnectionCheck api={api} tr={tr} path={'/apps/'+a.id}/>}
        {confirm===a.id&&<div className={s.appRow}>
          {a.available!==false&&<button onClick={()=>void update(a)}>{tr('重新授权','Reconnect')}</button>}
          <button onClick={()=>void update(a,true)}>{tr('从此账号断开','Disconnect account')}</button></div>}
        {link?.id===a.id&&a.authStatus!=='waiting'&&<a href={link.url} target="_blank" rel="noreferrer">{tr('继续在浏览器授权','Continue in browser')} <ArrowUpRight size={14}/></a>}
      </div>
    })}</div>
    {!category&&mention!==undefined&&<Marketplace api={api} tr={tr} token={token} pick={use} mention={mention}/>}
    {error&&<small role="alert">{error}</small>}
    {manage&&<button className={s.line} onClick={manage}>{tr('管理应用','Manage apps')}</button>}
    {mention===undefined&&!!items?.length&&items.some(a=>a.available!==false)&&<small>{tr('账号下的 Bot 共享连接，只读查询。','Connections are shared by your Bots. Read-only search.')}</small>}
    {category&&['all','communication'].includes(category)&&(!query||'wechat 微信 feishu 飞书 github 邮件 email webhook 技能 skills'.includes(query))?children:null}
  </div>
}
