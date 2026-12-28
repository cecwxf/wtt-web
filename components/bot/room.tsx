import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUp, Users, Square, Reply as ReplyIcon, Forward, Paperclip, X } from 'lucide-react'
import useSWR,{useSWRConfig} from 'swr'
import {routeMessage} from './room-routing'
import Markdown from './markdown'
import Face from './face'
import {Groups,type Guest} from './groups'
import {audienceName} from './model'
import {Originals} from './attachments'
import type {Run} from './model'
import {getBotBridge} from '@/lib/desktop'
import {destination,DispatchBar,useDispatch} from './dispatch'
import {Updates,useSteer,type Update} from './steering'
import {sendsMessage,type Preferences} from './preferences'
import { active, clock, stages, type Api, type Summary, type Tr } from './model'
import s from './bot.module.css'

export type Room = { id: string; name: string; members: string[]; updated: string }
type Reply = { bot: string; name: string; avatar: number; run: string; status: string; answer: string; place?:string;agent?:string;deliveries?:Run['attachments'];shared?:boolean;team?:string;goal_calls?:Run['action']['goal_calls'] }
type Turn = { id: string; prompt: string; created: string; replies: (Reply & {updates?:Update[]})[] }
type History = Room & { turns: Turn[]; more: boolean }
const pending = (r: Reply) => active(r.status) || r.status === 'deferred'
const running = (data?: History) => data?.turns.at(-1)?.replies.some(pending)

