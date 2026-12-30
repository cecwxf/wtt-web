import {useEffect,useMemo,useRef,useState} from 'react'
import {Download,Maximize2,Minimize2,PanelsTopLeft,RefreshCw} from 'lucide-react'
import useSWR from 'swr'
import type {Api,Tr} from './model'
import s from './market.module.css'

type Card={provider:string;title:string;html:string;name:string;arguments:object;result:object;tools:{name:string}[];drawio?:string}
type Pending={id:string|number;method:string;name:string;value:string}
// Only reviewed public drawing libraries may load. No cookies, host bridge or provider grants in the frame.
function documentFor(card:Card){
  const assets=card.provider==='draw-io'?'https://viewer.diagrams.net https://app.diagrams.net https://icons.diagrams.net':
    card.provider==='excalidraw'?'https://esm.sh':''
  const policy="default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'unsafe-inline' blob: "+assets+
    "; style-src 'unsafe-inline' "+assets+"; img-src data: blob: "+assets+"; font-src data: "+assets+
    "; connect-src "+(assets||"'none'")+"; worker-src blob:; frame-src 'none'"
  return '<!doctype html><meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="referrer" content="no-referrer">'+card.html
}

export function McpCard({api,tr,path,token,compose,initiallyOpen=false}:{api:Api;tr:Tr;path:string;token:string;compose:(text:string)=>void;initiallyOpen?:boolean}){
  const [visible,show]=useState(initiallyOpen)
  useEffect(()=>{if(initiallyOpen)show(true)},[initiallyOpen])
  const {data,error,mutate}=useSWR<Card>(visible?['mcp-card',path,token]:null,()=>api(path),{
    revalidateOnFocus:false,revalidateOnReconnect:false,shouldRetryOnError:false})
  const ref=useRef<HTMLIFrameElement>(null)
  const [height,resize]=useState(360),[large,expand]=useState(false)
  const [pending,ask]=useState<Pending>(),[busy,wait]=useState(false)
  const [context,setContext]=useState('')
  const doc=useMemo(()=>data?documentFor(data):'',[data])
  const [ready,start]=useState(false)
  const lock=useRef(false)
  function send(packet:object){ref.current?.contentWindow?.postMessage({jsonrpc:'2.0',...packet},'*')}
  useEffect(()=>{
    if(!data||!visible)return
    function receive(e:MessageEvent){
      if(!data||!ref.current||e.source!==ref.current.contentWindow||e.origin!=='null'||e.data?.jsonrpc!=='2.0')return
      const {method,id,params={}}=e.data
      if(!params||typeof params!=='object'||typeof method!=='string')return
      const respond=(result:object)=>send({id,result})
      const reject=()=>send({id,error:{code:-32601,message:'Not supported or busy'}})
      if(method==='ui/initialize'){
        respond({protocolVersion:'2026-01-26',hostInfo:{name:'WTT Bot',version:'1.1.0'},
          hostCapabilities:{serverTools:{listChanged:false},message:{text:{}},openLinks:{},updateModelContext:{text:{}}},
          hostContext:{theme:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light',displayMode:'inline',
          locale:navigator.language,platform:'desktop'}})
      }else if(method==='ui/notifications/initialized'){
        start(true)
        send({method:'ui/notifications/tool-input',params:{arguments:data.arguments}})
        send({method:'ui/notifications/tool-result',params:data.result})
      }else if(method==='ui/notifications/size-changed'&&Number.isFinite(params.height)){
        resize(Math.min(1200,Math.max(120,Math.ceil(params.height))))
      }else if(method==='tools/list')respond({tools:data.tools})
      else if(method==='ping')respond({})
      else if(typeof id==='number'||typeof id==='string'){
        if(lock.current&&method!=='ui/update-model-context')return reject()
        let name='',value=''
        if(method==='tools/call'&&data.tools.some(t=>t.name===params.name)){
          name=params.name
          try{value=JSON.stringify(params.arguments||{},null,2)}catch{return reject()}
        }else if(method==='ui/message'||method==='ui/update-model-context'){
          if(!Array.isArray(params.content))return reject()
          value=params.content.filter((p:{type:string;text?:unknown})=>p?.type==='text'&&typeof p.text==='string').map((p:{text:string})=>p.text).join('\n')
          // Context updates are local snapshots, not a command to send a message.
          if(method==='ui/update-model-context'){
            if(value.length>32000)return reject()
            setContext(value)
            return respond({})
          }
        }else if(method==='ui/open-link'){
          try{
            const url=new URL(params.url)
            if(url.protocol!=='https:'||url.username||url.password)return reject()
            value=url.href
          }catch{return reject()}
        }else return reject()
        if(!value||value.length>32000)return reject()
        lock.current=true
        ask({id,name,value,method})
      }
    }
    window.addEventListener('message',receive)
    return ()=>window.removeEventListener('message',receive)
  },[data,visible])
  async function decide(yes:boolean){
    if(!pending||busy)return
    wait(true)
    const {id,value,method,name}=pending
    try{
      if(!yes)send({id,error:{code:-32000,message:'Declined'}})
      else if(method==='tools/call'){
        const result=await api(path+'/call','POST',{name,arguments:JSON.parse(value)})
        send({id,result})
      }else{
        if(method==='ui/open-link')window.open(value,'_blank','noopener,noreferrer')
        else compose(value)
        send({id,result:{}})
      }
    }catch{send({id,error:{code:-32001,message:'Could not confirm outcome'}})}
    finally{wait(false);ask(undefined);lock.current=false}
  }
  return <div className={s.card} data-large={large}>
    <button type="button" disabled={busy} onClick={()=>{show(!visible);expand(false);start(false);ask(undefined);setContext('');lock.current=false}}>
      <PanelsTopLeft size={16}/>{visible?tr('收起应用','Close app'):tr('打开交互卡片','Open interactive card')} {data?.title}
    </button>
    {visible&&error&&<button type="button" onClick={()=>mutate()}><RefreshCw size={14}/>{tr('无法加载，重试','Reload app')}</button>}
    {visible&&!error&&!ready&&<small>{tr('正在加载应用…','Loading app…')}</small>}
    {visible&&data&&<>
      {data.provider==='private-diagram'&&data.drawio&&<button type="button" title={tr('下载可编辑图','Download editable diagram')}
        aria-label={tr('下载可编辑图','Download editable diagram')} onClick={()=>{
          const a=document.createElement('a')
          a.href=URL.createObjectURL(new Blob([data.drawio!],{type:'application/octet-stream'}))
          a.download='architecture.drawio'
          a.click()
          setTimeout(()=>URL.revokeObjectURL(a.href),30000)
        }}><Download size={16}/></button>}
      <button type="button" aria-label={tr('切换大小','Resize')} onClick={()=>expand(!large)}>{large?<Minimize2 size={16}/>:<Maximize2 size={16}/>}</button>
      <iframe title={data.title} sandbox="allow-scripts" referrerPolicy="no-referrer" ref={ref}
        style={{height:large?'77vh':height,maxHeight:!large&&data.provider==='private-diagram'?'62dvh':undefined}} srcDoc={doc}/>
      {context&&<details><summary>{tr('应用数据','App data')}</summary><pre>{context}</pre>
        <button type="button" onClick={()=>compose(context)}>{tr('加入草稿','Add to draft')}</button></details>}
      {pending&&<div><b>{pending.name||(pending.method==='ui/open-link'?tr('外部链接','External link'):tr('应用消息','App message'))}</b><pre>{pending.value}</pre>
        <button type="button" disabled={busy} onClick={()=>decide(false)}>{tr('拒绝','Decline')}</button>
        <button type="button" disabled={busy} onClick={()=>decide(true)}>{pending.name?tr('批准调用','Approve call'):pending.method==='ui/open-link'?tr('打开链接','Open link'):tr('加入草稿','Add to draft')}</button></div>}
    </>}
  </div>
}
