import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUp, Users, Square, Reply as ReplyIcon, Forward, Paperclip, X } from 'lucide-react'
import useSWR,{useSWRConfig} from 'swr'
import {continuesTask,routeMessage} from './room-routing'
import {withoutChatPassword} from './private-login'
import {useChatScroll} from './chat-scroll'
import {useBotRequest} from './transport'
import Markdown from './markdown'
import Face from './face'
import {Groups,type Guest} from './groups'
import {audienceName} from './model'
import {DraftAttachment,Originals,useUploads,type Reference} from './attachments'
import type {Run} from './model'
import {getBotBridge} from '@/lib/desktop'
import {destination,DispatchBar,useDispatch} from './dispatch'
import {executionLabel} from './adapters'
import {Updates,useSteer,type Update} from './steering'
import {sendsMessage,type Preferences} from './preferences'
import { active, clock, stages, type Api, type Summary, type Tr } from './model'
import s from './bot.module.css'

export type Room = { id: string; name: string; members: string[]; updated: string; reviews?: number }
type Reply = {
  reply_run?:string;reply_turn?:string;root_turn?:string
  location?:{host?:string;automatic?:boolean;place?:string;fixed?:boolean};action?:{kind?:string;call?:string}
  workers?:string[];phase?:string
  tasks?:{member:number;task:string;status:string;after:number[]}[]
  bot: string; name: string; avatar: number; run: string; status: string; answer: string; place?:string;agent?:string;deliveries?:Run['attachments'];shared?:boolean;team?:string;goal_calls?:Run['action']['goal_calls'] }
type Turn = { id: string; prompt: string; created: string; attachments?:Run['attachments']; replies: (Reply & {updates?:Update[]})[] }
type History = Room & { turns: Turn[]; more: boolean }
const pending = (r: Reply) => active(r.status) || r.status === 'deferred'
const running = (data?: History) => data?.turns.at(-1)?.replies.some(pending)

