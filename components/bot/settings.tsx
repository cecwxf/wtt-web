import {useEffect,useRef,useState,type ReactNode} from 'react'
import useSWR from 'swr'
import {Bot,ChartNoAxesColumn,Check,ChevronDown,ChevronRight,Copy,Settings,ShieldCheck,UserRound,Users,Vault,X} from 'lucide-react'
import {getBotBridge,getDesktopBridge,type BotDeviceSettings} from '@/lib/desktop'
import type {SettingsPage} from '@/components/ui/wtt-settings-modal'
import Face from './face'
import type {Api,Profile,Summary,Tr} from './model'
import {accents,type Preferences} from './preferences'
import s from './settings.module.css'

export type Section='general'|'account'|'usage'|'bot'|'permissions'|'vault'|'invite'
type Panel='settings'|'new'|'apps'|'memories'|'routines'|'skills'|'template'|'computer'|'hosts'|'tasks'
type Props={
  start:Section; tr:Tr; prefs:Preferences; update:(v:Partial<Preferences>)=>void
  api:Api; token:string; user:string; email?:string|null; paid:boolean; bots:Summary[]; bot?:Profile
  ask:boolean; access:(ask:boolean)=>void; close:()=>void; panel:(p:Panel)=>void
  account:(p:SettingsPage)=>void; logout:()=>void
}

function Group({name,children}:{name?:string;children:ReactNode}){
  return <section>{name&&<h3>{name}</h3>}<div className={s.group}>{children}</div></section>
}
function Row({label,children}:{label:ReactNode;children:ReactNode}){
  return <div className={s.row}><span>{label}</span>{children}</div>
}
function Toggle({label,value,change,children}:{label:string;value:boolean;change:(next:boolean)=>void;children?:ReactNode}){
  return <Row label={<>{label}{children}</>}><button type="button" className={s.toggle} role="switch"
    aria-label={label} aria-checked={value} onClick={()=>change(!value)}/></Row>
}
function Choice<T extends string>({label,value,change,items}:{label:string;value:T;change:(next:T)=>void;items:[T,string][]}){
  return <Row label={label}><div className={s.select}>
    <select aria-label={label} value={value} onChange={e=>change(e.target.value as T)}>
      {items.map(([id,title])=><option key={id} value={id}>{title}</option>)}
    </select><ChevronDown size={15}/>
  </div></Row>
}
function LinkRow({label,go,detail}:{label:ReactNode;go:()=>void;detail?:string}){
  return <button className={s.link} type="button" onClick={go}><span>{label}</span>{detail&&<small>{detail}</small>}<ChevronRight size={16}/></button>
}
function Usage({tr,api,token,bots,panel}:Props){
  const [days,period]=useState('30')
  const {data,error,mutate}=useSWR<{id:string;runs:number;tokens:number}[]>(['bot-usage',token,days],()=>api('/usage?days='+days))
  return <>
    <Group><Choice label={tr('时间范围','Period')} value={days} change={period}
      items={['1','7','30'].map(d=>[d,d==='1'?tr('过去 24 小时','Last 24 hours'):tr('过去 '+d+' 天','Last '+d+' days')])}/>
      {data?<><Row label={tr('任务数','Tasks')}>{data.reduce((a,b)=>a+b.runs,0).toLocaleString()}</Row>
        <Row label="Tokens">{data.reduce((a,b)=>a+b.tokens,0).toLocaleString()}</Row></>:
        error?<LinkRow go={()=>void mutate()} label={tr('加载失败，重试','Failed to load. Retry')}/>:<p>{tr('加载中…','Loading…')}</p>}
      <LinkRow label={tr('任务中心','Task center')} go={()=>panel('tasks')}/>
    </Group>
    {!!data?.length&&<Group name={tr('按 Bot 统计','By Bot')}>{data.map(row=>{
      const bot=bots.find(b=>b.id===row.id)
      return <Row key={row.id} label={<><Face index={bot?.avatar||0} size={22}/>{bot?.name||'Bot'}</>}>
        <small>{row.runs} {tr('项','tasks')} · {row.tokens.toLocaleString()} tokens</small>
      </Row>
    })}</Group>}
  </>
}

