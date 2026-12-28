import {useState} from 'react'
import useSWR from 'swr'
import {ArrowLeft,FileText,Trash2,RefreshCw,Globe2,Plus} from 'lucide-react'
import {createStudioTopic,fetchStudioCloudAgent,fetchStudioMessages,fetchStudioTopics,sendStudioMessage} from '@/lib/studio/api'
import {projectFromTopic,enrichProjectWithMessages} from '@/lib/studio/parsers'
import {buildInitialStudioPrompt,buildFollowupStudioPrompt} from '@/lib/studio/prompts'
import type {StudioProject} from '@/lib/studio/types'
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

export function Studio({token,tr,initial}:{token:string;tr:Tr;initial:string}){
  const [prompt,write]=useState(initial)
  const [project,choose]=useState<StudioProject>()
  const [saving,lock]=useState(false)
  const [error,fail]=useState('')
  const [until,watch]=useState(0)
  const cloud=useSWR(['bot-studio',token],()=>fetchStudioCloudAgent(token))
  const agent=cloud.data?.agent_id
  const projects=useSWR(agent?['studio-index',token,agent]:null,async()=>
    (await fetchStudioTopics(agent!,token)).map(projectFromTopic).filter((p):p is StudioProject=>!!p))
  const current=useSWR(project&&agent?['studio-preview',token,agent,project.topicId]:null,async()=>{
    const msgs=await fetchStudioMessages(project!.topicId,agent!,token)
    return enrichProjectWithMessages(project!,msgs)
  },{refreshInterval:()=>until>Date.now()?8000:0,shouldRetryOnError:false})
  async function send(){
    if(!agent||!prompt.trim()||saving)return
    lock(true);fail('')
    try{
      let p=project
      if(!p){
        const title=prompt.trim().split('\n')[0].slice(0,52)
        const topic=await createStudioTopic(agent,title,token)
        p=projectFromTopic(topic)??undefined
        if(!p?.topicId)throw Error(tr('创建失败','Project unavailable'))
        choose(p);void projects.mutate()
      }
      const task=project?buildFollowupStudioPrompt(p.topicId,prompt):buildInitialStudioPrompt({projectName:p.title,topicId:p.topicId,userPrompt:prompt})
      await sendStudioMessage(p.topicId,agent,task,token,{studio_action:project?'followup':'create_project',project_name:p.title,display_content:prompt},p.taskId)
      write('');watch(Date.now()+180000);if(project)void current.mutate()
    }catch(e){fail((e as Error).message)}finally{lock(false)}
  }
  const result=current.data
  return <section className={s.lesson}>
    {project&&<div className={s.row}>
      <button disabled={saving} title={tr('新建应用','New app')} onClick={()=>{choose(undefined);write('');watch(0)}}><Plus size={16}/></button>
      <strong>{project.title}</strong>
      <button title={tr('刷新','Refresh')} onClick={()=>void current.mutate()}><RefreshCw size={16}/></button>
    </div>}
    {cloud.data&&!agent&&<p>{tr('需要云电脑','Cloud computer required')}</p>}
    <textarea aria-label={tr('应用需求','App request')} placeholder={project?tr('继续修改…','Request changes…'):tr('要创建什么网站？','What should we build?')} value={prompt} onChange={e=>write(e.target.value)} disabled={saving}/>
    <button disabled={!agent||saving||!prompt.trim()} onClick={()=>void send()}>{project?tr('发送修改','Send changes'):tr('使用云电脑创建','Create on cloud computer')}</button>
    {!!(error||cloud.error||current.error||projects.error)&&<p role="alert">{error||(cloud.error||current.error||projects.error)?.message}</p>}
    {result?.previewUrl?.startsWith('https://')&&<a href={result.previewUrl} target="_blank" rel="noreferrer">{tr('打开预览','Open preview')}</a>}
    {result?.publishedUrl?.startsWith('https://')&&<a href={result.publishedUrl} target="_blank" rel="noreferrer">{tr('已发布链接','Published link')}</a>}
    {result?.lastMessage&&<Markdown text={result.lastMessage}/>}
    {!project&&projects.data?.map(p=><button key={p.topicId} disabled={saving} className={s.line} onClick={()=>choose(p)}><Globe2 size={15}/>{p.title}</button>)}
  </section>
}
