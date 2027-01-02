'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Copy, Link2Off, Share2 } from 'lucide-react'
import { type Api, type Profile, type Schedule, type Timeline, type Tr } from './model'
import Face from './face'
import { BindingForm } from './binding'
import s from './bot.module.css'

type Template = Pick<Profile,'name'|'role'|'avatar'|'model'> & { routines: Schedule[]; skills: string[] }

export function TemplatePanel({ api, tr, source, incoming, finish, refresh, device }: {
  api: Api; tr: Tr; source?: Timeline; incoming: string; device:string
  finish: (id:string) => Promise<void>; refresh: () => Promise<unknown>
}) {
  const [published, publish] = useState(source?.template_id)
  const [current, preview] = useState(!!published)
  const tid = incoming || (current && published)
  const template = useSWR<Template>(tid ? ['template',tid] : null, () => api('/templates/'+tid),
    { revalidateOnFocus:false, shouldRetryOnError:false })
  const skills = useSWR<{prompt:string}[]>(!tid && source ? ['template-skills',source.profile.id] : null, () => api('/skills'))
  if (tid && template.error) return <p role="alert">{tr('模板不存在或分享已撤销','Template unavailable or revoked')}</p>
  if (tid && !template.data || !tid && !source) return <p>{tr('加载中…','Loading…')}</p>
  const { name, role, avatar, model } = source?.profile || template.data!
  const original = tid ? template.data! : {
    name, role: role || '', avatar, model,
    routines: (source?.routines || []).filter(r=>['daily','once','weekdays'].includes(r.repeat))
      .map(({time, zone, prompt, repeat})=>({time,zone,prompt,repeat})),
    skills: (skills.data || []).map(r=>r.prompt),
  }
  return <Editor key={tid || 'new'} initial={original} tr={tr} incoming={!!incoming} published={published} device={device}
    api={api} bot={source?.profile.id} finish={finish} current={current} edit={()=>preview(false)}
    changed={async next=>{
      publish(next)
      preview(!!next)
      if(next) await template.mutate()
      await refresh()
    }}/>
}

function Editor({initial, tr, incoming, published, api, bot, finish, current, edit, changed, device}:{
  initial:Template; tr:Tr; incoming:boolean; published?:string; api:Api; bot?:string; device:string
  finish:(id:string)=>Promise<void>; current:boolean; edit:()=>void; changed:(next?:string)=>Promise<void>
}) {
  const [name, rename] = useState(initial.name)
  const [role, describe] = useState(initial.role)
  const [selected, select] = useState<string[]>([])
  const [status, notice] = useState('')
  const [busy, lock] = useState(false)
  const [copy, configure] = useState<Template>()
  const url = location.origin + (location.pathname==='/bot'?'/bot?':'/desktop?bot=1&') + 'bot_template=' + published
  const readonly = current && !incoming
  const selectedItem = (key:string) => readonly || selected.includes(key)
  const options = (items:string[], type:string) => items.map((text,index)=>{
    const key = type+index
    return <label className={s.check} key={key}>
      <input type="checkbox" checked={selectedItem(key)} disabled={readonly} onChange={e=>
        select(e.target.checked ? [...selected,key] : selected.filter(item=>item!==key))}/>
      <span>{text}</span>
    </label>
  })
  async function act(action:'create'|'publish'|'remove'|'copy') {
    if (busy) return
    const data = { name:name.trim(),role,avatar:initial.avatar,model:initial.model,
      routines:initial.routines.filter((_,i)=>selectedItem('r'+i)),
      skills:initial.skills.filter((_,i)=>selectedItem('s'+i)) }
    lock(true)
    notice('')
    try {
      if(action==='copy'){
        await navigator.clipboard.writeText(url)
        notice(tr('链接已复制','Link copied'))
      } else if(action==='create'){
        if(!incoming && name===initial.name) data.name = name.slice(0,53)+tr(' 副本',' copy')
        configure(data)
      } else if(action==='publish'){
        if(!confirm(tr('有链接的 WTT 用户可查看名称、Bot 指令及勾选内容。请确认没有密钥或私人信息。','Anyone signed into WTT with the link can see the name, Bot instructions and selected items. Check for secrets or personal data.'))) return
        const result = await api<{id:string}>('/'+bot+'/template','PUT',data)
        await changed(result.id)
      } else {
        await api('/'+bot+'/template','DELETE')
        await changed()
      }
    } catch(e){ notice(e instanceof Error ? e.message : tr('操作失败','Action failed')) }
    finally { lock(false) }
  }
  if(copy)return <BindingForm api={api} tr={tr} current={device} initial={copy}
    copy={{skills:copy.skills,routines:copy.routines}} close={()=>configure(undefined)} finish={finish}/>
  return <fieldset className={s.form} disabled={busy}>
    <div className={s.detailProfile}><Face index={initial.avatar} size={38}/><strong>DeepSeek · {initial.model}</strong></div>
    <label>{tr('名字','Name')}<input maxLength={60} value={name} readOnly={readonly} onChange={e=>rename(e.target.value)}/></label>
    <label>{tr('Bot 指令','Bot instructions')}<textarea rows={5} maxLength={2000} value={role} readOnly={readonly} onChange={e=>describe(e.target.value)}/></label>
    {!!initial.routines.length && <><small>{tr('例行任务 · 导入后暂停','Routines · imported paused')}</small>
      {options(initial.routines.map(r=>[r.time,r.zone,r.repeat,r.prompt].join(' · ')),'r')}</>}
    {!!initial.skills.length && <><small>{tr('账号常用指令 · 最多 10 条','Account skills · up to 10')}</small>{options(initial.skills,'s')}</>}
    <small>{tr('不含历史、记忆、文件、连接和设备权限。','Excludes history, memory, files, connections and device access.')}</small>
    <button className={s.primary} disabled={!name.trim()} onClick={()=>act('create')}>
      {incoming?tr('添加到我的 Bot','Add to my Bots'):tr('创建私有副本','Create private copy')}
    </button>
    {!incoming && !readonly && <button className={s.line} disabled={!name.trim()} onClick={()=>act('publish')}>
      <Share2 size={16}/>{published?tr('更新模板','Update template'):tr('发布模板','Publish template')}
    </button>}
    {readonly && <>
      <input readOnly value={url} aria-label={tr('模板链接','Template link')} onFocus={e=>e.target.select()}/>
      <button className={s.line} onClick={()=>act('copy')}><Copy size={15}/>{tr('复制链接','Copy link')}</button>
      <button className={s.line} onClick={edit}>{tr('从当前 Bot 更新','Update from current Bot')}</button>
      <button className={s.line} onClick={()=>act('remove')}><Link2Off size={15}/>{tr('撤销分享','Revoke link')}</button>
    </>}
    {status && <p role="status">{status}</p>}
  </fieldset>
}
