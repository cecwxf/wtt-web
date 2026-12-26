import {useEffect,useLayoutEffect,useRef,useState,type ReactNode,type MouseEvent} from 'react'
import {Check, ChevronDown, Copy, Ellipsis, Eye, EyeOff, FolderInput, FolderPlus, Hash, Mail, MailOpen, Pencil, Pin, PinOff, Reply, SmilePlus, SquareArrowOutUpRight, Trash2} from 'lucide-react'
import {active,clock,stages,type Summary,type Run,type Tr,type Api} from './model'
import Face from './face'
import s from './bot.module.css'

type Point = {x:number;y:number}
export function anchor(e:MouseEvent):Point {
  e.preventDefault()
  const rect=e.currentTarget.getBoundingClientRect()
  return e.clientX||e.clientY ? {x:e.clientX,y:e.clientY} : {x:rect.left,y:rect.bottom}
}

export function Popup({point,close,children,label}:{point:Point;close:()=>void;children:ReactNode;label:string}){
  const ref=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const el=ref.current!
    el.showModal()
    const fit=()=>{
      el.style.left=Math.max(8,Math.min(point.x,innerWidth-el.offsetWidth-8))+'px'
      el.style.top=Math.max(8,Math.min(point.y,innerHeight-el.offsetHeight-8))+'px'
    }
    fit()
    const obs=new ResizeObserver(fit)
    obs.observe(el)
    window.addEventListener('resize',fit)
    return ()=>{obs.disconnect();window.removeEventListener('resize',fit);el.close()}
  },[point])
  return <dialog aria-label={label} ref={ref} className={s.popup} onCancel={close}
    onClick={e=>{if(e.target===ref.current)close()}}
    onKeyDown={e=>{
      e.stopPropagation()
      if(!['ArrowDown','ArrowUp'].includes(e.key)||e.target instanceof HTMLInputElement)return
      const items=Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
      e.preventDefault()
      items[(items.indexOf(document.activeElement as HTMLButtonElement)+(e.key==='ArrowUp'?-1:1)+items.length)%items.length]?.focus()
    }}><div>{children}</div></dialog>
}

export type Change=Partial<Pick<Summary,'name'|'section'|'marked'|'hidden'|'pinned'>>|'delete'
type ListProps={bots:Summary[]; tr:Tr; current:string; busy:boolean; pick:(id:string)=>void
  change:(bot:Summary,patch:Change)=>void; fail:(e:unknown)=>void; filter:string}

