import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUp, Users, Square } from 'lucide-react'
import useSWR from 'swr'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import Face from './face'
import type {Guest} from './groups'
import {Originals} from './attachments'
import type {Run} from './model'
import {getBotBridge} from '@/lib/desktop'
import {destination,DispatchBar,useDispatch} from './dispatch'
import {sendsMessage,type Preferences} from './preferences'
import { active, clock, stages, type Api, type Summary, type Tr } from './model'
import s from './bot.module.css'

export type Room = { id: string; name: string; members: string[]; updated: string }
type Reply = { bot: string; name: string; avatar: number; run: string; status: string; answer: string; place?:string;agent?:string;deliveries?:Run['attachments'];shared?:boolean;team?:string;goal_calls?:Run['action']['goal_calls'] }
type Turn = { id: string; prompt: string; created: string; replies: Reply[] }
type History = Room & { turns: Turn[]; more: boolean }
const pending = (r: Reply) => active(r.status) || r.status === 'deferred'
const running = (data?: History) => data?.turns.at(-1)?.replies.some(pending)

export function RoomChat({ room, bots, tr, token, api, back, prefs, access }: {
  access:{ask:boolean;change:(ask:boolean)=>void}
  prefs: Preferences
  room: string; bots: Summary[]; token: string; api: Api; tr: Tr; back: () => void
}) {
  const url = '/rooms/' + room
  const { data, error, mutate } = useSWR<History>(['bot-room', token, room], () => api(url), {
    refreshInterval: current => running(current) ? 1400 : 0, dedupingInterval: 800,
  })
  const [targets, select] = useState<string[]>([])
  const [draft, write] = useState('')
  const [sending, lock] = useState(false)
  const [failure, fail] = useState('')
  const [older, prepend] = useState<Turn[]>([])
  const [more, setMore] = useState(true)
  const [loading, load] = useState(false)
  const stream = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const request = useRef({ key: '', id: '' })
  const labels = stages(tr)
  const guests=useSWR<Guest[]>(data?.members.some(id=>!bots.some(b=>b.id===id))?['bot-room-guests',api]:null,()=>api('/shared'))
  const guestList=(guests.data||[]).filter(x=>data?.members.includes(x.id))
  const personal=bots.filter(b=>data?.members.includes(b.id))
  const members=[...personal,...guestList.map(x=>({...x,name:x.name+' · '+x.team}))]
  const goal=/^\/goal(\s|$)/.test(draft.trimStart())
  const [topic,setTopic]=useState('')
  const teams=useSWR<{name:string;id:string}[]>(goal?['goal-teams',token]:null,()=>api('/teams'))
  const recipients=goal?[personal.find(b=>targets.includes(b.id))?.id||personal[0]?.id].filter(Boolean):
    targets.length?targets:members.map(b=>b.id)
  const personalOnly=!goal&&!guestList.some(g=>recipients.includes(g.id))
  const dispatch=useDispatch('room',room,recipients,token,tr)
  const canSend = data && members.length && !sending && !running(data) && draft.trim() && (!personalOnly||!dispatch.missing)
    &&(!goal||topic&&personal.length&&draft.trim().length>5)
  const turns = [...older, ...(data?.turns || [])]
  useEffect(() => {
    const el = stream.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [data])
  async function history() {
    const el = stream.current
    if (!el || loading || !turns.length) return
    load(true)
    try {
      const page = await api<History>(url + '?before=' + encodeURIComponent(turns[0].created))
      const height = el.scrollHeight
      prepend([...page.turns, ...older])
      setMore(page.more)
      requestAnimationFrame(() => { el.scrollTop += el.scrollHeight - height })
    } catch (e) { fail(String(e)) } finally { load(false) }
  }
  async function send() {
    if (!canSend) return
    const key = JSON.stringify([draft, recipients,dispatch.entries,topic])
    if (request.current.key !== key) request.current = { key, id: crypto.randomUUID() }
    lock(true)
    fail('')
    try {
      if(dispatch.on&&personalOnly)await dispatch.send(draft,request.current.id)
      else await api(url + '/send', 'POST', { prompt: draft.trim(), targets: recipients, request_id: request.current.id,goal_topic:goal?topic:'' })
      request.current.key = ''
      pinned.current = true
      write('')
      select([])
      setTopic('')
      await mutate()
    } catch (e) { fail(String(e)); void mutate().catch(() => {}) } finally { lock(false) }
  }
  return <section className={s.chat}>
    <header>
      <button className={s.icon} onClick={back} aria-label={tr('返回群聊','Back to groups')}><ArrowLeft /></button>
      <Users size={17} /><strong className="truncate">{data?.name}</strong><small>{members.length} Bot</small>
    </header>
    <div className={s.stream} ref={stream} onScroll={e => {
      const el = e.currentTarget
      pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64
    }}>
      {data?.more && more && <button className={s.history} disabled={loading} onClick={history}>{tr('更早消息','Earlier messages')}</button>}
      {!turns.length && <div className={s.welcome}>
        <div className={s.row}>{members.slice(0, 4).map(b => <Face key={b.id} index={b.avatar} />)}</div>
        <h1>{data?.name || (error ? '' : tr('加载中…','Loading…'))}</h1>
        <p>{members.map(b => b.name).join(' · ')}</p>
      </div>}
      {turns.map(t => <article key={t.id}>
        <time>{clock(t.created)}</time>
        <div className={s.question}>{t.prompt}</div>
        {t.replies.map(r => <div key={r.run} className={s.reply}>
          <Face index={r.avatar} status={r.status} size={32} />
          <div className={s.body}>
            <b>{r.name}</b>{r.place&&<small> · {destination(r,tr)}</small>}
            {r.team&&r.status==='approval'&&<div><p>{tr('确认将目标发布到团队：','Publish goal to team: ')}{r.team}</p>
              <button className={s.primary} disabled={sending} onClick={async()=>{
                lock(true)
                try{await api('/'+r.bot+'/runs/'+r.run+'/approve','POST');await mutate()}
                catch(e){fail(String(e))}finally{lock(false)}
              }}>{tr('确认启动 /goal','Start /goal')}</button></div>}
            {r.status !== 'done' && <small> · {r.status === 'removed' ? tr('已移除','Removed') : labels[r.status] || r.status}</small>}
            {!!r.goal_calls?.length&&<details className={s.crew} open={pending(r)}>
              <summary>{r.team} · /goal · {r.goal_calls.filter(c=>c.status==='succeeded').length}/{r.goal_calls.length}</summary>
              {r.goal_calls.map((c,i)=><small className={s.origin} key={i}>
                {c.role==='planner'?tr('规划','Plan'):c.role==='verify'?tr('验证','Verify'):tr('执行','Work')}
                {c.step_id&&c.step_id!==c.role?' · '+c.step_id:''} · {labels[c.status]||c.status}
              </small>)}
            </details>}
            {r.answer && <div className={s.markdown}><ReactMarkdown remarkPlugins={[remarkGfm]} components={{img: () => null}}>{r.answer}</ReactMarkdown></div>}
            {!!r.deliveries?.length&&<Originals files={r.deliveries} root={'/'+r.bot} token={token} tr={tr} fail={e=>fail(String(e))}/>}
          </div>
          {pending(r) && !r.shared && <button className={s.icon} aria-label={tr('停止 ','Stop ') + r.name} onClick={async () => {
            try {
              await getBotBridge()?.stopBotTool?.(r.run).catch(()=>{})
              await api('/' + r.bot + '/runs/' + r.run + '/cancel', 'POST'); await mutate()
            }
            catch (e) { fail(String(e)) }
          }}><Square size={14}/></button>}
        </div>)}
      </article>)}
    </div>
    <footer>
      {(failure || error) && <div role="alert">{failure || error?.message}</div>}
      <div className={s.composer}>
        <div className={s.audience}>
          {!goal&&<button disabled={sending} aria-pressed={!targets.length} onClick={() => select([])}>@{tr('全部','All')}</button>}
          {(goal?personal:members).map(b => <button key={b.id} aria-pressed={goal?recipients.includes(b.id):targets.includes(b.id)} disabled={sending}
            onClick={() => select(goal?[b.id]:targets.includes(b.id) ? targets.filter(id => id !== b.id) : [...targets, b.id])}>
            <Face index={b.avatar} size={18} />{b.name}
          </button>)}
        </div>
        {goal&&<div className={s.row}>{personal.length?<select aria-label={tr('目标团队','Target team')} value={topic} onChange={e=>setTopic(e.target.value)}>
          <option value="">{tr('选择有云 Agent 的 WTT 团队','Select a WTT team with a Cloud Agent')}</option>
          {teams.data?.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>:tr('需要个人 Bot 作为协调者','A personal Bot is required')}</div>}
        {personalOnly&&<DispatchBar state={dispatch} bots={bots} tr={tr} disabled={sending} access={access}/>}
        <div className={s.input}>
          <textarea data-bot-input value={draft} spellCheck={prefs.spell} maxLength={12000} disabled={sending} rows={2} aria-label={tr('群消息','Group message')}
            placeholder={tr('发消息给 ','Message ') + (data?.name || '')} onChange={e => write(e.target.value)}
            onKeyDown={e => {
              if (sendsMessage(e,prefs.modifiedEnter)) {
                e.preventDefault()
                void send()
              }
            }} />
          <button data-bot-send className={s.send} disabled={!canSend} aria-label={tr('发送','Send')} onClick={send}><ArrowUp size={18}/></button>
        </div>
      </div>
    </footer>
  </section>
}
