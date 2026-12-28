import {useEffect,useRef,useState} from 'react'
import {ArrowDown,ArrowLeft,ArrowUp,RefreshCw} from 'lucide-react'
import type {Api,Tr} from './model'
import s from './settings.module.css'

type Common={api:Api;tr:Tr;id:string;refresh:()=>Promise<unknown>}
export type BrowserState={session:string;control:boolean;controller?:string;origin:string;broadcast:boolean}
type Frame=BrowserState&{revision:number;image:string;remaining:number;closed?:boolean}
export type Operation={id:string;action:string;target:string;actor:string;created:string;content?:string;state:string;mine:boolean;review:boolean}

export function TeamBrowser({api,tr,id,browser,owner,members,refresh}:Common&{
  browser?:BrowserState;owner:boolean;members:{id:string;name:string;role:string}[]
}){
  const path='/shared/'+id+'/browser'
  const [url,set]=useState('')
  const [target,select]=useState('')
  const [frame,show]=useState<Frame>()
  const [text,type]=useState('')
  const [busy,wait]=useState(false)
  const [error,warn]=useState('')
  const [confirm,ask]=useState('')
  const [retry,again]=useState(0)
  const writing=useRef(false)
  const session=browser?.session
  useEffect(()=>{
    if(!session)return
    let stop=false,timer:ReturnType<typeof setTimeout>
    async function poll(){
      try{
        if(!document.hidden&&!writing.current){
          const value=await api<Frame>(path,'POST',{op:'input',session,event:{op:'frame'}})
          if(stop)return
          if(value.closed){show(undefined);await refresh();return}
          if(!writing.current)show(value)
        }
      }catch{
        if(!stop){show(undefined);warn(tr('画面已暂停，请刷新','Paused. Refresh to reconnect'));void refresh()}
        return
      }
      if(!stop)timer=setTimeout(poll,2000)
    }
    void poll()
    return ()=>{stop=true;clearTimeout(timer)}
  },[api,path,session,retry,refresh,tr])
  const current=frame?.session===session?frame:undefined
  async function run(op:string,event?:object){
    if(writing.current)return
    writing.current=true;wait(true);warn('')
    try{
      await api(path,'POST',{op,session,url:op==='open'?url:'',target,event:event?{revision:current?.revision,...event}:null})
      if(op!=='input')await refresh()
      ask('');type('');select('')
    }catch(e){warn(e instanceof Error?e.message:tr('操作失败','Action failed'));void refresh()}
    finally{writing.current=false;wait(false);again(n=>n+1)}
  }
  const can=current?.control&&browser?.control&&!busy
  const reload=()=>{warn('');again(n=>n+1);void refresh()}
  return <section><h3>{tr('临时云浏览器','Temporary cloud browser')}</h3><div className={s.group}>
    {!browser?owner?<div className={s.actions}>
      <input type="url" placeholder="https://" aria-label="URL" value={url} onChange={e=>set(e.target.value)} className={s.teamInput}/>
      <button disabled={busy||!url.startsWith('https://')} onClick={()=>run('open')}>{tr('打开','Open')}</button>
    </div>:<div className={s.actions}><span>{tr('当前没有共享画面','No shared screen')}</span>
      <button onClick={reload}>{tr('刷新','Refresh')}</button></div>:<>
      <div className={s.actions}><span>{browser.origin} · {browser.broadcast?tr('团队可见','Shared'):tr('仅自己','Private')}
        {current?' · '+current.remaining+'s':''}</span>
        <button onClick={reload} aria-label={tr('刷新','Refresh')}><RefreshCw size={16}/></button>
        {owner&&<button disabled={busy} onClick={()=>run('close')}>{tr('结束','End')}</button>}
      </div>
      {current?.image?<button className={s.teamScreen} disabled={!can} aria-label={tr('浏览器画面','Browser view')} onClick={e=>{
        if(!e.detail)return
        const r=e.currentTarget.getBoundingClientRect()
        void run('input',{op:'click',x:Math.floor((e.clientX-r.left)*1024/r.width),y:Math.floor((e.clientY-r.top)*720/r.height)})
      }} style={{backgroundImage:'url(data:image/jpeg;base64,'+current.image+')'}}/>:<p>{tr('正在连接…','Connecting…')}</p>}
      {current?.control&&browser.control?<div className={s.actions}>
        <button disabled={busy} aria-label={tr('后退','Back')} onClick={()=>run('input',{op:'back'})}><ArrowLeft size={16}/></button>
        {[-480,480].map(dy=><button disabled={busy} aria-label={dy<0?tr('向上','Up'):tr('向下','Down')} key={dy}
          onClick={()=>run('input',{op:'scroll',dy})}>{dy<0?<ArrowUp size={16}/>:<ArrowDown size={16}/>}</button>)}
        <input className={s.teamInput} value={text} maxLength={1200} placeholder={tr('输入文字','Text')} onChange={e=>type(e.target.value)}/>
        <button disabled={busy||!text} onClick={()=>run('input',{op:'type',text})}>{tr('输入','Type')}</button>
        {['Tab','Enter','Backspace'].map(key=><button key={key} disabled={busy} onClick={()=>run('input',{op:'key',key})}>{key}</button>)}
      </div>:<p>{tr('仅观看','View only')}</p>}
      {owner&&<div className={s.actions}>
        {browser.broadcast?<><button disabled={busy} onClick={()=>run('private')}>{tr('停止共享','Stop sharing')}</button>
          {!browser.control&&<button disabled={busy} onClick={()=>run('share')}>{tr('取回控制','Take control')}</button>}
          <select aria-label={tr('选择队友','Teammate')} value={target} onChange={e=>{select(e.target.value);ask('')}}>
            <option value="">{tr('选择队友','Teammate')}</option>
            {members.filter(m=>m.role!=='owner').map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>
          <button disabled={busy||!target} onClick={()=>confirm==='transfer'?run('transfer'):ask('transfer')}>
            {confirm==='transfer'?tr('确认允许操作当前网站','Allow control of this site'):tr('移交控制','Hand off')}</button></>:
          <button disabled={busy} onClick={()=>confirm==='share'?run('share'):ask('share')}>
            {confirm==='share'?tr('确认让所有队友看到网页内容','Confirm all members can see this page'):tr('共享画面','Share screen')}</button>}
      </div>}
    </>}
    {error&&<p role="alert">{error}</p>}
  </div></section>
}

export function TeamReview({api,tr,id,ops,refresh,notion}:Common&{ops:Operation[];notion:boolean}){
  const [body,type]=useState(''),[page,set]=useState(''),[confirm,ask]=useState('')
  const [busy,wait]=useState(false),[error,warn]=useState(false)
  const [kind,choose]=useState('task')
  const pending=useRef('')
  async function act(action:string,request?:string){
    wait(true);warn(false)
    if(!request&&!pending.current)pending.current=crypto.randomUUID()
    try{
      await api('/shared/'+id+'/decisions','POST',request?{action,id:request}:
        {action,id:pending.current,content:body,page:action==='comment'?page:null})
      if(!request){type('');set('');pending.current=''}
      ask('')
    }catch{warn(true)}finally{wait(false);void refresh()}
  }
  const states:Record<string,string>={done:tr('已完成','Done'),pending:tr('待审批','Pending'),unknown:tr('结果未知，先核对','Check remote result'),
    expired:tr('已过期','Expired'),sending:tr('提交中','Sending'),rejected:tr('已拒绝','Rejected'),cancelled:tr('已取消','Cancelled')}
  const names:Record<string,string>={task:tr('团队任务','Team task'),comment:tr('Notion 评论','Notion comment'),query:tr('工具查询','Tool query'),
    skill:tr('技能','Skill'),learn:'Microsoft Learn',suggest:tr('知识','Knowledge'),scope:tr('权限调整','Access change'),
    'browser.open':tr('打开浏览器','Open browser'),'browser.share':tr('共享画面','Share screen'),'browser.transfer':tr('移交控制','Hand off'),
    'browser.private':tr('停止共享','Stop sharing'),approve:tr('通过','Approved'),reject:tr('拒绝','Rejected'),delete:tr('删除','Deleted')}
  return <section><h3>{tr('请求审批','Request approval')}</h3><div className={s.group}>
    <div className={s.actions}><span>{tr('执行操作','Action')}</span>
      <select value={kind} onChange={e=>choose(e.target.value)}><option value="task">{names.task}</option>
        {notion&&<option value="comment">{names.comment}</option>}</select></div>
    {kind==='comment'&&<input placeholder="Notion page UUID" className={s.teamInput} value={page} onChange={e=>set(e.target.value)}/>}
    <textarea className={s.entry} maxLength={1800} placeholder={tr('待审核内容','Content to review')} value={body} onChange={e=>type(e.target.value)}/>
    <div className={s.actions}><button onClick={()=>void refresh()}>{tr('刷新','Refresh')}</button>
      <button disabled={busy||!body.trim()||kind==='comment'&&(!notion||!page)} onClick={()=>act(kind)}>{tr('提交审批','Submit request')}</button></div>
    {error&&<p role="alert">{tr('未完成，请核对审批记录和权限','Check permissions and review history')}</p>}
    {ops.map(o=><div className={s.note} key={o.id}><small>{o.actor} · {new Date(o.created).toLocaleString()} · {states[o.state]}</small>
      <div>{names[o.action]||o.action} · {o.target}{o.content?'\n'+o.content:''}</div>
      {o.state==='pending'&&<div className={s.actions}>
        {o.mine&&<button disabled={busy} onClick={()=>act('cancel',o.id)}>{tr('撤回','Cancel')}</button>}
        {o.review&&<><button disabled={busy} onClick={()=>act('reject',o.id)}>{tr('拒绝','Reject')}</button>
          <button disabled={busy} onClick={()=>confirm===o.id?act('approve',o.id):ask(o.id)}>
            {confirm===o.id?tr('确认执行','Confirm execution'):tr('批准','Approve')}</button></>}
      </div>}
    </div>)}
  </div></section>
}
