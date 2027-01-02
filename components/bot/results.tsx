import {useState} from 'react'
import useSWR from 'swr'
import {ArrowLeft,FileText,Trash2,RefreshCw,Globe2,Copy,Unlink} from 'lucide-react'
import type {Api,Run,Routine,Tr} from './model'
import Markdown from './markdown'
import {PageExport} from './page-export'
import s from './bot.module.css'

type Page={id:string;title:string;run_id:string;routine_id?:string}
type Props={api:Api;token:string;root:string;tr:Tr;source?:Run;routines:Routine[];fail:(e:unknown)=>void}
export function Pages({api,root,token,tr,source,routines,fail}:Props){
  const path=root+'/pages'
  const list=useSWR<Page[]>(['pages',token,root],()=>api(path))
  const [id,select]=useState('')
  const [query,search]=useState('')
  const [saving,lock]=useState(false)
  const [title,name]=useState(source?.prompt.slice(0,64)||'')
  const [target,replace]=useState('')
  const [routine,bind]=useState('')
  const [editing,edit]=useState(!!source)
  const detail=useSWR<{title:string;answer:string;updated:string}>(id?['page',token,root,id]:null,()=>api(path+'/'+id))
  if(editing&&source)return <form className={s.lesson} onSubmit={async e=>{
    e.preventDefault()
    if(saving)return
    lock(true)
    try{
      const row=await api<Page>(path,'POST',{run:source.id,title,replace:target||null,routine:routine||null})
      select(row.id);edit(false);void list.mutate()
    }catch(e){fail(e)}finally{lock(false)}
  }}>
    <select aria-label={tr('选择页面','Choose page')} value={target} onChange={e=>{
      const selected=list.data?.find(p=>p.id===e.target.value)
      replace(e.target.value);name(selected?.title||source.prompt.slice(0,64));bind(selected?.routine_id||'')
    }}>
      <option value="">{tr('新建页面','New page')}</option>
      {list.data?.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
    </select>
    <input required maxLength={100} disabled={!!target} aria-label={tr('页面标题','Page title')} value={title} onChange={e=>name(e.target.value)}/>
    <select aria-label={tr('自动更新','Auto-update')} value={routine} onChange={e=>bind(e.target.value)}>
      <option value="">{tr('仅保存本次结果','Save this result only')}</option>
      {routines.map(r=><option key={r.id} value={r.id}>{tr('跟随例行任务 · ','Follow routine · ')}{r.prompt.slice(0,55)}</option>)}
    </select>
    <button disabled={saving||!title.trim()}>{target?tr('更新页面','Update page'):tr('保存页面','Save page')}</button>
  </form>
  if(id)return <>
    <div className={s.row}>
      <button title={tr('返回','Back')} onClick={()=>select('')}><ArrowLeft size={16}/></button>
      <strong>{detail.data?.title}</strong>
      <button title={tr('刷新','Refresh')} onClick={()=>void detail.mutate()}><RefreshCw size={16}/></button>
    </div>
    {detail.error?<p role="alert">{detail.error.message}</p>:detail.data&&<>
      <small>{new Date(detail.data.updated).toLocaleString()}</small>
      <PageExport key={id+detail.data.updated} id={id} tr={tr} title={detail.data.title} answer={detail.data.answer}/>
      <Markdown text={detail.data.answer}/>
    </>}
  </>
  return <section className={s.lesson}>
    <input type="search" value={query} onChange={e=>search(e.target.value)} placeholder={tr('搜索私人成果页','Search private pages')}/>
    {list.error&&<p role="alert">{list.error.message}</p>}
    {list.data?.filter(p=>p.title.toLowerCase().includes(query.toLowerCase())).map(p=>
      <div className={s.row} key={p.id}>
        <button className={s.line} onClick={()=>select(p.id)}><FileText size={15}/>{p.title}</button>
        <button title={tr('删除页面','Delete page')} onClick={async()=>{
          if(!confirm(tr('只删除此页面？原对话保留。','Delete this page only? Chat is preserved.')))return
          try{await api(path+'/'+p.id,'DELETE');await list.mutate()}catch(e){fail(e)}
        }}><Trash2 size={15}/></button>
      </div>)}
    {list.data?.length===0&&<small>{tr('暂无已保存的页面','No saved pages')}</small>}
  </section>
}

type Preview={url?:string;prompt?:string;busy:boolean;status?:string;published:boolean;revision?:number;request_id?:string}
type WorkshopProps=Pick<Props,'api'|'root'|'tr'|'token'> & {name:string;initial:string}

export function Studio({api,root,name,token,tr,initial}:WorkshopProps){
  const path=root+'/preview'
  const [prompt,write]=useState(initial)
  const [saving,lock]=useState(false)
  const [error,fail]=useState('')
  const [copied,notice]=useState(false)
  const [request,rotate]=useState<{id:string;text:string}>()
  const {data,mutate,error:readError}=useSWR<Preview>(['bot-preview',token,path],()=>api(path),{
    refreshInterval:site=>site?.busy?3500:0,errorRetryCount:4,errorRetryInterval:2500,
  })
  const url=data?.url
  async function send(stop=false){
    if(!data||saving||data.busy)return
    if(stop&&!confirm(tr('下线公开预览？网页文件仍会保留。','Take the preview offline? Your files will be kept.')))return
    lock(true);fail('');notice(false)
    try{
      const text=prompt.trim()
      const key=request?.text===text&&data.request_id!==request.id?request:{text,id:crypto.randomUUID()}
      rotate(key)
      const target=stop&&data.revision!=null?path+'?revision='+data.revision:path
      const result=await api<Preview>(target,stop?'DELETE':'POST',stop?undefined:{prompt:text,request_id:key.id,revision:data.revision})
      await mutate(result,false)
      if(!stop)write('')
      rotate(undefined)
    }catch(e){fail((e as Error).message);void mutate()}finally{lock(false)}
  }
  return <section className={s.lesson} aria-busy={saving||data?.busy}>
    <div className={s.row}>
      <Globe2 size={17}/><strong>{name}</strong>
      <button title={tr('刷新','Refresh')} disabled={saving} onClick={()=>void mutate()}><RefreshCw size={16}/></button>
    </div>
    {url&&<>
      <small>{data.published?tr('公网地址','Public URL'):tr('上次发布的地址','Previous publication')}</small>
      <a className={s.line} style={{overflowWrap:'anywhere'}} href={url} target="_blank" rel="noreferrer">{url}</a>
      <div className={s.row}>
        <button title={tr('复制链接','Copy link')} onClick={()=>void navigator.clipboard.writeText(url)
          .then(()=>notice(true)).catch(()=>fail(url))}><Copy size={15}/>{copied?tr('已复制','Copied'):tr('复制链接','Copy link')}</button>
        <button disabled={saving||data?.busy} onClick={()=>void send(true)}><Unlink size={15}/>{tr('下线','Take offline')}</button>
      </div>
    </>}
    {data?.prompt&&<small>{data.prompt.slice(0,180)}</small>}
    {data?.busy&&<small role="status">{tr('云电脑正在生成网页…','Building on your cloud computer…')}</small>}
    {!!data?.status&&!data.busy&&!data.published&&data.status!=='done'&&
      <small role="alert">{tr('本次未发布，请查看 Bot 对话。','Not published. Check your Bot chat.')}</small>}
    <textarea aria-label={tr('应用需求','App request')} maxLength={12000} disabled={saving}
      placeholder={data?.prompt?tr('想修改什么？','What should change?'):tr('想做个什么网页？','What should we build?')}
      value={prompt} onChange={e=>write(e.target.value)}/>
    <small>{tr('使用云电脑生成。持有链接的任何人都可访问。','Built in the cloud. Anyone with the link can view it.')}</small>
    <button disabled={!data||data.busy||saving||!prompt.trim()} onClick={()=>void send()}>
      {url?tr('更新公开预览','Update public preview'):tr('生成公开预览','Create public preview')}
    </button>
    {!!(error||readError)&&<small role="alert">{error||readError.message}</small>}
  </section>
}