function Connections({api,tr,token,panel,account}:Props){
  const {data,error,mutate}=useSWR<{id:string;connected:boolean}[]>(['bot-apps',token],()=>api('/apps'))
  const linked=data?.filter(item=>item.connected)
  return <>
    <Group name={tr('应用授权','App authorizations')}>
      {error?<LinkRow label={tr('加载失败，重试','Retry')} go={()=>void mutate()}/>:!data?<p>{tr('加载中…','Loading…')}</p>:
        !linked?.length?<p>{tr('没有已连接的应用','No connected apps')}</p>:
        linked.map(a=><LinkRow key={a.id} label={a.id} detail={tr('已连接','Connected')} go={()=>panel('apps')}/>)}
      <LinkRow label={tr('管理应用连接','Manage connections')} go={()=>panel('apps')}/>
    </Group>
    <Group name={tr('消息渠道','Messaging')}>
      <LinkRow label={tr('微信','WeChat')} go={()=>account('ilink')}/>
      <LinkRow label={tr('飞书','Feishu')} go={()=>account('feishu')}/>
    </Group>
  </>
}

export default function BotSettings(props:Props){
  const {tr,start,close,user,email,paid,access,ask,bot,panel,account}=props
  const dialog=useRef<HTMLDialogElement>(null)
  const content=useRef<HTMLDivElement>(null)
  const [page,set]=useState(start)
  const [copied,copy]=useState(false)
  const sections=[
    ['general',tr('通用','General'),Settings],['account',tr('账户','Account'),UserRound],
    ['usage',tr('用量','Usage'),ChartNoAxesColumn],['bot','Bot',Bot],
    ['permissions',tr('权限','Permissions'),ShieldCheck],['vault',tr('保险库','Vault'),Vault],
    ['invite',tr('邀请队友','Invite teammates'),Users],
  ] as const
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useEffect(()=>set(start),[start])
  useEffect(()=>{content.current?.scrollTo(0,0)},[page])
  const invite=new URL('/bot',location.origin).href
  return <dialog ref={dialog} className={s.dialog} aria-label={tr('WTT Bot 设置','WTT Bot settings')}
    onCancel={e=>{e.preventDefault();close()}} onKeyDown={e=>e.stopPropagation()}
    onClick={e=>{if(e.target===dialog.current)close()}}>
    <div className={s.layout}>
      <nav aria-label={tr('设置分区','Settings sections')}>
        {sections.map(([id,title,Icon])=><button type="button" key={id} aria-current={page===id?'page':undefined}
          onClick={()=>set(id)}><Icon size={17}/>{title}</button>)}
      </nav>
      <div className={s.content} ref={content}>
        <h2>{sections.find(item=>item[0]===page)?.[1]}</h2>
        {page==='general'&&<General {...props}/>}
        {page==='account'&&<>
          <Group name={tr('个人资料','Profile')}>
            <Row label={tr('名称','Name')}>{user}</Row>
            {email&&<Row label={tr('邮箱','Email')}>{email}</Row>}
            <LinkRow label={tr('管理账户','Manage account')} go={()=>account('profile')}/>
            <LinkRow label={tr('会员与订阅','Membership')} detail={paid?tr('已开通','Active'):'Free'} go={()=>account('membership')}/>
          </Group>
          <Group><LinkRow label={tr('通知','Notifications')} go={()=>account('notifications')}/>
            <LinkRow label={tr('隐私','Privacy')} go={()=>account('privacy')}/>
            <LinkRow label={tr('退出登录','Sign out')} go={props.logout}/></Group>
        </>}
        {page==='usage'&&<Usage {...props}/>}
        {page==='bot'&&<>
          {bot&&<Group name={tr('当前 Bot','Current Bot')}>
            <LinkRow label={<><Face index={bot.avatar} size={28}/>{bot.name}</>} detail={'DeepSeek '+(bot.model==='pro'?'Pro':'Flash')} go={()=>panel('settings')}/>
            <LinkRow label={tr('名称、头像与指令','Name, avatar and instructions')} go={()=>panel('settings')}/>
            <LinkRow label={tr('记忆','Memory')} go={()=>panel('memories')}/>
            <LinkRow label={tr('例行任务','Routines')} go={()=>panel('routines')}/>
            <LinkRow label={tr('技能','Skills')} go={()=>panel('skills')}/>
          </Group>}
          <Group><LinkRow label={tr('新建 Bot','New Bot')} go={()=>panel('new')}/>
            {bot&&<LinkRow label={tr('连接应用','Connect apps')} go={()=>panel('apps')}/>}</Group>
        </>}
        {page==='permissions'&&<>
          <Group name={tr('这台电脑','This computer')}>
            {getBotBridge()?.sendBotFull&&<Choice label={tr('本机执行','Local execution')} value={ask?'ask':'allow'}
              items={[[ 'ask',tr('需要授权','Ask each time')],['allow',tr('允许','Allow')]]} change={value=>access(value==='ask')}/>}
            {bot&&getDesktopBridge()?.computer&&<LinkRow label={tr('电脑操作','Computer use')} go={()=>panel('computer')}/>}
            <LinkRow label={tr('我的电脑','My computers')} go={()=>panel('hosts')}/>
          </Group>
          {bot&&<Group name={bot.name}>
            <LinkRow label={tr('知识库访问','Knowledge access')} detail={bot.knowledge?tr('允许','Allow'):tr('关闭','Off')} go={()=>panel('settings')}/>
            <LinkRow label={tr('记忆与自动学习','Memory and learning')} go={()=>panel('memories')}/>
            <LinkRow label={tr('已授权应用','Authorized apps')} go={()=>set('vault')}/>
          </Group>}
        </>}
        {page==='vault'&&<Connections {...props}/>}
        {page==='invite'&&<Group name="WTT Bot">
          <LinkRow label={copied?tr('已复制','Copied'):tr('复制加入链接','Copy invitation link')} detail={new URL(invite).host}
            go={()=>void navigator.clipboard.writeText(invite).then(()=>copy(true)).catch(()=>window.prompt('WTT Bot',invite))}/>
          {bot&&<LinkRow label={tr('分享 Bot 模板','Share Bot template')} detail={bot.name} go={()=>panel('template')}/>}
        </Group>}
      </div>
      <button type="button" className={s.close} aria-label={tr('关闭对话框','Close dialog')} onClick={close}><X size={19}/></button>
    </div>
  </dialog>
}