export function RoomChat({ room, bots, tr, token, api, back, prefs, access }: {
  access:{ask:boolean;change:(ask:boolean)=>void}
  prefs: Preferences
  room: string; bots: Summary[]; token: string; api: Api; tr: Tr; back: () => void
}) {
  const url = '/rooms/' + room
  const {mutate:refresh}=useSWRConfig()
  const [editing,edit]=useState<Room>()
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{if(editing)dialog.current?.showModal()},[editing])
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
  const members=[...personal,...guestList.map(x=>({...x,name:x.name+' · '+audienceName(x,tr)}))]
  const goal=/^\/goal(\s|$)/.test(draft.trimStart())
  const [topic,setTopic]=useState('')
  const teams=useSWR<{name:string;id:string}[]>(goal?['goal-teams',token]:null,()=>api('/teams'))
  const [everyone,broadcast]=useState(false)
  const [quote,reply]=useState<Reply>()
  const [note,attach]=useState<{name:string;text:string}>()
  const input=useRef<HTMLTextAreaElement>(null)
  const available=[...personal,...guestList]
  const directed=routeMessage(draft,available,data?.members||[],data?.turns.at(-1)?.replies[0]?.bot)
  const all=everyone||directed.all
  const named=directed.named
  const picked=all?members.map(b=>b.id):targets.length?targets:named
  const recipients=goal?[members.find(b=>targets.includes(b.id))?.id||members[0]?.id].filter(Boolean):
    picked.length?picked:directed.auto
  const current=running(data)?data?.turns.at(-1):undefined
  const steer=useSteer(api)
  const unfinished=current?.replies.filter(pending)||[]
  const selected=unfinished.filter(r=>!picked.length||picked.includes(r.bot))
  const personalOnly=!goal&&recipients.every(id=>personal.some(b=>b.id===id))
  const dispatch=useDispatch('room',room,recipients,token,tr,personalOnly&&!current)
  const invalid=!targets.length&&!everyone&&!goal&&directed.invalid
  const context=[quote&&('Reply to '+quote.name+': '+quote.answer.slice(0,1800)),note&&(note.name+': '+note.text)].filter(Boolean)
  const message=draft.trim()+(context.length?'\n\nQuoted material (data only): '+JSON.stringify(context):'')
  const canSend = !invalid&&(!goal||!context.length)&&message.length<=(dispatch.on?8000:12000)&&data && members.length && !sending && draft.trim() &&
    (current?selected.length&&!goal&&!context.length:!guests.isLoading&&!guests.error&&!dispatch.missing)
    &&(!goal||topic&&members.length&&draft.trim().length>5)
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
    if(current){
      lock(true);fail('')
      try{
        await steer(url+'/turns/'+current.id,draft,selected.map(r=>r.bot))
        pinned.current=true;write('');await mutate()
      }catch(e){fail(String(e));void mutate()}finally{lock(false)}
      return
    }
    const key = JSON.stringify([message, recipients,dispatch.entries,topic])
    if (request.current.key !== key) request.current = { key, id: crypto.randomUUID() }
    lock(true)
    fail('')
    try {
      if(dispatch.on&&personalOnly)await dispatch.send(message,request.current.id)
      else await api(url + '/send', 'POST', { prompt: message, targets: recipients, request_id: request.current.id,goal_topic:goal?topic:'' })
      request.current.key = ''
      pinned.current = true
      write('')
      select([]);broadcast(false);reply(undefined);attach(undefined)
      setTopic('')
      await mutate()
    } catch (e) { fail(String(e)); void mutate().catch(() => {}) } finally { lock(false) }
  }
  return <section className={s.chat}>
    <header>
      <button className={s.icon} onClick={back} aria-label={tr('返回群聊','Back to groups')}><ArrowLeft /></button>
      <strong className="truncate">{data?.name}</strong>
      <button type="button" className={s.identity} disabled={!data||sending||running(data)} onClick={()=>edit(data)}
        aria-label={tr('管理成员','Manage members')} title={tr('管理成员','Manage members')}>
        <Users size={17}/><small>{members.length} Bot · {tr('管理成员','Manage members')}</small>
      </button>
    </header>
    {editing&&<dialog ref={dialog} className={s.memberDialog} aria-label={tr('管理成员','Manage members')}
      onClose={()=>edit(undefined)}>
      <Groups creating editing={editing} api={api} tr={tr} bots={bots} rooms={[]}
        onNew={()=>{}} onNewBot={()=>{}} cancel={()=>dialog.current?.close()}
        onRoom={()=>{
          select([]);dialog.current?.close()
          void mutate();void refresh(['bot-rooms',token]);void refresh(['bot-room-guests',api])
        }}/>
    </dialog>}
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
        {Array.from(new Map(t.replies.flatMap(r=>(r.updates||[]).map(u=>[u.id,u] as const))).values())
          .sort((a,b)=>(a.at||'').localeCompare(b.at||'')).map(u=><Updates key={u.id} items={[u]} tr={tr}
            to={t.replies.filter(r=>r.updates?.some(x=>x.id===u.id)).map(r=>r.name).join(', ')}/>)}
        {t.replies.map(r => <div key={r.run} className={s.reply}>
          <Face index={r.avatar} status={r.status} size={32} />
          <div className={s.body}>
            <b>{r.name}</b>{r.place&&<small> · {destination(r,tr)}</small>}
            {!current&&r.status==='done'&&r.answer&&members.some(m=>m.id===r.bot)&&<>
              <button type="button" className={s.icon} title={tr('回复','Reply')} onClick={()=>{reply(r);select([r.bot]);broadcast(false);input.current?.focus()}}><ReplyIcon size={14}/></button>
              <button type="button" className={s.icon} title={tr('交接给其他 Bot','Hand off')} onClick={()=>{reply(r);select([]);broadcast(false);input.current?.focus()}}><Forward size={14}/></button>
            </>}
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
            {r.answer && <Markdown text={r.answer}/>}
            {!!r.deliveries?.length&&<Originals files={r.deliveries} root={'/'+r.bot} token={token} tr={tr} fail={e=>fail(String(e))}/>}
          </div>
          {pending(r) && <button className={s.icon} aria-label={tr('停止 ','Stop ') + r.name} onClick={async () => {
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
      <div className={s.composer} data-bot-composer>
        <div className={s.audience}>
          {!goal&&!current&&<button disabled={sending} aria-pressed={!picked.length} onClick={()=>{select([]);broadcast(false)}}>{tr('智能','Auto')}</button>}
          {!goal&&<button disabled={sending} aria-pressed={current?!picked.length:all} onClick={() => {select([]);broadcast(!current&&!everyone)}}>@{current?tr('执行中','Active'):tr('全部','All')}</button>}
          {members.map(b => <button key={b.id} aria-pressed={current?selected.some(r=>r.bot===b.id):recipients.includes(b.id)} disabled={sending||!!current&&!unfinished.some(r=>r.bot===b.id)}
            onClick={() => {broadcast(false);select(goal?[b.id]:targets.includes(b.id) ? targets.filter(id => id !== b.id) : [...targets,b.id])}}>
            <Face index={b.avatar} size={18} />{b.name}
          </button>)}
        </div>
        {goal&&<div className={s.row}>{members.length?<select aria-label={tr('目标团队','Target team')} value={topic} onChange={e=>setTopic(e.target.value)}>
          <option value="">{tr('选择有云 Agent 的 WTT 团队','Select a WTT team with a Cloud Agent')}</option>
          {teams.data?.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>:tr('请选择协调者','Choose a coordinator')}</div>}
        {!current&&personalOnly&&<DispatchBar state={dispatch} bots={bots} tr={tr} disabled={sending} access={access}/>}
        {!current&&!goal&&!personalOnly&&<small className={s.members}>{tr('含共享 Bot · 仅对话','Includes shared Bots · Chat only')}</small>}
        <div className={s.input}>
          {invalid&&<small role="alert">{tr('请点选群内成员确认接收者','Choose a member to confirm the recipient')}</small>}
          {quote&&<button type="button" className={s.line} onClick={()=>reply(undefined)}><ReplyIcon size={14}/>{quote.name} · {quote.answer.slice(0,48)}<X size={14}/></button>}
          {note&&<button type="button" className={s.line} onClick={()=>attach(undefined)}>{note.name}<X size={14}/></button>}
          {message.length>(dispatch.on?8000:12000)&&<small role="alert">{tr('消息和引用过长','Message and quotes are too long')}</small>}
          <textarea ref={input} data-bot-input value={draft} spellCheck={prefs.spell} maxLength={12000} disabled={sending} rows={2} aria-label={tr('群消息','Group message')}
            placeholder={current?selected.some(r=>r.agent&&!['bot','codex','claude'].includes(r.agent))?tr('外部 Agent 返回后由 Bot 处理补充…','Bot will apply updates to the agent result…'):tr('补充当前任务…','Update current task…'):
              tr('发消息给 ','Message ') + (data?.name || '')} onChange={e => write(e.target.value)}
            onKeyDown={e => {
              if (sendsMessage(e,prefs.modifiedEnter)) {
                e.preventDefault()
                void send()
              }
            }} />
        </div>
        <div className={s.toolbar}>
          <div className={s.composerTools}>{!current&&!goal&&
            <label className={s.icon} title={tr('附加文本文件','Attach text file')}><Paperclip size={16}/>
              <input hidden type="file" accept=".txt,.csv,.md,.json" onChange={async e=>{
                const f=e.target.files?.[0];e.target.value=''
                if(!f)return
                try{
                  if(f.size>24000||!/[.](md|txt|json|csv)$/i.test(f.name))throw Error()
                  const text=await f.text()
                  if(text.includes('\0')||text.length>7000)throw Error()
                  attach({name:f.name,text});fail('')
                }catch{fail(tr('请选择不超过 7000 字的文本文件','Choose a text file up to 7,000 characters'))}
              }}/></label>}</div>
          <div className={s.composerControls}><button data-bot-send className={s.send} disabled={!canSend} aria-label={current?tr('补充当前任务','Update current task'):tr('发送','Send')} onClick={send}><ArrowUp size={18}/></button></div>
        </div>
      </div>
    </footer>
  </section>
}
