import {useState} from 'react'
import useSWR from 'swr'
import {FolderOpen,Play,Plus,Trash2} from 'lucide-react'
import type {WttDesktopBridge} from '@/lib/desktop'
import type {Tr} from './model'
import s from './market.module.css'

type Bridge=NonNullable<WttDesktopBridge['botMcp']>
type Entry=NonNullable<Parameters<Bridge>[1]>
const empty:Entry={name:'',command:'',args:[],enabled:true}

export function LocalMcp({bridge,tr,token,insert}:{bridge:Bridge;tr:Tr;token:string;insert?:(text:string)=>void}){
  const {data,mutate,error}=useSWR(['local-mcp',token],()=>bridge('list'),{shouldRetryOnError:false})
  const [draft,set]=useState<Entry>(empty),[editing,edit]=useState(false),[busy,wait]=useState(false)
  const [tools,show]=useState<string[]>(),[message,report]=useState('')
  function choose(entry?:Entry){
    edit(!!entry);set(entry||empty);show(undefined);report('')
  }
  async function run(op:Parameters<Bridge>[0]){
    if(busy)return
    report('');wait(true)
    try{
      const result=await bridge(op,draft)
      await mutate({entries:result.entries,legacy:result.legacy},false)
      if(op==='pick'&&result.file)set({...draft,command:result.file})
      if(op==='test')show(result.tools||[])
      if(op==='remove')choose()
      if(op==='save'){edit(true);report(tr('已保存','Saved'))}
    }catch(e){report(String(e).split('Error: ').at(-1)||tr('操作失败','Request failed'))}
    finally{wait(false)}
  }
  const valid=/^[a-zA-Z0-9_-]{1,32}$/.test(draft.name)&&draft.command&&
    (editing||!data?.entries.some(v=>v.name===draft.name))&&!data?.legacy.includes(draft.name)
  return <div className={s.detail}>
    <div className={s.tools}>
      {data?.entries.map(v=><button key={v.name} disabled={busy} aria-pressed={editing&&v.name===draft.name}
        onClick={()=>choose(v)}>{v.name} · {v.enabled?tr('已启用','On'):tr('已停用','Off')}</button>)}
      <button disabled={busy} onClick={()=>choose()}><Plus size={15}/>{tr('新建','New')}</button>
    </div>
    {data?.legacy.map(n=><small key={n}>{n} · plugins.json</small>)}
    <label>{tr('服务名称','Server name')}<input disabled={editing||busy} placeholder="my-server" maxLength={32} value={draft.name}
      onChange={e=>{set({...draft,name:e.target.value});show(undefined)}}/></label>
    <label>{tr('可执行文件','Executable')}<input disabled={busy} value={draft.command}
      onChange={e=>{set({...draft,command:e.target.value});show(undefined)}}/></label>
    <button disabled={busy} onClick={()=>{show(undefined);void run('pick')}}><FolderOpen size={16}/>{tr('选择文件','Choose file')}</button>
    <label>{tr('参数，每行一个，勿填密钥','Arguments, one per line · no secrets')}
      <textarea rows={4} value={draft.args.join('\n')} disabled={busy} spellCheck={false}
        onChange={e=>{set({...draft,args:e.target.value?e.target.value.split('\n'):[]});show(undefined)}}/></label>
    <label className={s.enabled}><input type="checkbox" disabled={busy} checked={draft.enabled}
      onChange={e=>set({...draft,enabled:e.target.checked})}/>{tr('允许本机 Bot 使用','Available to local Bots')}</label>
    <div className={s.tools}>
      <button className={s.dark} disabled={busy||!valid} onClick={()=>run('save')}>{tr('保存','Save')}</button>
      <button disabled={busy||!valid} onClick={()=>run('test')}><Play size={15}/>{tr('测试连接','Test connection')}</button>
      {editing&&<button disabled={busy} onClick={()=>{if(confirm(tr('移除此服务？','Remove this server?')))void run('remove')}}><Trash2 size={16}/>{tr('移除','Remove')}</button>}
    </div>
    {editing&&draft.enabled&&data?.entries.some(v=>v.enabled&&v.name===draft.name)&&<button onClick={()=>insert?.(tr('使用本机 MCP 服务 ','Use the local MCP server ')+draft.name+' ')}>{tr('在对话中使用','Use in chat')}</button>}
    {(message||error||busy)&&<small role="status">{busy?tr('处理中…','Working…'):message||tr('读取配置失败','Cannot load settings')}</small>}
    {tools&&<div className={s.tools}>{tools.length?tools.map(t=><code key={t}>{t}</code>):tr('未发现工具','No tools found')}</div>}
  </div>
}