function General({tr,prefs:p,update}:Props){
  const [device,setDevice]=useState<BotDeviceSettings>()
  const [version,setVersion]=useState('')
  const [mics,setMics]=useState<MediaDeviceInfo[]>([])
  const [error,warn]=useState('')
  const [copied,copy]=useState(false)
  const bridge=getBotBridge()
  const mac=bridge?.platform==='darwin'||navigator.platform.includes('Mac')
  useEffect(()=>{
    let live=true
    const media=navigator.mediaDevices
    const microphones=()=>void media?.enumerateDevices?.().then(items=>{
      if(live)setMics(items.filter(m=>m.kind==='audioinput'&&m.deviceId&&m.deviceId!=='default'))
    }).catch(()=>{})
    const refresh=()=>{
      microphones()
      void bridge?.botPreferences?.().then(d=>{if(live)setDevice(d)}).catch(()=>{})
    }
    refresh()
    void getDesktopBridge()?.getVersion?.().then(v=>{if(live)setVersion(v)}).catch(()=>{})
    media?.addEventListener?.('devicechange',microphones)
    window.addEventListener('focus',refresh)
    return ()=>{live=false;media?.removeEventListener?.('devicechange',microphones);window.removeEventListener('focus',refresh)}
  },[bridge])
  async function native(key:string,value:boolean|string){
    warn('')
    try{setDevice(await bridge?.botPreferences?.(key,value))}
    catch{warn(key==='shortcut'?tr('快捷键不可用，请选择其他组合','Shortcut unavailable. Choose another combination.'):
      tr('未能更改系统设置','Could not change this system setting'))}
  }
  const build=device?.version||version
  const choices:[string,string][]=[['',tr('系统默认','System default')]]
  mics.forEach((m,i)=>choices.push([m.deviceId,m.label||tr('麦克风 ','Microphone ')+(i+1)]))
  if(p.microphone&&!mics.some(m=>m.deviceId===p.microphone))choices.push([p.microphone,tr('设备不可用','Unavailable')])
  return <>
    <Group name={tr('外观','Appearance')}>
      <Choice label={tr('主题','Theme')} value={p.theme} change={theme=>update({theme})}
        items={[[ 'system',tr('跟随系统','System')],['light',tr('浅色','Light')],['dark',tr('深色','Dark')]]}/>
      <Row label={tr('强调色','Accent color')}><div className={s.select}>
        <i/><select aria-label={tr('强调色','Accent color')} value={p.accent} onChange={e=>update({accent:e.target.value as Preferences['accent']})}>
          {Object.keys(accents).map((k,i)=><option key={k} value={k}>{tr(['Bot 颜色','蓝色','绿色','橙色','粉色','紫色','灰色'][i],
            ['Bot color','Blue','Green','Orange','Pink','Violet','Gray'][i])}</option>)}
        </select><ChevronDown size={15}/></div></Row>
      <Choice label={tr('语言','Language')} value={p.language} change={language=>update({language})}
        items={[[ 'system',tr('跟随系统','System')],['wtt',tr('跟随 WTT','Match WTT')],['zh','简体中文'],['en','English']]}/>
    </Group>
    <Group name={tr('输入','Input')}>
      <Toggle label={tr('输入时检查拼写','Check spelling while typing')} value={p.spell} change={spell=>update({spell})}/>
      <Toggle label={tr('发送消息快捷键','Send message shortcut')} value={p.modifiedEnter} change={modifiedEnter=>update({modifiedEnter})}>
        <kbd>{mac?'⌘':'Ctrl'}</kbd><kbd>↵</kbd></Toggle>
      <Choice label={tr('麦克风','Microphone')} value={p.microphone} change={microphone=>update({microphone})} items={choices}/>
    </Group>
    {device&&<Group name={tr('快捷唤起','Quick Chat')}>
      <Toggle label={tr('键盘快捷键','Keyboard shortcut')} value={!!device.shortcut} change={on=>void native('shortcut',on?'CommandOrControl+Shift+Space':'')}/>
      <Choice label={tr('快捷键组合','Key combination')} value={device.shortcut} change={v=>void native('shortcut',v)}
        items={[[ '',tr('关闭','Off')],['Alt+Space',mac?'⌥ Space':'Alt + Space'],['Alt+Shift+Space',mac?'⌥ ⇧ Space':'Alt + Shift + Space'],
          ['CommandOrControl+Shift+Space',mac?'⌘ ⇧ Space':'Ctrl + Shift + Space']]}/>
      {error&&<p role="alert">{error}</p>}
      {device.login!==undefined&&<Toggle label={tr('登录时打开','Open at login')} value={device.login} change={v=>void native('login',v)}/>}
      <Toggle label={tr('快捷唤起时发起语音聊天','Start a voice chat on quick launch')} value={p.quickVoice} change={quickVoice=>update({quickVoice})}/>
      <Toggle label={mac?tr('在菜单栏中显示','Show in menu bar'):tr('在系统托盘中显示','Show in system tray')}
        value={device.tray} change={v=>void native('tray',v)}/>
    </Group>}
    {build&&<Group name={tr('版本','Version')}><Row label={'WTT Bot '+build}>
      <button type="button" title={tr('复制版本','Copy version')} aria-label={tr('复制版本','Copy version')}
        onClick={()=>void navigator.clipboard.writeText(build).then(()=>copy(true)).catch(()=>copy(false))}>{copied?<Check size={17}/>:<Copy size={17}/>}</button>
    </Row></Group>}
    <Group name={tr('性能','Performance')}>
      {device&&<Toggle label={tr('使用硬件加速','Use hardware acceleration')} value={device.acceleration} change={v=>void native('acceleration',v)}>
        {device.restart&&<small>{tr('重启后生效','Restart required')}</small>}</Toggle>}
      <Toggle label={tr('头像动画','Animate avatars')} value={p.motion} change={motion=>update({motion})}/>
    </Group>
  </>
}
