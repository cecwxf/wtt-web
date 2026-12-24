import {useEffect,useRef,useState} from 'react'
import {ArrowUp,ArrowDown,RefreshCw,MousePointerClick,Square,Check,Sparkles,ArrowRight} from 'lucide-react'
import {getDesktopBridge} from '@/lib/desktop'
import type {Api,Tr} from './model'
import s from './remote.module.css'
import ComputerLoop from './computer-loop'
import Resident from './resident'
import styles from './computer-loop.module.css'

type Control={id:number;label:string;kind:string}
export default function Computer(props:Parameters<typeof Manual>[0]&{token:string}){
  const [auto,mode]=useState(!!getDesktopBridge()?.computerLoop)
  return <>
    {getDesktopBridge()?.computerLoop&&<div className={styles.modes}>
      <button aria-pressed={auto} onClick={()=>mode(true)}>{props.tr('自主执行','Auto')}</button>
      <button aria-pressed={!auto} onClick={()=>mode(false)}>{props.tr('手动','Manual')}</button>
    </div>}
    {auto?getDesktopBridge()?.resident?<Resident {...props}/>:<ComputerLoop {...props}/>:<Manual {...props}/>}
  </>
}
function Manual({bot,api,tr,initial,refresh}:{
  bot:string;api:Api;tr:Tr;initial:string;refresh:()=>Promise<unknown>
}){
  const run=getDesktopBridge()?.computer
  const [apps,list]=useState<{pid:number;name:string}[]>([])
  const [pid,select]=useState(0)
  const [state,set]=useState<{revision:string;fields:Control[]}>()
  const [goal,write]=useState(initial)
  const [values,edit]=useState<Record<number,string>>({})
  const [busy,lock]=useState(false)
  const [status,show]=useState('')
  const generation=useRef(0)
  useEffect(()=>{
    const n=++generation.current
    void request('list')
    return ()=>{if(n===generation.current)generation.current++;void run?.(bot,'stop')}
  },[bot])
  async function request(op:string,id?:number,value?:string){
    if(!run||busy)return
    lock(true);show('')
    const n=generation.current
    try{
      if(op==='plan'&&state){
        const fields=state.fields.filter(f=>f.kind==='text').map(f=>({...f,options:[]}))
        const r=await api<{actions:{id:number;value:string}[]}>('/'+bot+'/form-plan','POST',{fields,instruction:goal})
        edit(Object.fromEntries(r.actions.map(a=>[a.id,a.value])))
        show(r.actions.length?tr('待确认','Review edits'):tr('无匹配项','No matches'))
        void refresh()
        return
      }
      const result=await run(bot,op,{pid,id,value,revision:state?.revision})
      if(n!==generation.current){if(op==='open')void run(bot,'stop');return}
      if(result.error){
        if(result.error==='Session ended'||result.error==='Window changed')set(undefined)
        show(result.error==='Accessibility required'?tr('需要在系统设置的辅助功能中允许 WTT','Allow WTT in Accessibility settings'):result.error)
        return
      }
      if(result.apps){list(result.apps);select(result.apps[0]?.pid||0)}
      if(result.fields&&result.revision){
        set({fields:result.fields,revision:result.revision})
        edit({})
        if(!result.fields.length)show(tr('此窗口未提供可用控件','No accessible controls'))
      }
      if(op==='stop'){set(undefined);edit({})}
      if(op==='act'&&result.ok)show(tr('已执行','Done'))
    }catch(e){show((e as Error).message)}
    finally{lock(false)}
  }
  return <div className={s.view}>
    {!state?<div>
      <select aria-label={tr('应用','Application')} value={pid} onChange={e=>select(Number(e.target.value))}>
        {apps.map(a=><option key={a.pid} value={a.pid}>{a.name}</option>)}
      </select>
      <button title={tr('刷新','Refresh')} disabled={busy} onClick={()=>request('list')}><RefreshCw/></button>
      <button disabled={!pid||busy} onClick={()=>request('open')}>{tr('连接','Connect')}</button>
    </div>:<>
      <div><strong>{apps.find(a=>a.pid===pid)?.name}</strong>
        <button title={tr('刷新','Refresh')} disabled={busy} onClick={()=>request('refresh')}><RefreshCw/></button>
        <button title={tr('停止','Stop')} onClick={()=>request('stop')}><Square/></button>
      </div>
      {state.fields.some(f=>f.kind==='text')&&<form onSubmit={e=>{e.preventDefault();void request('plan')}}>
        <input value={goal} maxLength={1200} onChange={e=>write(e.target.value)} placeholder={tr('希望 Bot 填写什么？','What should Bot enter?')}/>
        <button disabled={!goal.trim()||busy}><Sparkles/>{tr('预览','Preview')}</button>
      </form>}
    </>}
    {status&&<p role="status">{status}</p>}
    {busy&&<progress/>}
    {state?.fields.map(f=><div key={f.id}>
      {f.kind==='text'?<>
        <input aria-label={f.label} value={values[f.id]||''} maxLength={1200} placeholder={f.label} onChange={e=>edit({...values,[f.id]:e.target.value})}/>
        <button disabled={!values[f.id]||busy} onClick={()=>request('act',f.id,values[f.id])}><Check/>{tr('插入','Insert')}</button>
      </>:f.kind==='scroll'?<>
        <small>{f.label}</small>
        <button disabled={busy} title={tr('向上','Up')} onClick={()=>request('act',f.id,'up')}><ArrowUp/></button>
        <button disabled={busy} title={tr('向下','Down')} onClick={()=>request('act',f.id,'down')}><ArrowDown/></button>
      </>:<button disabled={busy} onClick={()=>request('act',f.id)}><MousePointerClick/>{f.label}<ArrowRight/></button>}
    </div>)}
  </div>
}
