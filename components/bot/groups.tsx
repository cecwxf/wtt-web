import { useEffect, useRef, useState } from 'react'
import { Users, ChevronRight } from 'lucide-react'
import useSWR from 'swr'
import type { Api, Summary, Tr } from './model'
import type { Room } from './room'
import Face from './face'
import s from './bot.module.css'

type Props = {
  bots: Summary[]
  rooms: Room[]
  roomError?: string
  api: Api
  onRoom: (id: string) => void
  tr: Tr
  creating: boolean
  onNew: () => void
  onNewBot: () => void
}

export type Guest={id:string;name:string;avatar:number;team:string}
export function Groups({ tr, creating, onNew, onNewBot, bots, rooms, api, onRoom, roomError }: Props) {
  const shared=useSWR<Guest[]>(creating?['bot-room-guests',api]:null,()=>api('/shared'))
  const choices=[...bots,...(shared.data||[]).map(g=>({...g,role:tr('团队 Bot · ','Team Bot · ')+g.team}))]
  const [name, setName] = useState('')
  const [query, search] = useState('')
  const [ids, select] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [failure, fail] = useState('')
  const request = useRef({ key: '', id: '' })
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase())
  const visibleRooms = rooms.filter(g => matches(g.name))
  const botChoices = choices.filter(b => matches(b.name + ' ' + b.role))
  const canCreate = !busy && ids.length >= 2 && name.trim().length > 0

  async function create() {
    if (!canCreate) return
    setBusy(true)
    fail('')
    const key = JSON.stringify([name.trim(), ids])
    if (request.current.key !== key) request.current = { key, id: crypto.randomUUID() }
    try {
      const result = await api<{id: string}>('/rooms', 'POST', {
        name: name.trim(), members: ids, request_id: request.current.id,
      })
      if (mounted.current) onRoom(result.id)
    } catch (e) {
      fail(e instanceof Error ? e.message : tr('创建失败', 'Creation failed'))
      setBusy(false)
    }
  }

  if (!creating) return <div className={s.form}>
    <button type="button" className={s.primary} onClick={onNew}>
      <Users size={16} />{tr('新建群聊','New group chat')}
    </button>
    <input type="search" value={query} onChange={e => search(e.target.value)} placeholder={tr('搜索群聊','Search groups')} />
    {roomError ? <div role="alert">{roomError}</div> : !visibleRooms.length &&
      <small>{query.trim() ? tr('没有匹配项','No matches') : tr('暂无群聊','No groups yet')}</small>}
    <div className={s.groupItems}>
      {visibleRooms.map(g => <button type="button" key={g.id} onClick={() => onRoom(g.id)}>
        <Users size={18}/><span>{g.name}<small>{g.members.length} Bot</small></span><ChevronRight size={15}/>
      </button>)}
    </div>
  </div>

  if (choices.length < 2) return <div className={s.form}>
    <small>{tr('群聊至少需要两个 Bot','Group chats need at least two Bots')}</small>
    <button className={s.primary} onClick={onNewBot}>{tr('新建 Bot','New Bot')}</button>
  </div>

  return <form className={s.form} onSubmit={e => { e.preventDefault(); void create() }}>
    <label>{tr('群聊名称','Group name')}
      <input autoFocus required maxLength={80} disabled={busy} value={name}
        placeholder={tr('输入群聊名称','Name your group')} onChange={e => setName(e.target.value)} />
    </label>
    <input type="search" disabled={busy} value={query} onChange={e => search(e.target.value)}
      placeholder={tr('搜索 Bot','Search Bots')} />
    {failure && <div role="alert">{failure}</div>}
    <div className={s.row}>
      <small>{tr('至少选 2 个 Bot','Select 2+ Bots')} · {ids.length}/{choices.length}</small>
      <button className={s.primary} disabled={!canCreate}>
        {busy ? tr('创建中…','Creating…') : tr('创建群聊','Create group')}
      </button>
    </div>
    <div className={s.groupItems}>
      {!botChoices.length && <small>{tr('没有匹配项','No matches')}</small>}
      {botChoices.map(b => <label key={b.id}>
        <input type="checkbox" checked={ids.includes(b.id)} disabled={busy}
          onChange={e => select(e.target.checked ? [...ids,b.id] : ids.filter(id => id !== b.id))} />
        <Face index={b.avatar} size={26}/><span>{b.name}<small>{b.role.slice(0,80)}</small></span>
      </label>)}
    </div>
  </form>
}
