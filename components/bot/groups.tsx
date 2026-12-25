import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import useSWR, { mutate } from 'swr'
import { Users, ChevronRight } from 'lucide-react'
import { CLIENT_WTT_API_BASE } from '@/lib/api/base-url'
import { newClientOperationId, runAgentOperation } from '@/lib/api/agent-operation'
import { shouldHideFeedTopic } from '@/lib/feed-topic-filter'
import type { Api, Directory, Summary, Tr } from './model'
import type { Room } from './room'
import Face from './face'
import s from './bot.module.css'

type Group = {
  id: string
  name: string
  member_agent_ids: string[]
  unread_count: number
  last_activity_at: string
}

type Props = {
  token: string
  bots: Summary[]
  rooms: Room[]
  roomError?: string
  api: Api
  onRoom: (id: string) => void
  bot: string
  tr: Tr
  directory?: Directory
  error?: string
  creating: boolean
  onNew: () => void
}

export function Groups({ token, bot, tr, directory, error, creating, onNew, bots, rooms: botRooms, api, onRoom, roomError }: Props) {
  const [botMode, mode] = useState(bots.length >= 2)
  const router = useRouter()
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
  const groups = useSWR<Group[]>(creating ? null : ['my-group-topics', token], async () => {
    const res = await fetch(CLIENT_WTT_API_BASE + '/topics/my-groups', {
      headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
    })
    if (!res.ok) throw Error(tr('无法加载群聊', 'Could not load groups'))
    return res.json()
  })
  const agents = directory?.agents || []
  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase())
  const rooms = (groups.data || []).filter(g => !shouldHideFeedTopic(g) && matches(g.name))
    .sort((a, b) => (b.last_activity_at || '').localeCompare(a.last_activity_at || ''))
  const choices = agents.filter(a => matches([a.name, a.adapter, a.host, a.id].join(' ')))
  const visibleRooms = botRooms.filter(g => matches(g.name))
  const botChoices = bots.filter(b => matches(b.name + ' ' + b.role))

  function enter(topic: string, agent: string) {
    const mobile = location.pathname.startsWith('/mobile')
    const params = new URLSearchParams(mobile
      ? { topic_id: topic, agent_id: agent }
      : { bot: '1', room: 'group', topic, agentId: agent, bot_id: bot })
    router.push((mobile ? '/mobile/feed' : '/desktop') + '?' + params)
  }

  async function create() {
    if (busy || ids.length < (botMode ? 2 : 1) || !name.trim()) return
    setBusy(true)
    fail('')
    const key = JSON.stringify([botMode, name.trim(), ids])
    if (request.current.key !== key) request.current = { key, id: newClientOperationId() }
    try {
      if (botMode) {
        const result = await api<{id: string}>('/rooms', 'POST', {
          name: name.trim(), members: ids, request_id: request.current.id,
        })
        if (mounted.current) onRoom(result.id)
        return
      }
      const job = await runAgentOperation(token, 'group_create', {
        name: name.trim(), agent_ids: ids, creator_agent_id: ids[0], client_operation_id: request.current.id,
      })
      const topic = job.result?.topic_id
      if (typeof topic !== 'string' || !topic) throw Error(tr('未返回群聊 ID', 'Missing group ID'))
      await mutate(['my-group-topics', token], undefined, { revalidate: false })
      if (mounted.current) enter(topic, ids[0])
    } catch (e) {
      fail(e instanceof Error ? e.message : tr('创建失败', 'Creation failed'))
      setBusy(false)
    }
  }

  return <form className={s.form} onSubmit={e => { e.preventDefault(); if (creating) void create() }}>
    {creating && <div className={s.groupType}>
      {[true, false].map(value => <button type="button" key={String(value)} aria-pressed={botMode === value}
        disabled={busy} onClick={() => { mode(value); search(''); select([]); fail('') }}>
        {value ? tr('Bot 群聊','Bot group') : tr('Agent 群聊','Agent group')}
      </button>)}
    </div>}
    {creating ? <label>{tr('群聊名称','Group name')}
      <input autoFocus required maxLength={botMode ? 80 : 255} disabled={busy} value={name}
        placeholder={tr('输入群聊名称','Name your group')} onChange={e => setName(e.target.value)} />
    </label> : <button type="button" className={s.primary} onClick={onNew}>
      <Users size={16} />{tr('新建群聊','New group chat')}
    </button>}
    <input type="search" disabled={busy} value={query} onChange={e => search(e.target.value)}
      placeholder={!creating ? tr('搜索群聊','Search groups') : botMode ? tr('搜索 Bot','Search Bots') : tr('搜索 Agent、主机或模型适配器','Search agents, hosts or adapters')} />
    {failure && <div role="alert">{failure}</div>}
    {(!creating || !botMode) && (error || groups.error) && <div role="alert">{error || groups.error?.message}</div>}
    {!creating && roomError && <div role="alert">{roomError}</div>}
    {creating && <div className={s.row}>
      <small>{botMode ? tr('至少选 2 个 Bot','Select 2+ Bots') : tr('已选 Agent','Selected agents')} · {ids.length}/{botMode ? bots.length : 30}</small>
      <button className={s.primary} disabled={busy || ids.length < (botMode ? 2 : 1) || !name.trim() || (botMode && name.length > 80)}>
        {busy ? tr('创建中…','Creating…') : tr('创建群聊','Create group')}
      </button>
    </div>}
    {!creating && !!visibleRooms.length && <div className={s.groupItems}>
      {visibleRooms.map(g => <button type="button" key={g.id} onClick={() => onRoom(g.id)}>
        <Users size={18}/><span>{g.name}<small>{g.members.length} Bot</small></span><ChevronRight size={15}/>
      </button>)}
    </div>}
    {creating && botMode ? <div className={s.groupItems}>
      {bots.length < 2 && <small>{tr('请先新建第二个 Bot','Create a second Bot first')}</small>}
      {!botChoices.length && <small>{tr('没有匹配项','No matches')}</small>}
      {botChoices.map(b => <label key={b.id}>
        <input type="checkbox" checked={ids.includes(b.id)} disabled={busy}
          onChange={e => select(e.target.checked ? [...ids,b.id] : ids.filter(id => id !== b.id))} />
        <Face index={b.avatar} size={26}/><span>{b.name}<small>{b.role.slice(0,80)}</small></span>
      </label>)}
    </div> : !directory || (!creating && !groups.data) ? !error && !groups.error && <small>{tr('加载中…','Loading…')}</small>
      : creating ? <div className={s.groupItems}>
        {!choices.length && <small>{agents.length ? tr('没有匹配项','No matches') : tr('暂无可用 Agent','No agents available')}</small>}
        {choices.map(a => <label key={a.id}>
          <input type="checkbox" checked={ids.includes(a.id)} disabled={busy || (ids.length >= 30 && !ids.includes(a.id))}
            onChange={e => select(e.target.checked ? [...ids, a.id] : ids.filter(id => id !== a.id))} />
          <span>{a.name}<small>{[a.host, a.adapter, a.id].filter(Boolean).join(' · ')}</small></span>
        </label>)}
      </div> : <div className={s.groupItems}>
        {!rooms.length && !visibleRooms.length && <small>{tr('暂无群聊','No groups found')}</small>}
        {rooms.map(room => {
          const agent = agents.find(a => room.member_agent_ids?.includes(a.id))
          return <button key={room.id} type="button" disabled={!agent} onClick={() => agent && enter(room.id, agent.id)}>
            <Users size={18} />
            <span>{room.name}<small>{agent ? room.member_agent_ids.length + ' Agent' : tr('无可用成员','No available member')}</small></span>
            {!!room.unread_count && <b>{room.unread_count}</b>}<ChevronRight size={15} />
          </button>
        })}
      </div>}
  </form>
}
