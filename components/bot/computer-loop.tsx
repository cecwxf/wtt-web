import {useEffect,useRef,useState} from 'react'
import {Check,Hand,Monitor,Play,Plus,RefreshCw,Square,X,LoaderCircle,ArrowUp} from 'lucide-react'
import {getDesktopBridge,type NativeControl} from '@/lib/desktop'
import type {Api,Tr} from './model'
import s from './computer-loop.module.css'

type Props={bot:string;api:Api;tr:Tr;initial:string;refresh:()=>Promise<unknown>}
type Phase='idle'|'planning'|'review'|'running'|'paused'|'done'|'failed'|'recovering'|'stopped'
type Plan={id:string;actions:{index:number;value:string}[]}
type App={pid:number;name:string}
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms))
export default function ComputerLoop({bot,api,tr,initial,refresh}:Props){
  const native=getDesktopBridge()!.computer!
  const [apps,list]=useState<App[]>([])
  const [selected,select]=useState<number[]>([])
  const [goal,write]=useState(initial)
  const [phase,change]=useState<Phase>('idle')
  const [plan,setPlan]=useState<NativeControl[]>([])
  const [index,advance]=useState(0)
  const [note,show]=useState('')
  const [retry,count]=useState(0)
  const [hotkey,keyHint]=useState(false)
  const [pending,lock]=useState(false)
  const [result,display]=useState('')
  const box=useRef({key:'',rid:'',version:0,paused:false,completed:[] as number[],replans:0,ended:true,attempts:0})
  const base='/'+bot+'/computer'
  const working=['running','recovering'].includes(phase)
  const active=working||['planning','review','paused'].includes(phase)
  const names:Record<Phase,string>={idle:tr('本机任务','Mac task'),planning:tr('正在规划','Planning'),review:tr('确认操作','Review steps'),
    running:tr('正在执行','Running'),paused:tr('已接管','Paused'),done:tr('已验证完成','Verified'),failed:tr('需要检查','Needs review'),
    recovering:tr('重新检查窗口','Checking windows'),stopped:tr('已停止','Stopped')}
  const call=(op:string,args={})=>native(bot,op,{key:box.current.key,...args})
  const report=(stage:string,n=box.current.completed.length)=>api(base+'/'+box.current.rid,'POST',{stage,index:n})
  async function load(){
    const {apps=[]}=await call('list')
    list(apps)
    select(old=>old.length?old.filter(pid=>apps.some(a=>a.pid===pid)):apps.filter(a=>initial.toLowerCase().includes(a.name.toLowerCase())).slice(0,3).map(a=>a.pid))
  }
  function finish(status:'done'|'failed'|'cancelled',message=''){
    const b=box.current
    if(b.ended)return
    b.ended=true;b.version++
    void call('stop')
    change(status==='cancelled'?'stopped':status)
    show(message);lock(false)
    if(b.rid)void report(status).catch(()=>show(tr('状态未同步','Status not synced'))).finally(refresh)
  }
  useEffect(()=>{
    const b=box.current
    void load().catch(e=>show(e.message))
    function cancelled(event:Event){if((event as CustomEvent).detail===b.rid)finish('cancelled')}
    function hide(){if(document.hidden&&!b.ended)take()}
    window.addEventListener('bot-stop',cancelled)
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      window.removeEventListener('bot-stop',cancelled);document.removeEventListener('visibilitychange',hide)
      if(!b.ended)finish('cancelled')
    }
  },[bot])
  useEffect(()=>{
    if(!active)return
    const timer=setInterval(async()=>{
      const b=box.current
      if(!b.key||b.ended)return
      const r=await call('status').catch(()=>({error:'Session ended',paused:false}))
      if(r.error)finish('failed',r.error)
      else if(r.paused&&!b.paused&&!pending)take()
    },750)
    return ()=>clearInterval(timer)
  },[active,pending])
  function take(){
    const b=box.current
    if(b.ended||b.paused)return
    b.paused=true
    void call('pause')
    change('paused')
    if(b.rid)void report('paused').catch(()=>{})
  }
  async function prepare(repair=false){
    const b=box.current
    if(!repair){
      Object.assign(b,{ended:false,paused:false,rid:'',key:'',completed:[],replans:0,attempts:0})
      count(0);advance(0);setPlan([]);display('')
    }
    const v=++b.version
    change('planning');show('');lock(true)
    try{
      if(!repair){
        const opened=await call('connect',{pids:selected})
        if(v!==b.version){if(opened.key)void call('stop');return}
        if(!opened.key)throw Error(opened.error||'Connection failed')
        b.key=opened.key;keyHint(!!opened.hotkey)
      }
      const seen=await call('observe')
      if(v!==b.version)return
      if(!seen.controls?.length)throw Error(seen.error||tr('无可用控件','No accessible controls'))
      const controls=seen.controls.map(({name:app,label,kind,checked})=>({app,label,kind,checked}))
      const answer=await api<Plan>(base+(b.rid?'?rid='+b.rid:''),'POST',{
        instruction:goal,controls,completed:b.completed,reason:repair?'changed':'start'})
      if(v!==b.version){void api(base+'/'+answer.id,'POST',{stage:'cancelled',index:0}).catch(()=>{});return}
      if(!answer.actions.length){b.rid='';throw Error(tr('无法规划完整操作，请明确目标和控件','No complete plan. Specify apps and controls.'))}
      b.rid=answer.id
      setPlan(answer.actions.map(a=>({...seen.controls![a.index],value:a.value})))
      advance(0);change(b.paused?'paused':'review');void refresh()
    }catch(e){if(v===b.version)finish('failed',(e as Error).message)}
    finally{if(v===b.version)lock(false)}
  }
  async function execute(){
    const b=box.current,v=b.version
    lock(true);show('')
    try{
      const auth=await call('approve',{plan:plan.slice(index)})
      if(v!==b.version)return
      if(!auth.ok){show(auth.error||'Cancelled');return}
      if(b.paused)await report('resumed')
      b.paused=false;change('running')
      for(let i=index;i<plan.length;i++){
        if(b.ended||v!==b.version||b.paused)return
        let verified=false
        for(let attempt=0;attempt<3;attempt++){
          if(attempt){
            count(++b.attempts);change('recovering')
            await report('retry');await wait(attempt*900)
          }
          if(v!==b.version||b.paused)return
          await report('observed')
          if(v!==b.version||b.paused)return
          const effect=await call('next')
          if(v!==b.version)return
          if(effect.verified){
            b.completed.push(plan[i].id)
            advance(i+1);verified=true
            if(effect.result)display(effect.result)
            await report('verified')
            if(effect.paused||b.paused){take();return}
            change('running');break
          }
          if(effect.error==='Paused'||b.paused){take();return}
          if(!effect.retry)throw Error(effect.error||'Effect not confirmed')
          if(attempt===2){
            if(effect.error==='Control changed'&&b.replans++<2){await prepare(true);return}
            throw Error(effect.error||'Recovery limit reached')
          }
        }
        if(!verified)return
        await wait(480)
      }
      if(v===b.version&&!b.paused)finish('done')
    }catch(e){if(v===b.version)finish('failed',(e as Error).message)}
    finally{if(v===b.version)lock(false)}
  }
  return <div className={s.loop}>
    <div className={s.apps}>
      {apps.filter(a=>selected.includes(a.pid)).map(a=><button disabled={active} key={a.pid} onClick={()=>select(selected.filter(id=>id!==a.pid))}>
        <Monitor size={15}/>{a.name}{!active&&<X size={14}/>}</button>)}
      {!active&&selected.length<3&&<label><Plus size={16}/>{tr('选择应用','Add app')}
        <select value="" aria-label={tr('选择应用','Add app')} onChange={e=>select([...selected,Number(e.target.value)])}>
          <option value="" disabled>{tr('选择应用','Add app')}</option>
          {apps.filter(a=>!selected.includes(a.pid)).map(a=><option value={a.pid} key={a.pid}>{a.name}</option>)}
        </select>
      </label>}
      {!active&&<button onClick={load} title={tr('刷新','Refresh')}><RefreshCw size={15}/></button>}
    </div>
    <div className={s.prompt}><textarea disabled={active} maxLength={1200} rows={3} placeholder={tr('让 Bot 在 Mac 上做什么？','What should Bot do on your Mac?')} value={goal} onChange={e=>write(e.target.value)}/>
      {!active&&<button className={s.primary} title={tr('生成计划','Plan task')} disabled={!selected.length||!goal.trim()} onClick={()=>prepare()}><ArrowUp size={18}/></button>}
    </div>
    <div className={s.bar} role="status">
      {(working||phase==='planning')&&<LoaderCircle className={s.spin} size={16}/>}
      <strong>{names[phase]}</strong>{plan.length>0&&<small>{index} / {plan.length}</small>}
      {!!retry&&<small>{tr('恢复','Retries')} {retry}</small>}
    </div>
    {active&&<div className={s.actions}>
      {working&&<button className={s.primary} title={hotkey?'⌘⇧.':names.paused} onClick={take}><Hand size={16}/>{tr('接管','Take over')}</button>}
      {(phase==='review'||phase==='paused')&&<button className={s.primary} disabled={pending} onClick={execute}><Play size={15}/>{phase==='paused'?tr('继续','Resume'):tr('执行计划','Run plan')}</button>}
      <button onClick={()=>finish('cancelled')}><Square size={14}/>{tr('停止','Stop')}</button>
    </div>}
    {note&&<p role="alert">{note}</p>}
    {result&&<output>{tr('计算器回读','Calculator')} · {result}</output>}
    <ol>{plan.map((step,i)=><li key={i} data-now={i===index} data-done={i<index}>
      <span>{i<index?<Check size={14}/>:i+1}</span>
      <div><small>{step.name}</small><div>{step.label}{step.value&&' · '+step.value.replaceAll('{{result}}',result||tr('计算结果','Result'))}</div></div>
    </li>)}</ol>
  </div>
}