export function Conversations({bots,tr,current,busy,pick,change,fail,filter}:ListProps){
  const [menu,setMenu]=useState<{id:string;point:Point}>()
  const [mode,setMode]=useState<'list'|'section'|'name'|'delete'>('list')
  const [folded,fold]=useState<string[]>(['hidden'])
  const bot=bots.find(b=>b.id===menu?.id)
  const labels=stages(tr)
  const sections=Array.from(new Set(bots.flatMap(b=>b.section?[b.section]:[])))
  const term=filter.trim().toLowerCase()
  function show(e:MouseEvent,b:Summary){
    if(busy)return
    setMode('list')
    setMenu({id:b.id,point:anchor(e)})
  }
  function apply(patch:Change){
    if(bot)change(bot,patch)
    setMenu(undefined)
  }
  function row(b:Summary){
    return <div key={b.id} className={s.botRow} onContextMenu={e=>show(e,b)}>
      <button aria-current={b.id===current} disabled={busy} onClick={()=>pick(b.id)}>
        <Face index={b.avatar} status={b.status} size={36} title={labels[b.status||'']}/>
        <span><b>{b.hidden && <EyeOff size={12}/>} {b.name}</b>
        <small>{active(b.status)||b.status==='failed'?labels[b.status!]:/^Browser · \d+$/.test(b.preview||'')?
          tr('已完成表单分析','Form reviewed'):(b.preview||b.role||'DeepSeek').replace(/[*#`>_]/g,'')}</small></span>
        <time>{clock(b.updated)}{(b.marked || (b.unread && b.id!==current)) && <i aria-label={tr('未读','Unread')}/>}</time>
      </button>
      <button className={s.moreBot} disabled={busy} aria-label={tr('更多操作','More options')+' '+b.name} onClick={e=>show(e,b)}><Ellipsis size={16}/></button>
    </div>
  }
  function group(key:string,label:string,items:Summary[]){
    if(!items.length)return null
    const closed=folded.includes(key)
    return <div key={key}>
      <button className={s.groupName} aria-expanded={!closed} onClick={()=>fold(closed?folded.filter(x=>x!==key):[...folded,key])}>
        <ChevronDown size={13}/>{key==='pin'&&<Pin size={12}/>}<b>{label}</b>{items.length}
      </button>
      {!closed&&items.map(row)}
    </div>
  }
  const regular=bots.filter(b=>!b.hidden&&!b.pinned)
  const unread=bot?.marked || (bot?.unread && bot.id!==current)
  return <>
    {term ? bots.filter(b=>[b.name,b.section,b.preview,b.role].some(t=>t?.toLowerCase().includes(term))).map(row) : <>
      {group('pin',tr('置顶','Pinned'),bots.filter(b=>!b.hidden&&b.pinned))}
      {sections.map(section=>group('folder:'+section,section,regular.filter(b=>b.section===section)))}
      {regular.filter(b=>!b.section).map(row)}
      {group('hidden',tr('已隐藏','Hidden'),bots.filter(b=>b.hidden))}
    </>}
    {bot&&menu&&<Popup point={menu.point} label={bot.name} close={()=>setMenu(undefined)}>
      {mode==='list'?<>
        <button onClick={()=>apply({pinned:!bot.pinned,hidden:false})}>{bot.pinned?<PinOff/>:<Pin/>}{bot.pinned?tr('取消置顶','Unpin'):tr('置顶','Pin')}</button>
        <button onClick={()=>setMode('section')}><FolderPlus/>{tr('移至新分组','Move to new group')}</button>
        {sections.filter(x=>x!==bot.section).map(section=><button key={section} onClick={()=>apply({section,pinned:false,hidden:false})}><FolderInput/>{section}</button>)}
        {bot.section&&<button onClick={()=>apply({section:''})}><FolderInput/>{tr('移出分组','Ungroup')}</button>}
        <button onClick={()=>apply({marked:!unread})}>{unread?<MailOpen/>:<Mail/>}{unread?tr('标为已读','Mark as read'):tr('标为未读','Mark as unread')}</button>
        <button onClick={()=>{
          const url=new URL(location.pathname,location.origin)
          url.searchParams.set('bot','1');url.searchParams.set('bot_id',bot.id)
          window.open(url.href,'_blank','noopener,noreferrer')
          setMenu(undefined)
        }}><SquareArrowOutUpRight/>{tr('新窗口','New window')}</button>
        <hr/>
        <button onClick={()=>setMode('name')}><Pencil/>{tr('重命名 Bot','Rename Bot')}</button>
        <button onClick={()=>{void navigator.clipboard.writeText(bot.id).catch(fail);setMenu(undefined)}}><Hash/>{tr('复制对话 ID','Copy conversation ID')}</button>
        <button onClick={()=>apply({hidden:!bot.hidden})}>{bot.hidden?<Eye/>:<EyeOff/>}{bot.hidden?tr('恢复到侧边栏','Show in sidebar'):tr('从侧边栏隐藏','Hide from sidebar')}</button>
        <button className={s.danger} onClick={()=>setMode('delete')}><Trash2/>{tr('删除','Delete')}</button>
      </>:mode==='delete'?<>
        <p>{tr('删除 Bot、聊天记录和例行任务？','Delete Bot, history and routines?')} {bot.name}</p>
        <button onClick={()=>setMenu(undefined)}>{tr('取消','Cancel')}</button>
        <button className={s.danger} onClick={()=>apply('delete')}><Trash2/>{tr('确认删除','Confirm deletion')}</button>
      </>:<form onSubmit={e=>{
        e.preventDefault()
        const value=String(new FormData(e.currentTarget).get('value')).trim()
        if(value)apply(mode==='name'?{name:value}:{section:value,pinned:false,hidden:false})
      }}>
        <label>{mode==='name'?tr('重命名 Bot','Rename Bot'):tr('新分组','New group')}
          <input name="value" autoFocus onFocus={e=>e.target.select()} required maxLength={mode==='name'?60:40} defaultValue={mode==='name'?bot.name:''}/>
        </label>
        <button><Check/>{tr('保存','Save')}</button>
      </form>}
    </Popup>}
  </>
}

const symbols:Record<string,string>={like:'\u{1f44d}', love:'\u2764\ufe0f', laugh:'\u{1f602}', wow:'\u{1f62e}', thanks:'\u{1f64f}', dislike:'\u{1f44e}',celebrate:'\u{1f389}',check:'\u2705',idea:'\u{1f4a1}',fire:'\u{1f525}',sad:'\u{1f622}',eyes:'\u{1f440}'}
export function AnswerActions({tr,run,point,close,reply,react,fail}:{tr:Tr;run:Run;point?:Point;close:()=>void;reply:()=>void;react:(symbol:string)=>void;fail:(e:unknown)=>void}){
  const [more,setMore]=useState(false)
  const copy=(value:string)=>{void navigator.clipboard.writeText(value).catch(fail);close()}
  return <>
    {run.reaction&&symbols[run.reaction]&&<button className={s.reaction} title={tr('取消回应','Remove reaction')} onClick={()=>react('')}>{symbols[run.reaction]}</button>}
    {point&&<Popup point={point} label={tr('消息操作','Message actions')} close={close}>
      <div className={s.quick}>
        {Object.entries(symbols).slice(0,more?12:6).map(([key,value])=><button key={key} title={key} aria-pressed={run.reaction===key}
          onClick={()=>{react(run.reaction===key?'':key);close()}}>{value}</button>)}
      </div>
      <button aria-expanded={more} onClick={()=>setMore(!more)}><SmilePlus/>{tr('更多表情符号','More reactions')}</button>
      <hr/>
      <button onClick={()=>{reply();close()}}><Reply/>{tr('回复','Reply')}</button>
      <button onClick={()=>copy(run.answer)}><Copy/>{tr('复制','Copy')}</button>
      <button onClick={()=>copy(run.request_id||run.id)}><Hash/>{tr('复制请求 ID','Copy request ID')}</button>
    </Popup>}
  </>
}

type Hit={bot_id:string; id:string; snippet:string; created:string}
export function ChatHits({filter,api,tr,bots,visit}:{filter:string;api:Api;tr:Tr;bots:Summary[];visit:(bid:string,id:string)=>void}){
  const [hits,setHits]=useState<Hit[]>()
  const [error,failed]=useState(false)
  useEffect(()=>{
    let current=true
    setHits(undefined);failed(false)
    if(filter.trim().length<2)return
    const timer=setTimeout(()=>void api<Hit[]>('/search','POST',{query:filter.trim()})
      .then(rows=>{if(current)setHits(rows)}).catch(()=>{if(current)failed(true)}),350)
    return ()=>{current=false;clearTimeout(timer)}
  },[filter,api])
  if(filter.trim().length<2)return null
  return <div className={s.chatHits}>
    <small>{error?tr('聊天搜索失败','Search failed'):!hits?tr('正在搜索','Searching'):hits.length?tr('聊天','Chats'):tr('未找到聊天','No matching chats')}</small>
    {hits?.map(hit=><button key={hit.id} onClick={()=>visit(hit.bot_id,hit.id)}>
      <span><b>{bots.find(b=>b.id===hit.bot_id)?.name}</b><small>{hit.snippet}</small></span><time>{clock(hit.created)}</time>
    </button>)}
  </div>
}
