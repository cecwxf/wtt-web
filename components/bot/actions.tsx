import {useEffect,useLayoutEffect,useRef,useState,type ReactNode,type MouseEvent} from 'react'
import {Check, ChevronDown, Copy, Ellipsis, Eye, EyeOff, FolderInput, FolderPlus, Hash, Mail, MailOpen, Pencil, Pin, PinOff, Reply, SmilePlus, SquareArrowOutUpRight, Trash2} from 'lucide-react'
import {active,clock,devicePhase,stages,type Summary,type Run,type Tr,type Api} from './model'
import Face from './face'
import {getDesktopBridge} from '@/lib/desktop'
import {Search,Settings,Users,MessageSquare,X,Star,FileText} from 'lucide-react'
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
type ListProps={bots:Summary[]; tr:Tr; current:string; busy:boolean; pick:(id:string)=>void; askingRun?:string
  change:(bot:Summary,patch:Change)=>void; fail:(e:unknown)=>void; filter:string}

export function Conversations({bots,tr,current,busy,pick,change,fail,filter,askingRun}:ListProps){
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
    const phase=devicePhase(b.status,b.deviceClaim,!!askingRun&&askingRun===b.latest)
    const status=phase==='device_wait'?'waiting':b.status
    const label=labels[phase||'']
    return <div key={b.id} className={s.botRow} onContextMenu={e=>show(e,b)}>
      <button aria-current={b.id===current} data-state={status==='approval'?'approval':active(status)?'live':status}
        disabled={busy} onClick={()=>pick(b.id)}>
        <span className={s.computeFace} title={b.binding?.host}>
          <Face index={b.avatar} status={status} size={36} title={active(status)?label:b.name}/>
          {b.binding?.host&&<em>{b.binding.target==='cloud'?tr('云端','Cloud'):b.binding.host}</em>}
        </span>
        <span><b>{b.hidden && <EyeOff size={12}/>} {b.name} {b.primary&&<Star size={12} fill="currentColor" aria-label={tr('主 Bot','Primary Bot')}/>}</b>
        <small>{active(status)?label:status==='failed'?labels[b.preview||'']||tr('查看对话','View chat'):/^Browser · \d+$/.test(b.preview||'')?
          tr('已完成表单分析','Form reviewed'):(b.preview||'DeepSeek').replace(/[*#`>_]/g,'')}</small></span>
        <time>{clock(b.updated,tr)}{(b.marked || (b.unread && b.id!==current)) && <i aria-label={tr('未读','Unread')}/>}</time>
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
    {term ? bots.filter(b=>[b.name,b.section,b.preview].some(t=>t?.toLowerCase().includes(term))).map(row) : <>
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
          const native=getDesktopBridge()?.openBotWindow || window.wttBotWindow?.open
          if(native)void native(bot.id).catch(fail)
          else window.open(url.href,'_blank','noopener,noreferrer')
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

type Hit={bot_id:string; id:string; snippet:string; created:string;room?:string;file?:boolean;artifact?:boolean}
export function BotSearch({bots,rooms,api,tr,close,pick,visit,commands}:{
  bots:Summary[];rooms:{id:string;name:string;open:()=>void}[];api:Api;tr:Tr;close:()=>void
  pick:(id:string)=>void;visit:(bid:string,id:string,file?:boolean)=>void;commands:{label:string;open:()=>void}[]
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [filter,setFilter]=useState('')
  const [cursor,select]=useState(0)
  const [hits,setHits]=useState<Hit[]>()
  const [error,failed]=useState(false)
  useEffect(()=>{
    const node=dialog.current!
    node.showModal()
    node.querySelector('input')?.focus()
    return ()=>node.close()
  },[])
  const term=filter.trim().toLowerCase()
  useEffect(()=>{
    let current=true
    setHits(undefined);failed(false)
    if(term.length<2)return
    const timer=setTimeout(()=>void api<Hit[]>('/search','POST',{query:term})
      .then(rows=>{if(current)setHits(rows)}).catch(()=>{if(current)failed(true)}),300)
    return ()=>{current=false;clearTimeout(timer)}
  },[term,api])
  const items=[
    ...bots.filter(b=>[b.name,b.section].some(t=>t?.toLowerCase().includes(term)))
      .map(b=>({icon:<Face index={b.avatar} size={30}/>,label:b.name,sub:b.section||'Bot',open:()=>pick(b.id)})),
    ...rooms.filter(r=>r.name.toLowerCase().includes(term)).map(r=>({icon:<Users/>,label:r.name,sub:tr('群聊','Group chat'),open:r.open})),
    ...commands.filter(c=>c.label.toLowerCase().includes(term)).map(c=>({...c,icon:<Settings/>,sub:tr('快捷入口','Shortcut')})),
    ...(hits||[]).flatMap(h=>{
      const room=rooms.find(r=>r.id===h.room)
      if(h.room&&!room)return []
      return [{icon:h.file?<FileText/>:room?<Users/>:<MessageSquare/>,label:h.snippet,
        sub:(room?.name||bots.find(b=>b.id===h.bot_id)?.name||'Bot')+' · '+clock(h.created,tr),
        open:room?.open||(()=>visit(h.bot_id,h.id,h.artifact))}]
    })
  ]
  const current=Math.min(cursor,items.length-1)
  function run(i:number){if(items[i]){close();items[i].open()}}
  return <dialog ref={dialog} className={s.palette} aria-label={tr('搜索','Search')} onCancel={close}
    onClick={e=>{if(e.target===dialog.current)close()}}
    onKeyDown={e=>{
      e.stopPropagation()
      if(e.nativeEvent.isComposing||!items.length)return
      if(e.key==='Enter'&&e.target instanceof HTMLInputElement){e.preventDefault();run(current)}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault()
        const next=(current+items.length+(e.key==='ArrowUp'?-1:1))%items.length
        select(next)
        document.getElementById('bot-option-'+next)?.scrollIntoView({block:'nearest'})
      }
    }}>
    <div className={s.searchField}>
      <Search size={18}/>
      <input type="search" className={s.search} maxLength={100} value={filter}
        aria-label={tr('搜索','Search')} placeholder={tr('搜索 Bot、聊天、文件和设置…','Search Bots, chats, files and settings…')}
        aria-controls="bot-results" aria-activedescendant={current<0?undefined:'bot-option-'+current}
        onChange={e=>{select(0);setHits(undefined);setFilter(e.target.value)}}/>
      <button className={s.icon} onClick={close} aria-label={tr('关闭','Close')}><X size={16}/></button>
    </div>
    <div role="listbox" id="bot-results">
      {items.map((item,i)=><button key={i} id={'bot-option-'+i} role="option" tabIndex={-1}
        aria-selected={i===current} onClick={()=>run(i)}>{item.icon}<span>{item.label}<small>{item.sub}</small></span></button>)}
      <small role="status">{error?tr('聊天搜索失败','Search failed'):term.length>=2&&!hits?tr('正在搜索','Searching'):
        !items.length?tr('没有匹配结果','No results'):null}</small>
    </div>
  </dialog>
}
