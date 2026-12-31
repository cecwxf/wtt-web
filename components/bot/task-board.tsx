import {useRef,useState} from 'react'
import useSWR from 'swr'
import {ArrowRight, ArrowUp, Check, CirclePause, Clock3, FileText, Inbox, RefreshCw, Square, Users} from 'lucide-react'
import {active,clock,devicePhase,stages,type Api,type Run,type Summary,type Tr} from './model'
import s from './bot.module.css'

type Job = Pick<Run,'id'|'status'|'prompt'|'tokens'|'created'|'updated'> & {
  cloud?:boolean; deviceClaim?:boolean
  bot_id:string; stage?:string; file?:string; progress?:string; source?:string; steps?:number
}
const pending=(job:Job)=>active(job.status)||['deferred','sleeping'].includes(job.status)
type Common={api:Api; bots:Summary[]; tr:Tr; fail:(e:unknown)=>void}
export function TaskBoard({api,bots,tr,fail,token,visit,refresh,askingRun}:Common & {
 token:string;visit:(job:Job)=>void;refresh:()=>Promise<void>;askingRun?:string
}){
  const previous=useRef('')
  const {data,mutate,error}=useSWR<Job[]>(['bot-tasks',token],()=>api<Job[]>('/tasks'),{
    refreshInterval:items=>items?.some(job=>active(job.status))?2500:15000,
    onSuccess(items){
      const state=items.map(item=>item.id+':'+item.status).join(',')
      if(previous.current && previous.current!==state)void refresh().catch(fail)
      previous.current=state
    }
  })
  const [filter,select]=useState('all')
  const [busy,lock]=useState(false)
  const labels=stages(tr)
  const rows=(data||[]).filter(job=>filter==='all'||(filter==='active'?pending(job):!pending(job)))
  async function cancel(job:Job){
    if(busy)return
    lock(true)
    try{
      await api('/'+job.bot_id+'/runs/'+job.id+'/cancel','POST')
      window.dispatchEvent(new CustomEvent('bot-stop',{detail:job.id}))
      await Promise.all([mutate(),refresh()])
    }catch(e){fail(e)}finally{lock(false)}
  }
  return <>
    <div className={s.taskFilter}>{[['all',tr('全部','All')],['active',tr('进行中','Active')],['past',tr('历史','Recent')]].map(([key,label])=>
      <button key={key} aria-pressed={filter===key} onClick={()=>select(key)}>{label}</button>)}
      <button aria-label={tr('刷新任务','Refresh tasks')} title={tr('刷新任务','Refresh tasks')} onClick={()=>void mutate()}><RefreshCw size={14}/></button>
    </div>
    {error?<p role="alert">{error.message}</p>:!data?<div className={s.loading}/>:!rows.length?<div className={s.center}><Inbox size={22}/>{tr('暂无任务','No tasks')}</div>:null}
    {rows.map(job=>{
      const live=pending(job)
      const phase=live && job.progress && job.progress!=='running'?job.progress:
        devicePhase(job.status,job.deviceClaim,job.id===askingRun) || job.status
      const stop=tr('停止任务','Stop task')
      return <div className={s.job} key={job.id}>
        <button className={s.jobLink} onClick={()=>visit(job)}>
          <span className={s.jobMeta} data-live={live}>
            {phase==='done'?<Check size={14}/>:phase==='paused'?<CirclePause size={14}/>:<Clock3 size={14}/>}
            {bots.find(bot=>bot.id===job.bot_id)?.name} · {job.cloud && labels.cloud_browser+' · '}{labels[phase]||phase}
            <time>{clock(job.created,tr)}</time>
          </span>
          <span>{job.prompt}</span>
          <small>{job.file?<><FileText size={13}/> {job.file}</>:live && job.stage?labels[job.stage]:null}
            {!!job.steps && ' · '+job.steps+tr(' 步',' steps')}{!!job.tokens && ' · '+job.tokens+' tokens'}</small>
        </button>
        {live && job.status!=='waiting' && <button className={s.icon} disabled={busy} aria-label={stop} title={stop} onClick={()=>void cancel(job)}><Square size={14}/></button>}
      </div>
    })}
  </>
}
export function ReviewFile({api,bots,tr,fail,bot,run,sent}:Common & {bot:string;run:Run;sent:()=>void}){
 const [targets,pick]=useState<string[]>([])
 const [instruction,write]=useState('')
 const [busy,lock]=useState(false)
 const [key,setKey]=useState('')
 async function send(){
   if(!instruction.trim()||!targets.length||busy)return
   lock(true)
   const request=key||crypto.randomUUID()
   setKey(request)
   try{
     await api('/'+bot+'/runs/'+run.id+'/handoff','POST',{request_id:request,targets,instruction})
     sent()
   }catch(e){fail(e)}finally{lock(false)}
 }
 return <details className={s.handoff}>
   <summary><Users size={16}/>{tr('交给 Bot 处理','Send to Bots')}<ArrowRight size={15}/></summary>
   {bots.map(item=><label key={item.id}><input type="checkbox" disabled={busy||(!targets.includes(item.id)&&targets.length>=3)} checked={targets.includes(item.id)}
     onChange={()=>{setKey('');pick(old=>old.includes(item.id)?old.filter(i=>i!==item.id):[...old,item.id])}}/>{item.name}{item.id===bot?tr('（当前）',' (current)'):''}</label>)}
   <div className={s.reviewInput}>
     <textarea disabled={busy} placeholder={tr('例如，核对表格并计算总价','Check the table and calculate the total')} maxLength={2000} rows={3} value={instruction} onChange={e=>{setKey('');write(e.target.value)}}/>
     <button className={s.send} title={tr('发送文件任务','Send file task')} aria-label={tr('发送文件任务','Send file task')} disabled={busy||!targets.length||!instruction.trim()} onClick={()=>void send()}><ArrowUp size={16}/></button>
   </div>
 </details>
}
