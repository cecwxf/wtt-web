import { useEffect, useState } from 'react'
import { ArrowUpRight, BookOpen, ChartNoAxesColumn, Check, Search, Unplug } from 'lucide-react'
import useSWR from 'swr'
import type {Api,Tr} from './model'
import s from './bot.module.css'

type App={id:'notion'|'linear';connected:boolean}
export function AppCatalog({api,tr,token,use,mention,manage,children}:{api:Api;tr:Tr;token:string;use:(name:string)=>void
  mention?:string;manage?:()=>void;children?:React.ReactNode}){
  const [filter,search]=useState('')
  const [pending,set]=useState('')
  const [error,fail]=useState('')
  const [link,wait]=useState<{url:string;id:string}>()
  const [confirm,ask]=useState('')
  const {data,error:loadError,mutate}=useSWR<App[]>(['bot-apps',token],()=>api('/apps'),{
    refreshInterval:link?5000:0,revalidateOnFocus:true})
  useEffect(()=>{
    if(!link)return
    if(data?.some(a=>a.connected&&a.id===link.id)){wait(undefined);return}
    const timer=setTimeout(()=>wait(undefined),120000)
    return ()=>clearTimeout(timer)
  },[link,data])
  async function update(item:App,remove=false){
    fail('');set(item.id);ask('');wait(undefined)
    try{
      if(remove){
        await api('/apps/'+item.id,'DELETE')
        await mutate()
      }else{
        const result=await api<{url:string}>('/apps/'+item.id,'POST',{})
        const url=new URL(result.url)
        if(url.origin!=='https://www.waxbyte.com'||url.pathname!=='/bot/apps/'+item.id+'/start')throw Error('Invalid URL')
        wait({id:item.id,url:result.url})
        window.open(result.url,'_blank','noopener,noreferrer')
      }
    }catch(e){fail(e instanceof Error?e.message:tr('连接失败','Connection failed'))}
    finally{set('')}
  }
  const query=(mention??filter).trim().toLowerCase()
  const items=data?.filter(a=>a.id.includes(query)).sort((a,b)=>Number(b.connected)-Number(a.connected))
  return <div className={s.catalog}>
    {mention===undefined&&<label><Search size={15}/><input type="search" placeholder={tr('搜索应用','Search apps')}
      value={filter} onChange={e=>search(e.target.value)}/></label>}
    {loadError?<button onClick={()=>void mutate()}>{tr('重新加载','Retry')}</button>:!data&&<small>{tr('加载中','Loading')}</small>}
    {items?.map(a=>{
      const name=a.id==='linear'?'Linear':'Notion',Icon=a.id==='linear'?ChartNoAxesColumn:BookOpen
      return <div key={a.id}>
        <div className={s.appRow}>
          <Icon size={18}/>
          <span><b>{name}</b><small>{a.id==='linear'?tr('查询工单','Issue search'):tr('搜索页面','Page search')}</small></span>
          {a.connected&&<Check size={14} aria-label={tr('已连接','Connected')}/>}
          <button disabled={!!pending} onClick={()=>a.connected?use(name):void update(a)}>
            {pending===a.id?'…':a.connected?tr('使用','Use'):tr('连接','Connect')}</button>
          {a.connected&&mention===undefined&&<button title={tr('管理连接','Manage connection')} onClick={()=>ask(a.id===confirm?'':a.id)}><Unplug size={15}/></button>}
        </div>
        {confirm===a.id&&<div className={s.appRow}>
          <button onClick={()=>void update(a)}>{tr('重新授权','Reconnect')}</button>
          <button onClick={()=>void update(a,true)}>{tr('从此账号断开','Disconnect account')}</button></div>}
        {link?.id===a.id&&<a href={link.url} target="_blank" rel="noreferrer">{tr('继续在浏览器授权','Continue in browser')} <ArrowUpRight size={14}/></a>}
      </div>
    })}
    {error&&<small role="alert">{error}</small>}
    {manage&&<button className={s.line} onClick={manage}>{tr('管理应用','Manage apps')}</button>}
    {mention===undefined&&!!items?.length&&<small>{tr('账号下的 Bot 共享连接，只读查询。','Connections are shared by your Bots. Read-only search.')}</small>}
    {mention===undefined&&(!query||'wechat 微信 feishu 飞书 github 邮件 email webhook 技能 skills'.includes(query))?children:
      !items?.length&&items&&!manage?<small>{tr('没有匹配的应用','No matching apps')}</small>:null}
  </div>
}