export function RoomChat({ room, bots, tr, token, api, back, prefs, access, updated }: {
  updated?: string
  access:{ask:boolean;change:(ask:boolean)=>void}
  prefs: Preferences
  room: string; bots: Summary[]; token: string; api: Api; tr: Tr; back: () => void
}) {
  const url = '/rooms/' + room
  const {mutate:refresh}=useSWRConfig()
  const [editing,edit]=useState<Room>()
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{if(editing)dialog.current?.showModal()},[editing])
  const account=useBotRequest()
  const { data, error, mutate } = useSWR<History>(['bot-room', account, room], () => api(url), {
    refreshInterval: current => running(current) ? 1400 : 0, dedupingInterval: 800,
  })
  // Another device can start a turn after local polling has stopped.
  const idleVersion = running(data) ? undefined : data?.updated
  useEffect(()=>{
    if (updated && idleVersion && updated > idleVersion) void mutate()
  }, [updated, idleVersion, mutate])
  const [targets, select] = useState<string[]>([])
  const [draft, write] = useState('')
  const [sending, lock] = useState(false)
  const [failure, fail] = useState('')
  const [reviewing, review] = useState('')
  async function reviewOnComputer(r: Reply) {
    const bridge = getBotBridge()
    const call = r.action?.call
    if (!call || reviewing) return
    review(r.run)
    fail('')
    try {
      const current = await api<{id:string;status:string;action:{room?:string;device?:string;call?:string;kind?:string}}>(
        '/' + r.bot + '/runs/' + r.run)
      const action = current.action
      if (!bridge?.reviewBotTool || !action?.device || current.id !== r.run || action.room !== room ||
        current.status !== 'approval' || action.kind !== 'desktop_tool' || action.call !== call ||
        await bridge.botDevice?.() !== action.device)
        throw Error(tr('请在所选电脑上确认','Review on the selected computer'))
      const result = await bridge.reviewBotTool(r.bot, r.run, call, token)
      if (result.error) throw Error(result.error)
    } catch (e) { fail(e instanceof Error ? e.message : String(e)) }
    finally { review(''); void mutate(); void refresh(['bot-rooms',account]) }
  }
  const [older, prepend] = useState<Turn[]>([])
  const [more, setMore] = useState(true)
  const [loading, load] = useState(false)
  const {scroll:stream, latest, onScroll, jumpButton} = useChatScroll(room,tr)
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
  const [anchor,setAnchor]=useState<{turn:Turn;reply:Reply}>()
  function replyTo(turn:Turn,reply:Reply,handoff=false){
    setAnchor({turn,reply})
    select(handoff?[]:[reply.bot]);broadcast(false);plan(false)
    input.current?.focus()
  }
  const input=useRef<HTMLTextAreaElement>(null)
  const upload=useRef<HTMLInputElement>(null)
  const available=[...personal,...guestList.map(b=>({...b,shared:true}))]
  const last=data?.turns.at(-1)
  const directed=routeMessage(draft,available,data?.members||[],last?.replies.length===1?last.replies[0].bot:undefined)
  const all=everyone||directed.all
  const named=directed.named
  const picked=all?members.map(b=>b.id):targets.length?targets:named
  const [planning,plan]=useState<boolean>()
  const eligible=!running(data)&&!goal&&!picked.length&&!directed.invalid&&personal.length>=2&&personal.length===members.length
  const requestText=draft
  const autoPlan=/分工协作|协作完成|协同分析|分工.*汇总|team up|work together|collaborate/i.test(requestText)
    && !/电脑|执行|文件|浏览器|终端|打开|发送|写入|下载|安装|部署|shell|computer|browser|file|deploy|install|send|execute|run\b/i.test(requestText)
  const coordinate=eligible&&(planning??autoPlan)
  const crew=[...personal].sort((a,b)=>Number(!!b.primary)-Number(!!a.primary)).slice(0,4).map(b=>b.id)
  const recipients=coordinate?crew:goal?[members.find(b=>targets.includes(b.id))?.id||members[0]?.id].filter(Boolean):
    picked.length?picked:directed.auto
  const current=running(data)?data?.turns.at(-1):undefined
  const steer=useSteer(api)
  const unfinished=current?.replies.filter(pending)||[]
  const selected=unfinished.filter(r=>!picked.length||picked.includes(r.bot))
  const personalOnly=!goal&&recipients.every(id=>personal.some(b=>b.id===id))
  const fixed=personal.some(b=>b.binding&&recipients.includes(b.id))
  const dispatch=useDispatch('room',room,recipients,token,tr,personalOnly&&!current&&!coordinate&&!fixed)
  const invalid=!targets.length&&!everyone&&!goal&&directed.invalid
  const continuing=!current&&!anchor&&continuesTask(draft)
  const ambiguous=!picked.length&&last&&continuesTask(draft)&&!anchor&&
    (last.replies.length!==1||!members.some(m=>m.id===last.replies[0].bot))
  const automatic=continuing&&!ambiguous&&recipients.length===1&&!coordinate?
    [...older,...(data?.turns||[])].reverse().find(t=>t.replies.some(r=>r.bot===recipients[0])):undefined
  const parent=anchor||(automatic?{turn:automatic,reply:automatic.replies.find(r=>r.bot===recipients[0])!}:undefined)
  const reply_run=parent?.reply.run
  const [refs,setRefs]=useState<Reference[]>([])
  const uploads=useUploads('/'+room,api,tr,refs,setRefs,fail,!current&&!goal&&!sending)
  const files=refs.map(f=>({name:f.name,upload_id:f.upload_id!}))
  const message=!draft.trim()&&files.length?tr('请概括所附内容。','Summarize the attached content.'):draft
  const canSend = !ambiguous&&!uploads.reading&&!(files.length&&(current||goal))&&!invalid&&!(anchor&&(goal||current))&&message.length<=(dispatch.on?8000:12000)&&data && members.length && !sending && message.trim() &&
    (current?selected.length&&!goal:!guests.isLoading&&!guests.error&&!dispatch.missing)
    &&(!goal||topic&&members.length&&draft.trim().length>5)
  const turns = [...older, ...(data?.turns || [])]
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
    if(withoutChatPassword(draft)!==undefined){
      fail(tr('群聊不会转发密码。请在桌面私聊中使用本机 SSH 登录。','Passwords are not shared with a group. Use local SSH in a private desktop chat.'))
      return
    }
    if(current){
      lock(true);fail('')
      try{
        await steer(url+'/turns/'+current.id,draft,selected.map(r=>r.bot))
        latest();write('');await mutate()
      }catch(e){fail(String(e));void mutate()}finally{lock(false)}
      return
    }
    const key = JSON.stringify([message, recipients,dispatch.entries,topic,coordinate,files,reply_run])
    if (request.current.key !== key) request.current = { key, id: crypto.randomUUID() }
    lock(true)
    fail('')
    try {
      if(dispatch.autoOnly){
        // Auto does not grant this computer a native execution lease.
        const bridge=getBotBridge()
        const desktop=await bridge?.botDevice?.()
        if(!desktop||!bridge?.platform)throw Error(tr('本机尚未就绪','Computer not ready'))
        await api(url+'/send','POST',{desktop,platform:bridge.platform,request_id:request.current.id,
          prompt:message,targets:recipients,destinations:dispatch.entries,files,reply_run})
      }else if(dispatch.on&&personalOnly&&!coordinate)await dispatch.send(message,request.current.id,files,reply_run)
      else await api(url + '/send', 'POST', { coordinate, prompt: message, targets: recipients, request_id: request.current.id,goal_topic:goal?topic:'',files,reply_run })
      request.current.key = ''
      setAnchor(undefined)
      setRefs([])
      latest()
      write('')
      select([]);broadcast(false)
      plan(undefined)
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
          void mutate();void refresh(['bot-rooms',account]);void refresh(['bot-room-guests',api])
        }}/>
    </dialog>}
    <div className={s.stream} data-bot-stream ref={stream} onScroll={onScroll}>
      <div className={s.timeline}>
      {data?.more && more && <button className={s.history} disabled={loading} onClick={history}>{tr('更早消息','Earlier messages')}</button>}
      {!turns.length && <div className={s.welcome}>
        <div className={s.row}>{members.slice(0, 4).map(b => <Face key={b.id} index={b.avatar} />)}</div>
        <h1>{data?.name || (error ? '' : tr('加载中…','Loading…'))}</h1>
        <p>{members.map(b => b.name).join(' · ')}</p>
      </div>}
      {turns.map(t => <article key={t.id}>
        <time>{clock(t.created,tr)}</time>
        <div className={s.question}>{t.prompt}</div>
        {!!t.attachments?.length&&<Originals files={t.attachments} root={'/'+room} tr={tr} fail={e=>fail(String(e))}/>}
        {Array.from(new Map(t.replies.flatMap(r=>(r.updates||[]).map(u=>[u.id,u] as const))).values())
          .sort((a,b)=>(a.at||'').localeCompare(b.at||'')).map(u=><Updates key={u.id} items={[u]} tr={tr}
            to={t.replies.filter(r=>r.updates?.some(x=>x.id===u.id)).map(r=>r.name).join(', ')}/>)}
        {t.replies.map(r => <div key={r.run} className={s.reply} data-state={r.status}>
          <Face index={r.avatar} status={r.status} size={32} />
          <div className={s.body}>
            <b>{r.name}</b>{(r.place||r.location?.place)&&<small> · {r.location?.automatic&&r.place&&r.place!=='auto'&&tr('自动 · ','Auto · ')}
              {r.location?.host ? executionLabel({host:r.location.host,adapter:r.agent||'bot'},tr) : destination({...r,place:r.place||r.location?.place},tr)}</small>}
            {!current&&['done','failed','cancelled'].includes(r.status)&&members.some(m=>m.id===r.bot)&&<>
              <button type="button" className={s.icon} disabled={sending} title={tr('回复','Reply')} onClick={()=>replyTo(t,r)}><ReplyIcon size={14}/></button>
              <button type="button" className={s.icon} disabled={sending} title={tr('交接给其他 Bot','Hand off')} onClick={()=>replyTo(t,r,true)}><Forward size={14}/></button>
            </>}
            {r.team&&r.status==='approval'&&<div><p>{tr('确认将目标发布到团队：','Publish goal to team: ')}{r.team}</p>
              <button className={s.primary} disabled={sending} onClick={async()=>{
                lock(true)
                try{await api('/'+r.bot+'/runs/'+r.run+'/approve','POST');await mutate()}
                catch(e){fail(String(e))}finally{lock(false)}
              }}>{tr('确认启动 /goal','Start /goal')}</button></div>}
            {r.status !== 'done' && <small> · {r.status === 'removed' ? tr('已移除','Removed') :
              r.status==='approval'&&r.location?.fixed?tr('等待目标电脑执行','Waiting for computer'):labels[r.status] || r.status}</small>}
            {r.status==='approval' && r.action?.kind==='desktop_tool' && r.action.call &&
              (getBotBridge()?.reviewBotTool
                ? <div><button type="button" disabled={!!reviewing} onClick={()=>void reviewOnComputer(r)}>{tr('查看电脑操作','Review computer action')}</button></div>
                : <small> · {tr('请在所选电脑上确认','Review on the selected computer')}</small>)}
            {!!r.workers?.length&&<details className={s.crew} open={pending(r)}>
              <summary>{tr('协作分析','Collaborate')} · {({
                planning:tr('规划','Planning'),working:tr('分工','Working'),synthesis:tr('汇总','Combining'),
                verifying:tr('核对','Checking'),done:tr('完成','Done')
              } as Record<string,string>)[r.phase||'']||r.status} · {r.tasks?.filter(x=>x.status==='done').length||0}/{r.tasks?.length||r.workers.length}</summary>
              {r.tasks?.map((t,i)=><small key={i} className={s.origin}>{i+1}. {r.workers?.[t.member]} · {t.task} · {labels[t.status]||t.status}</small>)}
            </details>}
            {!!r.goal_calls?.length&&<details className={s.crew} open={pending(r)}>
              <summary>{r.team} · /goal · {r.goal_calls.filter(c=>c.status==='succeeded').length}/{r.goal_calls.length}</summary>
              {r.goal_calls.map((c,i)=><small className={s.origin} key={i}>
                {c.role==='planner'?tr('规划','Plan'):c.role==='verify'?tr('验证','Verify'):tr('执行','Work')}
                {c.step_id&&c.step_id!==c.role?' · '+c.step_id:''} · {labels[c.status]||c.status}
              </small>)}
            </details>}
            {r.answer && <Markdown text={r.answer}/>}
            {!!r.deliveries?.length&&<Originals files={r.deliveries} root={'/'+r.bot} tr={tr} fail={e=>fail(String(e))}/>}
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
    </div>
    <footer>
      {jumpButton}
      {(failure || error) && <div role="alert">{failure || error?.message}</div>}
      <div className={s.composer} data-bot-composer>
        <div className={s.audience}>
          {!goal&&!current&&<button disabled={sending} aria-pressed={!picked.length&&!coordinate} onClick={()=>{select([]);broadcast(false);plan(false)}}>{tr('智能','Auto')}</button>}
          {eligible&&<button disabled={sending} aria-pressed={coordinate} onClick={()=>plan(!coordinate)}>{tr('协作分析','Collaborate')}</button>}
          {!goal&&<button disabled={sending} aria-pressed={current?!picked.length:all} onClick={() => {select([]);broadcast(!current&&!everyone)}}>@{current?tr('执行中','Active'):tr('全部','All')}</button>}
          {members.map(b => <button key={b.id} aria-pressed={current?selected.some(r=>r.bot===b.id):recipients.includes(b.id)} disabled={sending||!!current&&!unfinished.some(r=>r.bot===b.id)}
            onClick={() => {broadcast(false);select(goal?[b.id]:targets.includes(b.id) ? targets.filter(id => id !== b.id) : [...targets,b.id])}}>
            <Face index={b.avatar} size={18} />{b.name}
          </button>)}
        </div>
        {goal&&<div className={s.row}>{members.length?<select aria-label={tr('目标团队','Target team')} value={topic} onChange={e=>setTopic(e.target.value)}>
          <option value="">{tr('选择已关联云电脑的团队','Select a team with a cloud computer')}</option>
          {teams.data?.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>:tr('请选择协调者','Choose a coordinator')}</div>}
        {coordinate&&<small className={s.members}>{tr('仅分析 · 不操作电脑','Analysis only · No device actions')} · {crew.length} Bots</small>}
        {!current&&!coordinate&&personalOnly&&<DispatchBar state={dispatch} bots={bots} tr={tr} disabled={sending} access={access}/>}
        {!current&&!goal&&!personalOnly&&<small className={s.members}>{tr('含共享 Bot · 仅对话','Includes shared Bots · Chat only')}</small>}
        <div className={s.input}>
          {ambiguous&&<small role="alert">{current?tr('要补充哪项任务？请选择执行中的 Bot。','Choose the running Bot to update.'):tr('要继续哪项任务？请选择 Bot 或回复原消息。','Choose a Bot or reply to the task to continue.')}</small>}
          {anchor&&(current||goal)&&<small role="alert">{tr('请先取消回复，或等待当前任务结束','Cancel the reply or wait for the current task to finish')}</small>}
          {parent&&<div className={s.row}>
            <ReplyIcon size={14}/>
            <small className="truncate">{parent.reply.name} · {turns.find(t=>t.id===parent.reply.root_turn)?.prompt||parent.turn.prompt}</small>
            {anchor&&<button type="button" className={s.icon} title={tr('取消回复','Cancel reply')} disabled={sending} onClick={()=>{setAnchor(undefined);select([])}}><X size={14}/></button>}
          </div>}
          {uploads.bar}
          {!!refs.length&&<div data-bot-attachments className={s.refList}>{refs.map(item=>
            <DraftAttachment key={item.upload_id} item={item} tr={tr} disabled={sending||uploads.reading}
              fail={e=>fail(String(e))} remove={()=>uploads.remove(item)}/>)}</div>}
          {!!refs.length&&(goal||current)&&<small role="alert">{tr('附件请在普通群消息中发送','Send attachments in a new group message')}</small>}
          {invalid&&<small role="alert">{tr('请点选群内成员确认接收者','Choose a member to confirm the recipient')}</small>}
          {message.length>(dispatch.on?8000:12000)&&<small role="alert">{tr('消息和引用过长','Message and quotes are too long')}</small>}
          <textarea ref={input} data-bot-input data-reply-run={reply_run} value={draft} spellCheck={prefs.spell} maxLength={12000} disabled={sending} rows={1} aria-label={tr('群消息','Group message')}
            placeholder={current?selected.some(r=>r.agent&&['dsh','opencode','agy'].includes(r.agent))?tr('补充要求，在原会话继续…','Redirect in this session…'):tr('补充当前任务…','Update current task…'):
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
            <button type="button" className={s.icon} title={tr('添加附件','Attach files')} aria-label={tr('添加附件','Attach files')}
              disabled={sending||uploads.reading} onClick={()=>upload.current?.click()}><Paperclip size={16}/></button>}
            {!current&&!goal&&
              <input ref={upload} hidden type="file" multiple onChange={e=>{
                const selected=Array.from(e.currentTarget.files||[])
                e.currentTarget.value=''
                void uploads.add(selected)
              }}/>}</div>
          <div className={s.composerControls}><button data-bot-send className={s.send} disabled={!canSend} aria-label={current?tr('补充当前任务','Update current task'):tr('发送','Send')} onClick={send}><ArrowUp size={18}/></button></div>
        </div>
      </div>
    </footer>
  </section>
}
