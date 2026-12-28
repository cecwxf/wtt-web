import {useEffect,useRef,useState} from 'react'
import {ArrowLeft,ArrowUp,ArrowDown,CornerDownLeft,Delete,RotateCw,Square,Trash2,ArrowRight,Hand,Check,Sparkles} from 'lucide-react'
import type {Api,Tr} from './model'
import s from './remote.module.css'

type Frame={id?:string;image?:string;revision:number;remaining:number;origin?:string;taken:boolean;closed?:boolean;proposal?:{id:number;label:string;value:string}[]}
type Revision={run:string;text:string}
export default function RemoteBrowser({api,root,tr,refresh,initial,start,revision,accepted}:{
  revision?:Revision;accepted?:(update:Revision)=>void
  api:Api;root:string;tr:Tr;refresh:()=>Promise<unknown>;initial?:string;start?:string
}){
  const path=root+'/interactive'
  const [url,address]=useState(start||'')
  const [rid,select]=useState(initial)
  const [frame,set]=useState<Frame>()
  const [error,warn]=useState('')
  const [busy,lock]=useState(false)
  const [instruction,write]=useState('')
  const [secret,input]=useState('')
  const [edits,preview]=useState<Frame['proposal']>()
  const running=useRef(false)
  const launched=useRef(false)
  const rev=useRef(0)
  const poll=useRef<Promise<void>|null>(null)
  const label=tr('云端私有浏览器','Private cloud browser')
  useEffect(()=>{if(initial&&initial!==rid)setActive(initial)},[initial])
  function setActive(id?:string){
    select(id);set(undefined);preview(undefined);input('');write('')
  }
  async function command(op:string,data:object={}){
    if(running.current)return
    running.current=true;lock(true);warn('')
    try{
      await poll.current
      if(!rid && op==='open'&&!/^https:\/\//i.test(url))throw Error(tr('请输入 HTTPS 地址','Enter an HTTPS URL'))
      if(rid&&op!=='close'&&op!=='take'&&frame?.revision!==rev.current)throw Error(tr('页面已变化，请重试','Page changed. Try again.'))
      if(op==='forget'){
        if(confirm(tr('清除此 Bot 在云端保存的全部网站数据？','Clear all sites saved for this Bot?'))){
          await api(path,'DELETE');address('')
        }
        return
      }
      const result=await api<Frame>(rid?path+'/'+rid:path,'POST',rid?{op,revision:rev.current,...data}:{url})
      if(result.closed){setActive();void refresh();return}
      rev.current=result.revision
      preview(result.proposal)
      if(result.id){select(result.id);set(result);void refresh()}
      else set(previous=>previous&&({...previous,...result}))
      if(op==='type') input('')
      if(op==='apply') write('')
    }catch(e){
      warn((e as Error).message);preview(undefined);void refresh()
    }finally{running.current=false;lock(false)}
  }
  useEffect(()=>{
    if(!initial&&start&&!launched.current){launched.current=true;void command('open')}
  },[])
  useEffect(()=>{
    if(!rid)return
    let stop=false,timer:ReturnType<typeof setTimeout>
    async function read(){
      if(stop||running.current||document.hidden)return
      try{
        const f=await api<Frame>(path+'/'+rid,'POST',{op:'frame'})
        if(stop)return
        if(f.closed){setActive();void refresh();stop=true;return}
        if(rev.current!==f.revision)preview(undefined)
        rev.current=f.revision
        set(f)
      }catch(e){
        if(stop)return
        warn((e as Error).message)
        if((e as Error).message==='Browser ended'){stop=true;setActive();void refresh()}
      }
    }
    function tick(){
      if(stop)return
      poll.current=read().finally(()=>{if(!stop)timer=setTimeout(tick,950)})
    }
    tick()
    return ()=>{stop=true;clearTimeout(timer)}
  },[rid,path,api])
  const submitted=useRef<Revision>()
  useEffect(()=>{
    if(!revision||revision.run!==rid||!frame||busy||running.current||submitted.current===revision)return
    submitted.current=revision
    write(revision.text)
    preview(undefined)
    accepted?.(revision)
    void command('plan',{text:revision.text})
  },[revision,rid,frame,busy,accepted])
  const manual=frame?.taken&&!edits
  return <div className={s.view}>
    {!rid?<form onSubmit={e=>{e.preventDefault();void command('open')}}>
      <input aria-label={label} type="url" required placeholder="https://" value={url} onChange={e=>address(e.target.value)}/>
      <button title={tr('打开','Open')} disabled={busy}><ArrowRight/></button>
      <button type="button" disabled={busy} onClick={()=>command('forget')} title={tr('清除登录数据','Clear saved sites')}><Trash2/></button>
    </form>:<>
      <div><strong>{frame?.origin||label}</strong><small>{frame?.remaining}s</small>
        <button title={tr('结束会话','End session')} disabled={busy} onClick={()=>command('close')}><Square/></button></div>
      {frame?.image&&<img alt={label} draggable={false} src={'data:image/jpeg;base64,'+frame.image}
        onClick={e=>{
          if(!manual||busy||rev.current!==frame.revision)return
          const b=e.currentTarget.getBoundingClientRect()
          void command('click',{x:Math.floor((e.clientX-b.x)*1024/b.width),y:Math.floor((e.clientY-b.y)*720/b.height)})
        }}/>}
      <div>
        <button disabled={busy} onClick={()=>command('take')} title={tr('接管并撤销待执行操作','Take over and clear edits')}><Hand/>{tr('接管','Take over')}</button>
        <button title={tr('后退','Back')} disabled={!manual||busy} onClick={()=>command('back')}><ArrowLeft/></button>
        <button title={tr('重新载入','Reload')} disabled={!manual||busy} onClick={()=>command('reload')}><RotateCw/></button>
        <button title={tr('向上','Up')} disabled={!manual||busy} onClick={()=>command('scroll',{dy:-440})}><ArrowUp/></button>
        <button title={tr('向下','Down')} disabled={!manual||busy} onClick={()=>command('scroll',{dy:440})}><ArrowDown/></button>
      </div>
      {manual&&<form onSubmit={e=>{e.preventDefault();void command('type',{text:secret})}}>
        <input type="password" maxLength={1200} autoComplete="new-password" value={secret} onChange={e=>input(e.target.value)} placeholder={tr('私密输入','Private input')}/>
        <button disabled={busy||!secret}>{tr('输入','Type')}</button>
        <button type="button" disabled={busy} onClick={()=>command('key',{key:'Tab'})}>Tab</button>
        <button type="button" title="Backspace" disabled={busy} onClick={()=>command('key',{key:'Backspace'})}><Delete/></button>
        <button type="button" title="Enter" disabled={busy} onClick={()=>command('key',{key:'Enter'})}><CornerDownLeft/></button>
      </form>}
      {edits?<article>{edits.map(e=><p key={e.id}>{e.label.replace(/[:：]\s*$/,'')}: <b>{e.value}</b></p>)}
        <button disabled={busy} onClick={()=>command('apply')}><Check/>{tr('确认填写','Apply edits')}</button></article>:
        <form onSubmit={e=>{e.preventDefault();void command('plan',{text:instruction})}}>
          <input maxLength={1200} placeholder={tr('让 Bot 拟定表单内容','Plan form edits with Bot')} value={instruction} onChange={e=>write(e.target.value)}/>
          <button disabled={!instruction.trim()||busy} title={tr('预览','Preview')}><Sparkles/></button>
        </form>}
    </>}
    {busy&&<progress/>}
    {error&&<p role="alert">{error}</p>}
  </div>
}
