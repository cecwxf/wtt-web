import { useEffect, useState } from 'react'
import { ArrowUpRight, Check, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import type { Api, Tr } from './model'
import s from './bot.module.css'

type Layer = 'user' | 'bot' | 'project' | 'episode' | 'procedure'
type Note = { id: string; layer: Layer; content: string; version: number; source: string; updated: string; run_id?: string }
type Inventory = { enabled: boolean; learn: boolean; layers: Layer[]; items: Note[] }

export default function MemoryPanel({ bot, tr, api, visit, settings }: {
  bot: string; tr: Tr; api: Api; visit: (id: string) => void; settings: () => void
}) {
  const path = '/' + bot + '/memories'
  const [data, setData] = useState<Inventory>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Layer | ''>('')
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<{ layer: Layer; content: string; item?: Note }>()
  const labels = {
    user: tr('个人 · 所有 Bot', 'Personal · All Bots'),
    bot: tr('当前 Bot', 'This Bot'),
    project: tr('项目 · 同工作区', 'Project · Same workspace'),
    episode: tr('情景 · 当前 Bot', 'Episodes · This Bot'),
    procedure: tr('操作经验 · 当前 Bot', 'Procedures · This Bot'),
  }
  useEffect(() => {
    let live = true
    api<Inventory>(path).then(value => { if (live) setData(value) })
      .catch(e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [path, api])
  async function change(body?: object) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setData(await api<Inventory>(path, body ? 'POST' : 'GET', body))
      setDraft(undefined)
    } catch (e) {
      setError(e instanceof Error ? e.message : tr('更新失败', 'Update failed'))
    } finally { setBusy(false) }
  }
  const items = data?.items.filter(item => (!filter || item.layer === filter) &&
    item.content.toLowerCase().includes(query.trim().toLowerCase())) ?? []
  const edit = tr('编辑记忆', 'Edit memory')
  const add = tr('添加记忆', 'Add memory')
  const remove = tr('删除记忆', 'Delete memory')
  const reload = tr('刷新', 'Refresh')
  const origin = tr('查看来源', 'View source')
  return <div className={s.memories}>
    {error && <div role="alert" className={s.row}><small>{error}</small>
      <button className={s.icon} disabled={busy} onClick={() => change()} title={reload}><RefreshCw/></button></div>}
    {!data && !error && <small>{tr('加载中…', 'Loading…')}</small>}
    {data && <>
      <label className={s.row}>{tr('使用长期记忆', 'Use long-term memory')}
        <input type="checkbox" checked={data.enabled} disabled={busy || !!draft}
          onChange={e => change({op:'settings', enabled:e.target.checked, learn:data.learn})}/></label>
      <label className={s.row}>{tr('自动学习 · 仅当前 Bot', 'Auto-learn · This Bot only')}
        <input type="checkbox" checked={data.enabled && data.learn} disabled={!data.enabled || busy || !!draft}
          onChange={e => change({op:'settings', enabled:true, learn:e.target.checked})}/></label>
      <button className={s.row} onClick={settings}>{tr('固定记忆', 'Pinned notes')}<ArrowUpRight size={15}/></button>
      {draft ? <form className={s.form} onSubmit={e=>{
        e.preventDefault()
        const item = draft.item
        if (draft.content.trim()) void change(item ?
          {op:'edit', id:item.id, version:item.version, content:draft.content} :
          {op:'add', layer:draft.layer, content:draft.content})
      }}>
        <label>{tr('范围', 'Scope')}
          <select disabled={!!draft.item || busy} value={draft.layer} onChange={e=>setDraft({...draft,layer:e.target.value as Layer})}>
            {data.layers.map(k=><option value={k} key={k}>{labels[k]}</option>)}
          </select></label>
        <label>{draft.item ? edit : add}
          <textarea autoFocus rows={4} maxLength={480} required value={draft.content} disabled={busy}
            onChange={e=>setDraft({...draft,content:e.target.value})}/></label>
        <div className={s.row}><small>{draft.content.length}/480</small>
          <button type="button" className={s.icon} disabled={busy} title={tr('取消','Cancel')} onClick={()=>setDraft(undefined)}><X/></button>
          <button type="submit" className={s.primary} disabled={busy || !draft.content.trim()}><Check size={16}/>{tr('保存','Save')}</button>
        </div>
      </form> : <>
        <div className={s.row}>
          <select aria-label={tr('记忆范围','Memory scope')} value={filter} onChange={e=>setFilter(e.target.value as Layer| '')}>
            <option value="">{tr('全部记忆','All memories')}</option>
            {data.layers.map(k=><option value={k} key={k}>{labels[k]}</option>)}
          </select>
          <button className={s.icon} disabled={busy} title={reload} onClick={()=>change()}><RefreshCw/></button>
          <button className={s.icon} disabled={busy} title={add} onClick={()=>setDraft({layer:filter||'bot',content:''})}><Plus/></button>
        </div>
        <input type="search" placeholder={tr('搜索记忆','Search memories')} aria-label={tr('搜索记忆','Search memories')}
          value={query} onChange={e=>setQuery(e.target.value)}/>
        {!items.length && <small>{tr('暂无记忆','No memories')}</small>}
        {items.map(item=><div key={item.id} className={s.item} data-memory={item.layer}>
          <small>{labels[item.layer]} · {item.source==='manual'?tr('手动','Manual'):item.source==='flash'?tr('智能摘要','Flash summary'):tr('自动','Automatic')}</small>
          <div>{item.content}</div>
          <div className={s.row}>
            <small>{new Date(item.updated).toLocaleDateString()}</small>
            {item.run_id && <button className={s.icon} title={origin} onClick={()=>visit(item.run_id!)}><ArrowUpRight/></button>}
            <button className={s.icon} title={edit} disabled={busy} onClick={()=>setDraft({item,layer:item.layer,content:item.content})}><Pencil/></button>
            <button className={s.icon} title={remove} disabled={busy} onClick={()=>{
              if(confirm(remove+' · '+labels[item.layer]+'?')) void change({op:'delete',id:item.id,version:item.version})
            }}><Trash2/></button>
          </div>
        </div>)}
      </>}
    </>}
  </div>
}
