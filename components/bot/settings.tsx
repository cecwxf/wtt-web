import {useEffect,useRef,useState,type ReactNode} from 'react'
import useSWR from 'swr'
import {ArrowLeft,ArrowUp,Bot,ChartNoAxesColumn,Check,ChevronDown,ChevronRight,Copy,LockKeyhole,Monitor,Plus,Search,Settings,Share2,ShieldCheck,UserRound,Users,Vault,X} from 'lucide-react'
import {getBotBridge,getDesktopBridge,type BotDeviceSettings} from '@/lib/desktop'
import {wttApi} from '@/lib/api/wtt-client'
import type {SettingsPage} from '@/components/ui/wtt-settings-modal'
import Face,{FacePicker} from './face'
import {Mic,Paperclip,Plug,Square} from 'lucide-react'
import Markdown from './markdown'
import {VoiceMemo} from './voice-memo'
import {useChatScroll} from './chat-scroll'
import {Updates,useSteer,type Update} from './steering'
import {TextAttachment} from './attachments'
import {OnlineSpeech,microphoneError} from './online-speech'
import {useBotRequest} from './transport'
import {AppCatalog} from './apps'
import {McpCard} from './mcp-card'
import {Marketplace} from './market'
import {TeamBrowser,TeamReview,type BrowserState,type Operation} from './team-work'
import type {Api,Profile,Summary,Tr,Agent} from './model'
import {executionOptions} from './adapters'
import {audienceName,type Audience} from './model'
import {accents,sendsMessage,type Preferences} from './preferences'
import {ActionMenu} from './navigation'
import shell from './bot.module.css'
import s from './settings.module.css'
import dynamic from 'next/dynamic'
const Terminal=dynamic(()=>import('@/components/ui/agent-terminal-modal').then(m=>m.AgentTerminalPane),{ssr:false})

export type Section='general'|'account'|'usage'|'bot'|'devices'|'permissions'|'vault'|'invite'|'shared'
type Panel='settings'|'new'|'apps'|'memories'|'routines'|'skills'|'template'|'computer'|'hosts'|'tasks'
type Props={
  standalone?:boolean
  visitTeam:(key?:string)=>void; teamDisabled:boolean; inviteTopic:string
  start:Section; tr:Tr; prefs:Preferences; update:(v:Partial<Preferences>)=>void
  api:Api; token:string; user:string; email?:string|null; paid:boolean; bots:Summary[]; bot?:Profile
  ask:boolean; access:(ask:boolean)=>void; close:()=>void; panel:(p:Panel)=>void
  account:(p:SettingsPage)=>void; logout:()=>void
  detail?:SettingsPage; back:()=>void; accountContent:ReactNode; computer?:ReactNode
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
function Choice<T extends string>({label,value,change,items,disabled,detail}:{label:string;value:T;change:(next:T)=>void;items:[T,string][];disabled?:boolean;detail?:string}){
  return <Row label={<>{label}{detail&&<small className={s.effective}>{detail}</small>}</>}><div className={s.select}>
    <select aria-label={label} value={value} disabled={disabled} onChange={e=>change(e.target.value as T)}>
      {items.map(([id,title])=><option key={id} value={id}>{title}</option>)}
    </select><ChevronDown size={15}/>
  </div></Row>
}
function ComputerSharing({id,tr}:{id:string;tr:Tr}){
  const bridge=getBotBridge()
  const {data,mutate,error}=useSWR(['bot-receiving',id],async()=>bridge?.botReceiver?.())
  const profiles=useSWR(['bot-profiles-settings',id],async()=>await bridge?.botSSHProfiles?.(id,'list')||[])
  const [busy,lock]=useState(false)
  const [failed,fail]=useState(false)
  async function edit(mode?:string,profile?:string){
    if(busy)return
    lock(true);fail(false)
    try{
      if(mode)await mutate(bridge!.botReceiver!(mode),{revalidate:false})
      else{
        await bridge!.botSSHProfiles!(id,profile?'manage':'add',profile)
        await profiles.mutate()
      }
      window.dispatchEvent(new Event('wtt-computers'))
    }catch{fail(true)}finally{lock(false)}
  }
  return <Group name={tr('跨设备执行','Cross-device execution')}>
    <Choice label={tr('接收同账号任务','Tasks from my devices')} disabled={busy||!data}
      items={[[ 'off',tr('关闭','Off')],['ask',tr('需要授权','Ask')],['allow',tr('允许','Allow')]]}
      value={data?.mode||'off'} change={mode=>void edit(mode)}/>
    {profiles.data?.map(p=><LinkRow key={p.id} label={p.username+'@'+p.host+':'+p.port}
      detail={'SSH '+p.id.slice(0,8)} go={()=>void edit(undefined,p.id)}/>)}
    <LinkRow label={tr('添加 SSH 电脑','Add SSH computer')} go={()=>void edit()}/>
    {(error||profiles.error||failed)&&<small role="alert">{tr('请检查桌面端连接后重试','Check the desktop connection and retry')}</small>}
  </Group>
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
      return <Row key={row.id} label={<><Face index={bot?.avatar||0} size={22}/>{row.id==='team'?tr('共享 Bot','Shared Bots'):bot?.name||'Bot'}</>}>
        <small>{row.runs} {tr('项','tasks')} · {row.tokens.toLocaleString()} tokens</small>
      </Row>
    })}</Group>}
  </>
}

function Connections({api,tr,token,panel,account}:Props){
  const [errorVault,setError]=useState(false)
  const bridge=getBotBridge()
  const {data,error,mutate}=useSWR<{id:string;connected:boolean}[]>(['bot-apps',token],()=>api('/apps'))
  const linked=data?.filter(item=>item.connected)
  return <>
    {bridge?.botVault&&<Group name={tr('个人保险库','Personal vault')}>
      <LinkRow label={tr('密码保险库','Password vault')} detail={tr('打开','Open')}
        go={()=>{setError(false);void bridge.botVault?.(tr('zh','en')).catch(()=>setError(true))}}/>
      {errorVault&&<p role="alert">{tr('本机账号尚未就绪，请稍后重试','Local account not ready. Try again.')}</p>}
    </Group>}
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

type Target={id:string;name:string}
function Invitations({tr,api,token,bot,panel,inviteTopic}:Props){
  const identities=(items:Agent[])=>executionOptions(items,tr)
  const [sent,show]=useState<{team:string;code:string;expires:string;pendingId?:string}>()
  const {data,error,mutate}=useSWR<{teams:Target[];pending:(Target&{expires:string})[]}>(['bot-invites',token],()=>api('/invitations'),
    {refreshInterval:sent?30000:0,refreshWhenHidden:false})
  const directory=useSWR(['bot-invite-agents',token],()=>api<{agents:Agent[]}>('/directory'))
  const [creating,showCreate]=useState(false)
  const [name,rename]=useState('')
  const [creator,setCreator]=useState('')
  const [revoking,confirmRevoke]=useState('')
  const [team,choose]=useState(inviteTopic)
  const [code,enter]=useState('')
  const [preview,view]=useState<{name:string;agents:Agent[]}>()
  const [agent,select]=useState('')
  const [busy,wait]=useState(false)
  const [msg,tell]=useState('')
  const [copied,copy]=useState(false)
  const target=team?data?.teams.find(t=>t.id===team):data?.teams[0]
  const agents=directory.data?.agents||[]
  const owner=agents.find(a=>a.id===creator)||agents[0]
  useEffect(()=>{
    if(!sent?.pendingId||!data||data.pending.some(i=>i.id===sent.pendingId))return
    show(undefined)
    tell(tr('邀请码已使用、撤销或过期','Invitation used, revoked or expired'))
  },[sent,data,tr])
  useEffect(()=>{
    if(!sent)return
    const ms=Date.parse(sent.expires)-Date.now()
    const timer=setTimeout(()=>{show(undefined);void mutate()},Math.max(0,ms))
    return ()=>clearTimeout(timer)
  },[sent,mutate])
  async function create(){
    if(busy||!name.trim()||!owner)return
    wait(true);tell('')
    try{
      const result=await wttApi.createTopic({name:name.trim(),description:'',creator_agent_id:owner.id,
        type:'collaborative',visibility:'private',join_method:'invite_only'},token)
      choose(result.id);rename('');showCreate(false);show(undefined)
      tell(tr('已创建私有团队','Private team created'))
      await mutate()
    }catch{tell(tr('创建失败，请刷新团队列表后重试','Could not create team. Refresh the list before retrying.'))}
    finally{wait(false)}
  }
  async function act(action:string,id?:string){
    if(busy)return
    wait(true);tell('');copy(false)
    try{
      const result=await api<{name:string;agents:Agent[];code:string;id:string;expires:string}>('/invitations','POST',
        action==='preview'||action==='join'?{action,agent,code:code.trim()}:{action,id})
      if(action==='preview'){view(result);select(result.agents[0]?.id||'')}
      else if(action==='join'){
        view(undefined);enter('');tell(tr('已加入团队：','Joined team: ')+preview?.name)
      }else{
        if(action==='create'&&id){
          const updated=await mutate()
          const match=updated?.pending.find(i=>i.name===target?.name&&i.expires===result.expires)
          show({team:id,code:result.code,expires:result.expires,pendingId:match?.id})
        }else{
          confirmRevoke('')
          if(!sent?.pendingId||sent.pendingId===id)show(undefined)
          tell(tr('已撤销邀请','Invitation revoked'))
          await mutate()
        }
      }
    }catch(e){
      const message=e instanceof Error?e.message:''
      if(/Invalid, expired or own|Team no longer/.test(message)){
        view(undefined);tell(tr('邀请码无效、已过期或由自己创建','Invalid, expired or self-issued invitation'))
      }else tell(message==='Already a member'?tr('已经加入该团队','Already a member'):message||tr('请重试','Try again'))
    }
    finally{wait(false)}
  }
  return <>
    <Group name={tr('邀请加入我的团队','Invite to my team')}>
      {creating?<><Row label={tr('团队名称','Team name')}><input className={s.code} disabled={busy}
        aria-label={tr('团队名称','Team name')} value={name} maxLength={100} onChange={e=>rename(e.target.value)}/></Row>
        {owner&&<Choice label={tr('创建者','Creator')} disabled={busy} value={owner.id} items={identities(agents)} change={setCreator}/>}
        <div className={s.actions}><button disabled={busy} onClick={()=>showCreate(false)}>{tr('取消','Cancel')}</button>
          <button disabled={busy||!name.trim()||!owner} onClick={()=>void create()}>{tr('创建私有团队','Create private team')}</button></div></>:
        directory.error?<LinkRow label={tr('重新加载','Reload')} go={()=>void directory.mutate()}/>:
        owner?<LinkRow label={tr('新建私有团队','New private team')} go={()=>{if(!busy){showCreate(true);tell('')}}}/>:
        directory.data&&<p>{tr('暂无可用于建队的电脑','No computer available to create a team')}</p>}
      {error?<LinkRow label={tr('加载失败，重试','Retry')} go={()=>void mutate()}/>:!data?<p>{tr('加载中…','Loading…')}</p>:
        target?<><Choice label={tr('团队或群聊','Team or group')} disabled={busy} value={target.id} items={data.teams.map(t=>[t.id,t.name])}
          change={v=>{choose(v);show(undefined);copy(false)}}/>
          <LinkRow label={tr('生成一次性邀请码','Create one-time invitation')} detail={tr('24 小时有效','24 hours')} go={()=>void act('create',target.id)}/>
        </>:<p>{tr('暂无自己创建的 WTT 团队或群聊','No WTT teams or groups owned by you')}</p>}
      {sent&&sent.team===target?.id&&<Row label={tr('邀请码','Code')}><input className={s.code} readOnly value={sent.code} onFocus={e=>e.target.select()}/>
        <button type="button" aria-label={tr('复制邀请码','Copy code')} onClick={()=>void navigator.clipboard.writeText(sent.code).then(()=>copy(true)).catch(()=>tell(tr('请手动复制','Copy manually')))}>
          {copied?<Check size={16}/>:<Copy size={16}/>}</button></Row>}
    </Group>
    {!!data?.pending.length&&<Group name={tr('待接受','Pending')}>{data.pending.map(i=>
      revoking===i.id?<div key={i.id} className={s.actions}><span>{i.name}</span>
        <button disabled={busy} onClick={()=>confirmRevoke('')}>{tr('取消','Cancel')}</button>
        <button disabled={busy} onClick={()=>void act('revoke',i.id)}>{tr('确认撤销','Confirm revocation')}</button></div>:
      <LinkRow key={i.id} label={i.name} detail={new Date(i.expires).toLocaleString()+' · '+tr('撤销','Revoke')} go={()=>confirmRevoke(i.id)}/>
    )}</Group>}
    <Group name={tr('加入团队','Join a team')}>
      <Row label={tr('邀请码','Code')}><input className={s.code} maxLength={100} autoComplete="off" spellCheck={false}
        aria-label={tr('输入邀请码','Enter code')} placeholder={tr('输入邀请码','Enter code')} value={code} disabled={busy}
        onChange={e=>{view(undefined);enter(e.target.value);tell('')}}/></Row>
      {!preview&&code.trim()&&<LinkRow label={tr('查看邀请','Preview invitation')} go={()=>void act('preview')}/>}
      {preview&&<><Row label={tr('团队','Team')}>{preview.name}</Row>
        {preview.agents.length?<><Choice label={tr('加入方式','Join with')} value={agent} change={select} items={identities(preview.agents)}/>
          <LinkRow label={tr('确认加入','Confirm membership')} go={()=>void act('join')}/></>:<p>{tr('暂无可用电脑','No computer available')}</p>}</>}
    </Group>
    {(busy||msg)&&<p role="status">{busy?tr('处理中…','Working…'):msg}</p>}
    {bot&&<Group><LinkRow label={tr('分享 Bot 模板','Share Bot template')} detail={bot.name} go={()=>panel('template')}/></Group>}
  </>
}

type CloudSnapshot={bytes:number;entries:number}
type CloudState={host:string|null;status?:string;connected?:boolean;minutes?:number;busy?:boolean;workspace:{
  current?:CloudSnapshot;saved?:CloudSnapshot;saved_at?:string;revision?:string;can_restore:boolean;can_undo:boolean;legacy:boolean}}
function CloudComputer({api,token,bot,tr,paid}:Props){
  const [terminal,showTerminal]=useState(false)
  const path='/'+bot?.id+'/cloud-computer'
  const {data,error,mutate}=useSWR<CloudState>(bot&&paid?['cloud-settings',token,path]:null,()=>api(path),{
    revalidateOnFocus:false,shouldRetryOnError:false,
  })
  const [confirm,setConfirm]=useState<{key:string;title:string;detail:string;state:CloudState}>()
  const [busy,lock]=useState(false)
  const [message,note]=useState('')
  const status=data?.status||''
  const pending=['waking','starting','stopping'].includes(status)
  useEffect(()=>{
    if(!pending)return
    let remaining=12
    const timer=setInterval(()=>{void mutate();if(!--remaining)clearInterval(timer)},5000)
    return ()=>clearInterval(timer)
  },[pending,mutate])
  if(!paid||!bot)return null
  const workspace=data?.workspace
  const label=(snap:CloudSnapshot)=>snap.entries+tr(' 项',' entries')+' · '+(snap.bytes/1024).toLocaleString(undefined,{maximumFractionDigits:1})+' KB'
  const action=(key:string,title:string,detail:string)=><LinkRow label={title} go={()=>{
    if(data&&!busy){note('');setConfirm({key,title,detail,state:data})}
  }}/>
  async function apply(){
    if(!confirm||busy)return
    lock(true);note('')
    try{
      const {key,state}=confirm
      const next=await api<CloudState>(path,'POST',{action:key,revision:state.workspace.revision,host:state.host})
      await mutate(next,false)
      note(confirm.title+(['wake','sleep'].includes(key)?tr(' · 已提交',' · Requested'):tr(' · 已完成',' · Done')))
    }catch(e){
      note(e instanceof Error?e.message:tr('操作失败，请刷新','Could not complete. Refresh status.'))
      void mutate()
    }finally{lock(false);setConfirm(undefined)}
  }
  const labels:Record<string,string>={
    running:tr('运行中','Running'),active:tr('运行中','Running'),ready:tr('就绪','Ready'),
    sleeping:tr('休眠中','Sleeping'),stopped:tr('已停止','Stopped'),waking:tr('唤醒中','Waking'),
    starting:tr('启动中','Starting'),stopping:tr('正在休眠','Stopping'),expired:tr('已过期','Expired'),
  }
  return <Group name={tr('我的云端电脑','My cloud computer')}>
    <LinkRow label={tr('主机状态','Host status')} detail={error?tr('重试','Retry'):!data?'…':!data.host?
      status==='starting'?tr('正在创建','Creating'):status==='on_demand'?
        tr('首次云端任务时自动创建','Created on first cloud task'):tr('未开通','Not provisioned'):
      labels[status]||status} go={()=>{setConfirm(undefined);note('');void mutate()}}/>
    {data?.host&&['running','ready','active'].includes(status)&&(data.connected===false?
      data.busy?<Row label={tr('终端','Terminal')}>{tr('离线','Offline')}</Row>:
        action('wake',tr('终端离线 · 重新连接','Terminal offline · Reconnect'),tr('唤醒已有云端电脑，运行时会产生费用。','Wake the existing cloud computer. Runtime charges may apply.')):
      <>
      <LinkRow label={terminal?tr('关闭终端','Close terminal'):tr('打开终端','Open terminal')} go={()=>showTerminal(v=>!v)}/>
      {terminal&&<Terminal key={data.host} agentId={data.host} agentName={tr('我的云端电脑','My cloud computer')}
        compact token={token} className="h-80 min-w-0 overflow-hidden"/>}
    </>)}
    {data?.host&&workspace&&<>
      <Row label={tr('本月运行时间','This month')}>{data.minutes} min</Row>
      <Row label={bot.name+tr(' · 工作目录',' · Workspace')}>{workspace.current?label(workspace.current):workspace.legacy?tr('旧版目录','Legacy'):tr('空','Empty')}</Row>
      {workspace.saved&&<Row label={tr('恢复点','Recovery point')}><small>{workspace.saved_at&&new Date(workspace.saved_at).toLocaleString()} · {label(workspace.saved)}</small></Row>}
      {confirm?<div className={s.confirmation}>
        <strong>{confirm.title}</strong><p>{confirm.detail}</p>
        <button type="button" disabled={busy} onClick={()=>setConfirm(undefined)}>{tr('取消','Cancel')}</button>
        <button type="button" disabled={busy} onClick={()=>void apply()}>{busy?'…':tr('确认','Confirm')}</button>
      </div>:!pending&&status!=='expired'&&<>
        {workspace.current&&action('save',tr('保存恢复点','Save recovery point'),tr('仅保留当前 Bot 的一个手动恢复点，替换上一次保存。','Replace the saved recovery point for this Bot only.'))}
        {workspace.can_restore&&action('restore',tr('恢复工作目录','Restore workspace'),tr('仅切换此 Bot 的云端文件，不更改对话。','Switch this Bot’s cloud files only. Chat history is unchanged.'))}
        {workspace.current&&action('reset',tr('重置工作目录','Reset workspace'),tr('下次任务使用空目录，当前文件可撤销恢复。','Start with an empty workspace. The current files can be recovered with Undo.'))}
        {workspace.can_undo&&action('undo',tr('撤销上次切换','Undo workspace switch'),tr('回到切换前的文件，之后的修改将丢失。','Revert to the previous files. Later changes will be lost.'))}
        {data.busy?<p>{tr('云任务执行中','Cloud task in progress')}</p>:
          ['sleeping','stopped'].includes(status)?action('wake',tr('唤醒云电脑','Wake cloud computer'),tr('账号下的 Bot 共用此主机，运行时会产生费用。','Bots share this host. Runtime charges may apply.')):
          ['running','ready','active'].includes(status)&&action('sleep',tr('休眠云电脑','Sleep cloud computer'),tr('将备份并暂停整台主机，会中断这台电脑上的所有 Bot 任务和预览。','Back up and suspend this shared host, including all Bot tasks and previews.'))}
      </>}
    </>}
    {message&&<p role="status">{message}</p>}
  </Group>
}

export type Shared={id:string;name:string;avatar:number;team:string;instructions:string;mine:boolean;topic:string;bot?:string;pinned?:boolean|null;scope?:Audience['scope'];revision?:string}
type TeamTurn={id:string;prompt:string;answer:string;status:string;stage?:string;created:string;updates?:Update[];cloud?:boolean;steps?:string[];cards?:string[];approval?:{text:string;call:string}
  app_option?:{provider:string;title:string;native:boolean;multiple:boolean}}
function TeamThread({api,tr,token,share,apps,skills,modifiedEnter,enabled,connectors,refresh,active}:{api:Api;tr:Tr;token:string;share:Shared;apps:string[];skills:TeamData['entries'];modifiedEnter:boolean;enabled:boolean;connectors:NonNullable<TeamData['connectors']>;refresh:()=>Promise<unknown>;active:boolean}){
  const path='/shared/'+share.id+'/messages'
  const steer=useSteer(api)
  const [draft,type]=useState('')
  const [busy,wait]=useState(false)
  const [error,warn]=useState(false)
  const [older,prepend]=useState<{messages:TeamTurn[];more:boolean}>()
  const [provider,setProvider]=useState('')
  const [skill,select]=useState('')
  const [cloud,runCloud]=useState(false)
  const [market,open]=useState<{filter:string;detail:string;title:string;connect?:boolean}>()
  const [file,attach]=useState<{name:string;content:string;truncated:boolean}>()
  const upload=useRef<HTMLInputElement>(null)
  const mic=useRef<OnlineSpeech|null>(null)
  const request=useBotRequest()
  const [phase,voice]=useState('')
  const [speechError,voiceWarning]=useState('')
  const [copied,copyAnswer]=useState('')
  const pick=(id:string)=>{if(market?.connect)type('');open(undefined);setProvider('mine:'+id);void refresh()}
  useEffect(()=>{
    if(!active)voice('')
    return ()=>{mic.current?.cancel();mic.current=null}
  },[active])
  function record(){
    if(mic.current){void mic.current.finish();return}
    warn(false);voiceWarning('');voice('starting')
    const stop=()=>{mic.current?.cancel();mic.current=null;voice('')}
    mic.current=new OnlineSpeech('team-'+share.id,request,text=>{
      stop()
      if(text.trim())type(v=>[v.trimEnd(),text.trim()].filter(Boolean).join(' ').slice(0,cloud?12000:16000))
      else voiceWarning(tr('没听到语音，请重试。','No speech detected. Try again.'))
    },error=>{
      stop()
      voiceWarning(microphoneError(error,tr)||tr('语音识别未完成，请重试。','Transcription failed. Try again.'))
    },voice)
    void mic.current.start()
  }
  async function extract(doc:File){
    const form=new FormData();form.append('file',doc)
    wait(true);warn(false)
    try{attach(await api<{name:string;content:string;truncated:boolean}>('/shared/'+share.id+'/extract','POST',form))}
    catch{warn(true)}finally{wait(false)}
  }
  async function decide(m:TeamTurn,op:'approve'|'cancel'){
    wait(true);warn(false)
    try{await api(path+'/'+m.id+'/'+op+'?call='+encodeURIComponent(m.approval?.call||''),'POST');await thread.mutate()}
    catch{warn(true)}finally{wait(false)}
  }
  const retry=useRef({prompt:'',request:'',provider:'',skill:'',cloud:false})
  const thread=useSWR<{messages:TeamTurn[];more:boolean}>(['team-thread',request,path],()=>api(path),{
    refreshInterval:data=>!active?0:data?.messages.at(-1)?.status==='pending'?1800:15000,shouldRetryOnError:false})
  const last=thread.data?.messages.at(-1)
  const steering=last?.status==='pending'
  const {scroll, onScroll, latest, jumpButton}=useChatScroll(share.id,tr,active&&!thread.error)
  const messages=[...(older?.messages||[]),...(thread.data?.messages||[])]
  async function earlier(){
    wait(true);warn(false)
    try{
      const page=await api<{messages:TeamTurn[];more:boolean}>(path+'?before='+encodeURIComponent(messages[0].created))
      prepend({more:page.more,messages:[...page.messages,...(older?.messages||[])]})
    }catch{warn(true)}finally{wait(false)}
  }
  async function send(){
    const prompt=draft.trim()+(file?'\n[Attachment: '+file.name+']\n'+file.content:'')
    if(!draft.trim()||busy||phase)return
    if(steering){
      if(file||provider||skill||last.approval)return warn(true)
      wait(true);warn(false)
      try{
        await steer(path+'/'+last.id,draft)
        latest()
        type('');await thread.mutate()
      }catch{warn(true);void thread.mutate()}finally{wait(false)}
      return
    }
    if(prompt.length>16000||provider&&(file||!apps.includes(provider))||skill&&!skills.some(e=>e.id===skill))return warn(true)
    wait(true);warn(false)
    try{
      const chosen=provider
      if(retry.current.prompt!==prompt||retry.current.provider!==chosen||retry.current.skill!==skill||retry.current.cloud!==cloud)
        retry.current={prompt,request:crypto.randomUUID(),provider:chosen,skill,cloud}
      await api(path,'POST',{...retry.current,skill:skill||null})
      latest()
      attach(undefined)
      retry.current={prompt:'',request:'',provider:'',skill:'',cloud:false};type('');prepend(undefined);setProvider('');select('')
      await thread.mutate()
    }catch{warn(true)}finally{wait(false)}
  }
  if(thread.error)return <Group><LinkRow label={tr('暂时无法访问，重试','Shared Bot unavailable. Retry')} go={()=>void thread.mutate()}/></Group>
  return <div className={s.conversation}>
    {market&&<Marketplace api={api} token={token} tr={tr} initial={market.filter?market:undefined} pick={pick}
      close={()=>{open(undefined);void refresh()}}>{(category,query)=><AppCatalog api={api} tr={tr} token={token}
        use={pick} category={category} mention={query}/>}</Marketplace>}
    <div className={s.thread} role="log" data-bot-stream ref={scroll} onScroll={onScroll}>
      <div className={shell.timeline}>
      {(older?.more??thread.data?.more)&&<button disabled={busy} onClick={earlier}>{tr('更早的消息','Earlier messages')}</button>}
      {!messages.length&&thread.data&&<div className={s.greeting}><Face index={share.avatar} size={48}/><b>{share.name}</b><p>{share.instructions}</p></div>}
      {messages.map(m=>{
        const attachment=!m.cloud&&/\n\[Attachment: ([^\n]+)\]\n([\s\S]*)$/.exec(m.prompt)
        return <div key={m.id} data-team-turn><div className={shell.question}>{m.cloud?tr('云端 · ','Cloud · ')+m.prompt.replace(/^\/sandbox /,''):
          attachment?m.prompt.slice(0,attachment.index):m.prompt}
          {attachment&&<TextAttachment name={attachment[1]} text={attachment[2]} tr={tr}/>}</div>
        <Updates items={m.updates} tr={tr}/>
        <div className={s.teamAnswer}><Face index={share.avatar} size={26} status={m.status==='pending'?'thinking':m.status}/>
          <div className={shell.markdown}>
            {m.status==='pending'&&<small role="status">{m.approval?tr('等待批准','Waiting for approval'):
              m.stage==='deferred'?tr('等待云电脑空闲','Waiting for cloud capacity'):
              m.cloud?tr('正在云电脑执行','Running in cloud'):m.steps?.includes('app_search')?tr('整理应用结果','Reviewing results'):
              m.steps?.includes('team_search')?tr('检索团队知识','Searching team knowledge'):tr('思考中…','Thinking…')}</small>}
            {m.approval&&<><pre>{m.approval.text}</pre><div className={s.actions}>
              <button disabled={busy} onClick={()=>void decide(m,'cancel')}>{tr('拒绝','Decline')}</button>
              <button disabled={busy} onClick={()=>void decide(m,'approve')}>{tr('允许一次','Allow once')}</button></div></>}
            {m.answer&&<Markdown text={m.answer}/>}
            {m.answer&&m.status==='done'&&<VoiceMemo bot={'team-'+share.id} text={m.answer} tr={tr} blocked={!!phase}/>}
            {m.answer&&m.status==='done'&&<button className={shell.icon}
              aria-label={copied===m.id?tr('已复制回答','Answer copied'):tr('复制回答','Copy answer')}
              title={copied===m.id?tr('已复制回答','Answer copied'):tr('复制回答','Copy answer')}
              onClick={()=>void navigator.clipboard.writeText(m.answer).then(()=>copyAnswer(m.id)).catch(()=>warn(true))}>
              {copied===m.id?<Check size={15}/>:<Copy size={15}/>}</button>}
            {m.app_option&&<button className={shell.taskLink} onClick={()=>{
              const {provider,title,native,multiple}=m.app_option!
              open({filter:title,title,detail:native||multiple?'':provider})
            }}><Plug size={15}/>{m.app_option.title}</button>}
            {m.cards?.map(card=><McpCard key={card} api={api} token={token} tr={tr}
              path={'/team-'+share.id+'/cards/'+card} compose={text=>type(v=>v?v+'\n'+text:text)}/>)}
            {m.status==='failed'&&tr('回复失败，请重试','Reply failed. Please retry.')}
            {m.status==='cancelled'&&tr('已停止','Stopped')}
          </div>
        </div></div>})}
      </div>
    </div>
    <div className={s.jump}>{jumpButton}</div>
    <div className={s.writeBox+' '+shell.composer} data-bot-composer>
    {!steering&&(enabled||cloud)&&<Choice label={tr('执行方式','Run on')} disabled={busy} value={cloud?'cloud':'chat'}
      items={[[ 'chat',tr('对话','Chat')],['cloud',tr('创建者的云电脑','Creator’s cloud computer')]]}
      change={v=>{runCloud(v==='cloud');select('');setProvider('');attach(undefined)}}/>}
    {cloud&&<p>{enabled?tr('本次任务独享临时目录，结束后清理。','Private temporary files are cleared after this task.'):tr('已停用，请切换到对话。','Disabled. Switch to chat.')}</p>}
    {!steering&&!cloud&&(skills.length>0||skill)&&<Choice label="Skill" disabled={busy} value={skill}
      items={[[ '',tr('不使用','None')],...skills.map(e=>[e.id,e.body.slice(0,48)] as [string,string])]} change={select}/>}
    {!steering&&!cloud&&!file&&(apps.length>0||provider)&&<Choice label={tr('本次查询','Search with')} disabled={busy} value={provider}
      items={[[ '',tr('不使用应用','No app')],...apps.map(a=>[a,a==='learn'?'Microsoft Learn · MCP':
        a.startsWith('mine:')?(connectors.find(c=>c.id===a.slice(5))?.title||appTitle(a.slice(5)))+tr(' · 个人',' · Personal'):appTitle(a)+tr(' · 共享',' · Shared')] as [string,string])]} change={setProvider}/>}
    {provider&&<p>{apps.includes(provider)?tr('仅搜索词发送给所选应用，结果交给模型回答。','Only the search terms go to the app. Results go to the model.'):tr('共享已停止，请重新选择。','Sharing stopped. Select again.')}</p>}
    <div className={shell.input}>
      <textarea data-bot-input value={draft} rows={1} maxLength={cloud||steering?12000:16000} placeholder={steering?tr('补充当前任务…','Update current task…'):provider?tr('搜索词','Search terms'):tr('发消息给 ','Message ')+share.name} disabled={busy||cloud&&!enabled}
        onChange={e=>type(e.target.value)} onKeyDown={e=>{if(sendsMessage(e,modifiedEnter)){e.preventDefault();void send()}}}/>
    </div>
    {file&&<button onClick={()=>attach(undefined)}>{file.name} · {file.content.length} {file.truncated&&tr('部分内容','Excerpt')} <X size={14}/></button>}
    {file&&file.content.length+file.name.length+draft.length+16>16000&&<p>{tr('内容过长，请缩短问题或换用较小的文件。','Shorten your message or use a smaller file.')}</p>}
    <div className={shell.toolbar}>
      <div className={shell.composerTools}>
      {!steering&&!cloud&&<>
        <input type="file" hidden ref={upload} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void extract(f)}}/>
        <button className={shell.icon} title={tr('添加附件','Attach file')} disabled={busy||!!provider} onClick={()=>upload.current?.click()}><Paperclip size={17}/></button>
        <button className={shell.icon} title={tr('连接应用','Connect apps')} disabled={busy||!!file} onClick={()=>open({filter:'',detail:'',title:''})}><Plug size={17}/></button>
      </>}
      <span className={s.voice} role={phase?'status':undefined}>{phase==='listening'?tr('聆听中','Listening'):
        phase==='starting'?tr('正在连接麦克风','Connecting microphone'):phase?tr('语音识别中','Transcribing'):''}</span>
      </div>
      <div className={shell.composerControls}>
      {(phase==='starting'||phase==='recognizing')&&<button className={shell.icon} aria-label={tr('取消语音输入','Cancel dictation')} onClick={()=>{
        mic.current?.cancel();mic.current=null;voice('')
      }}><X size={16}/></button>}
      <button className={shell.icon} data-composer-control="dictate" title={tr('语音输入','Voice input')}
        aria-label={phase==='listening'?tr('结束录音','Finish recording'):tr('开始语音输入','Start voice input')} aria-pressed={!!phase}
        disabled={busy||!!phase&&phase!=='listening'} onClick={record}>{phase==='listening'?<Square size={14}/>:<Mic size={17}/>}</button>
      {steering&&<button className={shell.send} aria-label={tr('停止','Stop')} disabled={busy} onClick={()=>void decide(last,'cancel')}><Square size={14}/></button>}
      {(!steering||draft.trim())&&<button data-bot-send className={shell.send} aria-label={steering?tr('补充当前任务','Update current task'):tr('发送','Send')} disabled={busy||!!phase||!draft.trim()||!!provider&&!apps.includes(provider)||cloud&&!enabled||!!last?.approval} onClick={send}><ArrowUp size={18}/></button>}
      </div>
    </div></div>
    {error&&<p role="alert">{tr('请求失败，请重试','Request failed. Try again.')}</p>}
    {speechError&&<p role="alert">{speechError}</p>}
  </div>
}
const appTitle=(id:string)=>({github:'GitHub',slack:'Slack',linear:'Linear',notion:'Notion','google-drive':'Google Drive','google-calendar':'Google Calendar'} as Record<string,string>)[id]||id
type TeamData={
  channels?:{provider:string;available:boolean;connected:boolean;linked:boolean}[]
  usage?:Record<string,{requests:number;tokens:number}>
  connectors?:{id:string;title:string;provider:string}[]
  cloud:boolean;feishu:boolean
  browser?:BrowserState;operations?:Operation[]
  role:string;instructions:string;linked:string[]
  grants:{id:string;mine:boolean;enabled:boolean}[]
  members:{id:string;name:string;role:string}[]
  entries:{id:string;kind:string;body:string;state:string;by:string;mine:boolean}[]
}
function TeamSpace({tr,api,token,share,modifiedEnter}:{tr:Tr;api:Api;token:string;share:Shared;modifiedEnter:boolean}){
  const path='/shared/'+share.id+'/manage'
  const account=useBotRequest()
  const {data,mutate,error}=useSWR<TeamData>(['team-data',account,path],()=>api(path),{refreshInterval:30000})
  const [tab,view]=useState('chat')
  const [draft,type]=useState('')
  const [confirm,set]=useState('')
  const [busy,wait]=useState(false)
  const [failed,warn]=useState(false)
  const [instructions,edit]=useState<string>()
  const admin=data?.role==='owner'||data?.role==='manager'
  const owner=data?.role==='owner'
  async function change(action:string,target='',value=''){
    if(busy)return
    wait(true);warn(false)
    try{
      await api(path,'POST',{action,target,value})
      await mutate()
      set('');if(['suggest','task','skill'].includes(action))type('')
      if(action==='instructions')edit(undefined)
    }catch{warn(true);void mutate()}finally{wait(false)}
  }
  if(error||!data)return <Group><LinkRow label={error?tr('连接失败，重试','Unable to connect. Retry'):tr('加载中…','Loading…')} go={()=>void mutate()}/></Group>
  const roles:Record<string,string>={owner:tr('所有者','Owner'),manager:tr('管理员','Manager'),collaborator:tr('协作者','Collaborator'),blocked:tr('暂停访问','Suspended')}
  const states:Record<string,string>={pending:tr('待审核','Pending'),approved:tr('已发布','Published'),open:tr('待领取','Open'),doing:tr('进行中','In progress'),done:tr('已完成','Done')}
  const knowledge=tab==='knowledge'
  const tools=tab==='tools'
  const entries=data.entries.filter(e=>tools?['skill','mcp'].includes(e.kind):e.kind===(knowledge?'knowledge':'task'))
    .sort((a,b)=>Number(b.state==='pending')-Number(a.state==='pending'))
  const pending=data.entries.filter(e=>e.kind==='knowledge'&&e.state==='pending').length
  const learn=data.entries.some(e=>e.kind==='mcp')
  async function extract(file:File){
    if(file.size>4*1024*1024)return warn(true)
    wait(true);warn(false)
    try{
      const form=new FormData();form.set('file',file)
      const doc=await api<{name:string;content:string;truncated:boolean}>('/shared/'+share.id+'/extract','POST',form)
      type(doc.name+'\n'+doc.content+(doc.truncated?tr('\n[已截断]','\n[Truncated]'):''))
    }catch{warn(true)}finally{wait(false)}
  }
  function action(label:string,op:string,id:string){
    return <button disabled={busy} onClick={()=>void change(op,id)}>{label}</button>
  }
  const tabs=share.scope==='public'?[['chat',tr('对话','Chat')],...(owner?[['members',tr('管理','Manage')]]:[])]:[['chat',tr('对话','Chat')],['knowledge',tr('知识','Knowledge')+(pending?' · '+pending:'')],['tasks',tr('任务','Tasks')],
    ['tools',tr('技能与工具','Skills & tools')],['browser',tr('浏览器','Browser')],['review',tr('审批','Review')],
    ...(admin?[['apps',tr('应用权限','App access')],['members',tr('管理','Manage')]]:[]),
    ...(!owner&&data.channels?.length?[['channels',tr('群聊连接','Channels')]]:[])]
  function switchTab(id:string){
    if(!id||id===tab)return
    view(id);type('');set('');warn(false);void mutate()
  }
  return <>
    <div className={s.teamNav}>
      {tabs.map(([id,label])=><button key={id} aria-pressed={tab===id} disabled={busy} onClick={()=>switchTab(id)}>{label}</button>)}
      <select aria-label={tr('更多','More')} disabled={busy} value={tabs.slice(2).some(([id])=>id===tab)?tab:''} onChange={e=>switchTab(e.target.value)}>
        <option disabled value="">{tr('更多','More')}</option>
        {tabs.slice(2).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
    </div>
    {failed&&<p role="alert">{tr('操作未完成，请检查权限和内容后重试。','Not saved. Check permissions and retry.')}</p>}
    <div className={s.talk} hidden={tab!=='chat'}><TeamThread api={api} tr={tr} token={token} modifiedEnter={modifiedEnter} share={{...share,instructions:data.instructions}}
      enabled={data.cloud} skills={data.entries.filter(e=>e.kind==='skill'&&e.state!=='pending')}
      refresh={mutate} active={tab==='chat'} connectors={data.connectors||[]}
      apps={[...data.linked.map(a=>'mine:'+a),...(data.connectors||[]).map(c=>'mine:'+c.id),...(learn?['learn']:[]),...data.grants.filter(g=>g.enabled).map(g=>g.id)]}/></div>
    {tab==='browser'&&<TeamBrowser api={api} tr={tr} id={share.id} browser={data.browser} owner={owner} members={data.members} refresh={mutate}/>}
    {tab==='review'&&<TeamReview api={api} tr={tr} id={share.id} ops={data.operations||[]} refresh={mutate}
      notion={data.grants.some(g=>g.id==='notion'&&g.enabled)}/>}
    {(knowledge||tools||tab==='tasks')&&<Group name={roles[data.role]}>
      {tools&&admin&&!learn&&<LinkRow label="Microsoft Learn · MCP" detail={tr('启用公开文档搜索','Enable public docs search')} go={()=>change('learn','','approved')}/>}
      <textarea className={s.entry} maxLength={knowledge?32200:12000} value={draft} disabled={busy} onChange={e=>type(e.target.value)}
        placeholder={tools?tr('技能名称和操作说明','Skill name and instructions'):knowledge?tr('添加团队知识','Add team knowledge'):tr('任务内容','Task description')}/>
      <div className={s.actions}>
        {knowledge&&<label className={s.textFile}>{tr('导入文档 · 4 MB','Import file · 4 MB')}<input type="file" disabled={busy} accept=".txt,.md,.csv,.pdf,.docx,.xlsx,.pptx" hidden
          onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void extract(file)}}/></label>}
        {tools&&<label className={s.textFile}>{tr('导入 SKILL.md','Import SKILL.md')}<input type="file" accept=".md" disabled={busy} hidden
          onChange={async e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(!f)return
            if(f.size>48000)return warn(true);const v=await f.text();if(v.length>12000)return warn(true);type(v)}}/></label>}
        <button disabled={busy||!draft.trim()} onClick={()=>change(tools?'skill':knowledge?'suggest':'task','',draft)}>
          {tools&&admin?tr('发布技能','Publish skill'):knowledge||tools?admin?tr('发布知识','Publish'):tr('提交审核','Submit for review'):tr('新建任务','Create task')}</button>
      </div>
      {entries.map((e,i)=><div className={s.note} key={e.id}>
        {knowledge&&(i===0||entries[i-1].state!==e.state)&&<b>{e.state==='pending'?tr('待审核','To review'):tr('最近学到','Recently learned')}</b>}
        <small>{e.kind==='mcp'?'MCP · ':''}{e.state==='managers'?tr('仅管理员','Managers only'):states[e.state]} · {e.by}</small><div>{e.body}</div>
        <div className={s.actions}>
          {admin&&tools&&e.state!=='pending'&&<button disabled={busy} onClick={()=>change('scope',e.id,e.state==='approved'?'managers':'approved')}>
            {e.state==='approved'?tr('仅管理员','Managers only'):tr('全员可用','All members')}</button>}
          {(admin||e.mine&&e.state==='pending')&&(confirm===e.id?action(tr('确认删除','Confirm deletion'),'delete',e.id):
            <button onClick={()=>set(e.id)}>{tr('删除','Delete')}</button>)}
          {admin&&e.state==='pending'&&<>{action(tr('拒绝','Reject'),'reject',e.id)}{action(tr('通过','Approve'),'approve',e.id)}</>}
          {e.state==='open'&&action(tr('领取','Take task'),'take',e.id)}
          {(admin||e.mine)&&e.state==='doing'&&action(tr('完成','Complete'),'done',e.id)}
          {(admin||e.mine)&&e.state==='done'&&action(tr('重新打开','Reopen'),'reopen',e.id)}
        </div>
      </div>)}
    </Group>}
    {tab==='apps'&&<Group name={tr('共享应用 · 只读查询','Shared apps · Read only')}>
      {!data.grants.length&&!data.linked.length&&<p>{admin?tr('暂无可共享的连接','No eligible connections'):tr('暂无共享应用','No shared apps')}</p>}
      {data.grants.map(g=><div key={g.id} className={s.actions}><span>{appTitle(g.id)} · {g.enabled?tr('已共享','Shared'):tr('已失效','Expired')}</span>
        {(owner||g.mine)&&action(tr('停止共享','Stop sharing'),'revoke',g.id)}</div>)}
      {admin&&data.linked.filter(id=>['github','slack','notion','linear','google-drive','google-calendar'].includes(id)&&!data.grants.some(g=>g.id===id)).map(id=>confirm===id?<div key={id}>
        <p>{tr('所有当前和未来的团队成员都能以你的账号查询 ','All current and future members can search as you on ')}{appTitle(id)}
          {id==='github'?tr('（仅公开 Issue 和 PR）。',' (public issues and PRs only).'):tr('，包括该连接能读取的内部数据。',' including internal data available to this connection.')}</p>
        <div className={s.actions}><button onClick={()=>set('')}>{tr('取消','Cancel')}</button>{action(tr('确认共享','Confirm sharing'),'grant',id)}</div>
      </div>:<LinkRow key={id} label={appTitle(id)} detail={tr('共享此连接','Share connection')} go={()=>set(id)}/>)}
    </Group>}
    {share.scope!=='public'&&owner&&tab==='members'&&<TeamChannels tr={tr} api={api} share={share} data={data} refresh={mutate}/>}
    {share.scope!=='public'&&(owner&&tab==='members'||!owner&&tab==='channels')&&data.channels?.map(c=>
      <Channel key={c.provider} tr={tr} api={api} share={share} item={c} refresh={mutate}/>)}
    {admin&&tab==='members'&&<Group name={roles[data.role]}>
      <textarea value={instructions??data.instructions} aria-label={tr('团队指令','Team instructions')} className={s.entry}
        onChange={e=>edit(e.target.value)} maxLength={4000}/>
      <div className={s.actions}><button disabled={busy||!instructions?.trim()} onClick={()=>change('instructions','',instructions)}>{tr('保存指令','Save instructions')}</button></div>
      {data.members.map(m=>owner&&m.role!=='owner'?<Choice key={m.id} label={m.name} value={m.role} disabled={busy}
        detail={data.usage?.[m.id]&&data.usage[m.id].requests+tr(' 条对话 · ',' messages · ')+data.usage[m.id].tokens+' tokens'}
        items={['collaborator','manager','blocked'].map(r=>[r,roles[r]])} change={role=>void change('role',m.id,role)}/>:
        <Row key={m.id} label={m.name}>{roles[m.role]}</Row>)}
    </Group>}
  </>
}
function Channel({api,tr,share,item,refresh}:{api:Api;tr:Tr;share:Shared;item:NonNullable<TeamData['channels']>[number];refresh:()=>Promise<unknown>}){
  const [command,show]=useState(''),[busy,wait]=useState(false),[error,warn]=useState(false)
  useEffect(()=>{
    if(item.linked)show('')
    if(!command)return
    const timer=setTimeout(()=>show(''),600000)
    return ()=>clearTimeout(timer)
  },[command,item.linked])
  async function change(action:string){
    wait(true);warn(false)
    try{
      const r=await api<{command?:string}>('/shared/'+share.id+'/channels/'+item.provider+'/'+action,'POST')
      show(r.command||'');await refresh()
    }catch{warn(true)}finally{wait(false)}
  }
  const connected=item.linked||share.mine&&item.connected
  return <Group><Row label={item.provider==='slack'?'Slack':'Microsoft Teams'}>
    {item.available||connected?<button disabled={busy} onClick={()=>void change(connected?'unlink':'link')}>
      {connected?(share.mine?tr('断开群聊','Disconnect channel'):tr('解除绑定','Unlink')):tr('连接','Connect')}</button>:
      <small>{tr('服务暂未启用','Not configured')}</small>}
  </Row>
    {command&&<><p>{tr('在目标频道发送，10 分钟内有效。Bot 会自动回复到该频道，群内可见回复和引用的团队知识。',
      'Send in the channel within 10 minutes. Replies and referenced team knowledge will be visible in that channel.')}</p>
      <code style={{overflowWrap:'anywhere'}}>{command}</code></>}
    {error&&<p role="alert">{tr('连接操作失败','Connection failed')}</p>}
  </Group>
}
function TeamChannels({api,tr,share,data,refresh}:{api:Api;tr:Tr;share:Shared;data:TeamData;refresh:()=>Promise<unknown>}){
  const [command,show]=useState('')
  const [notice,tell]=useState('')
  const [busy,wait]=useState(false)
  useEffect(()=>{
    if(!command)return
    const timer=setTimeout(()=>show(''),600000)
    return ()=>clearTimeout(timer)
  },[command])
  async function change(action:string){
    if(busy)return
    wait(true);tell('')
    try{
      const r=await api<{command?:string}>('/shared/'+share.id+'/options','POST',{action})
      if(action==='link'||action==='unlink')show(r.command||'')
      await refresh()
    }catch{tell(action==='enable'?tr('无法启用，请检查你的云电脑是否可用。','Check that your cloud computer is available.'):tr('操作失败，请重试','Request failed. Retry.'))}
    finally{wait(false)}
  }
  return <Group name={tr('团队访问','Team access')}>
    <Toggle label={tr('使用我的云电脑','Use my cloud computer')} value={!!data.cloud} change={on=>void change(on?'enable':'disable')}>
      <small className={s.effective}>{tr('使用你的云电脑。每个任务独立运行，临时文件不共享。','Uses your cloud computer. Each task has private temporary files.')}</small>
    </Toggle>
    <div className={s.actions}><span>{data.feishu?tr('飞书群已连接','Feishu group connected'):tr('飞书群','Feishu group')}</span>
      {data.feishu?<button disabled={busy} onClick={()=>change('unlink')}>{tr('断开','Disconnect')}</button>:
        <button disabled={busy} onClick={()=>change('link')}>{command?tr('重新生成','Regenerate'):tr('连接群聊','Connect group')}</button>}</div>
    {command&&!data.feishu&&<>
      <p>{tr('用已绑定的飞书账号在目标群 @WTT 并发送此指令，10 分钟有效。','Mention WTT with this command in the group from your linked Feishu account within 10 minutes.')}</p>
      <div className={s.actions}><code style={{overflowWrap:'anywhere'}}>{command}</code>
        <button onClick={()=>navigator.clipboard.writeText(command).then(()=>tell(tr('已复制','Copied')),()=>tell(tr('请手动复制','Copy manually')))}><Copy size={16}/></button>
        <button disabled={busy} onClick={()=>change('unlink')}>{tr('取消','Cancel')}</button></div>
    </>}
    {(data.feishu||command)&&<p>{tr('成员用 @WTT /bot 提问，群内所有人都能看到回复和引用的团队知识。','Members can ask via @WTT /bot. Replies and referenced team knowledge are visible to the entire group.')}</p>}
    {notice&&<p role="status">{notice}</p>}
  </Group>
}

const onlyMe:Audience={scope:'private',topic:'',users:[]}
const audienceBody=(a:Audience)=>({...a,topic:a.topic||null})
const readyAudience=(a:Audience)=>a.scope!=='selected'||!!a.topic||a.users.length>0
function AudiencePicker({tr,options,value,change,disabled}:{tr:Tr;options:Target[];value:Audience;change:(v:Audience)=>void;disabled:boolean}){
  const [raw,type]=useState(value.users.join(', '))
  const parse=(input:string)=>Array.from(new Set(input.split(/[\s,;，；]+/).filter(Boolean)))
  return <>
    <Choice label={tr('共享范围','Who can use this Bot')} disabled={disabled} value={value.scope}
      items={[[ 'private',tr('仅自己','Only me')],['selected',tr('指定用户或团队','Selected users or team')],['public',tr('所有用户','Everyone')]]}
      change={scope=>change({...onlyMe,scope,users:scope==='selected'?parse(raw):[]})}/>
    {value.scope==='selected'&&<>
      <Choice label={tr('团队','Team')} disabled={disabled} value={value.topic}
        items={[[ '',tr('不选团队','No team')],...options.map(t=>[t.id,t.name] as [string,string])]}
        change={topic=>change({...value,topic})}/>
      <textarea rows={2} className={s.entry} aria-label={tr('指定用户','Selected users')} disabled={disabled} value={raw}
        placeholder={tr('邮箱、手机号或 WTT 用户 ID，多个用逗号分隔','Emails, phone numbers or WTT user IDs, separated by commas')}
        onChange={e=>{type(e.target.value);change({...value,users:parse(e.target.value)})}}/>
    </>}
    {value.scope==='public'&&<p>{tr('所有 WTT 用户可查看名称和指令并进行问答。不共享应用、私聊或云电脑。','All WTT users can see the name and instructions and ask questions. Apps, private chats and computers stay private.')}</p>}
  </>
}

function EditAudience({api,tr,item,options,done}:{api:Api;tr:Tr;item:Shared;options:Target[];done:(saved:boolean)=>void}){
  const [audience,set]=useState<Audience>()
  const [busy,wait]=useState(false)
  const [error,warn]=useState('')
  useEffect(()=>{
    let live=true
    api<{recipients?:string[]}>('/shared/'+item.id+'/manage').then(data=>{
      if(live)set({scope:item.scope||'selected',topic:item.topic,users:data.recipients||[]})
    }).catch(()=>warn(tr('加载失败','Could not load recipients')))
    return ()=>{live=false}
  },[api,item.id,item.scope,item.topic,tr])
  async function save(){
    if(!audience||busy)return
    wait(true);warn('')
    try{
      await api('/shared/'+item.id+'/audience','PUT',{...audienceBody(audience),revision:item.revision||''})
      done(true)
    }catch(e){warn(e instanceof Error?e.message:tr('请核对账号和共享范围','Check accounts and audience'))}finally{wait(false)}
  }
  return <Group name={tr('更改共享范围','Change access')}>
    {audience&&<AudiencePicker tr={tr} options={options} value={audience} change={set} disabled={busy}/>}
    <p>{tr('修改范围会重置管理角色和群聊连接，保留个人对话。改为仅自己还会关闭共享应用、云电脑和浏览器。已有团队资料不能直接公开。','Changing access resets managers and channel links but keeps chats. Only me also disables shared apps, cloud and browser access. Existing team resources cannot be published publicly.')}</p>
    <div className={s.actions}><button disabled={busy} onClick={()=>done(false)}>{tr('取消','Cancel')}</button>
      <button disabled={busy||!audience||!readyAudience(audience)} onClick={save}>{tr('保存范围','Save access')}</button></div>
    {error&&<p role="alert">{error}</p>}
  </Group>
}

type DraftBot={id:string;name:string;avatar:number;model:string;instructions:string;revision:string}
function TeamEditor({api,tr,original,options,done,invite}:{api:Api;tr:Tr;original?:DraftBot;options:{id:string;name:string}[];done:(key?:string)=>void;invite:()=>void}){
  const [bot,set]=useState<DraftBot>(()=>original||{id:crypto.randomUUID(),name:'',model:'flash',instructions:'',avatar:0,revision:''})
  const [audience,choose]=useState(onlyMe)
  const [busy,wait]=useState(false)
  const [error,warn]=useState(false)
  const [confirm,ask]=useState(false)
  async function submit(action:'save'|'publish'|'delete'){
    if(busy)return
    wait(true);warn(false)
    try{
      if(action==='delete'){
        await api('/team-drafts/'+bot.id+'?revision='+encodeURIComponent(bot.revision),'DELETE')
        done()
      }else{
        const result=await api<{id:string}>('/team-drafts','PUT',{...bot,name:bot.name.trim(),...action==='publish'?audienceBody(audience):{}})
        done(action==='publish'?result.id:undefined)
      }
    }catch{warn(true)}finally{wait(false)}
  }
  return <Group name={tr('共享 Bot','Shared Bot')}>
    <Row label={<Face index={bot.avatar} size={40}/>}>
      <input className={s.entry} aria-label={tr('名称','Name')} maxLength={60} value={bot.name} placeholder={tr('名称','Name')} onChange={e=>set({...bot,name:e.target.value})}/>
    </Row>
    <FacePicker tr={tr} value={bot.avatar} onChange={avatar=>set({...bot,avatar})}/>
    <Choice label={tr('模型','Model')} value={bot.model} change={model=>set({...bot,model})} items={[[ 'flash','DeepSeek Flash'],['pro','DeepSeek Pro']]}/>
    <textarea className={s.entry} rows={5} maxLength={4000} placeholder={tr('这个 Bot 擅长什么？','What does this Bot do?')} value={bot.instructions} onChange={e=>set({...bot,instructions:e.target.value})}/>
    <AudiencePicker options={options} tr={tr} value={audience} change={choose} disabled={busy}/>
    {audience.scope==='selected'&&!options.length&&<LinkRow label={tr('新建私有团队','New private team')} go={invite}/>}
    <div className={s.actions}>
      {original&&<button disabled={busy} onClick={()=>confirm?submit('delete'):ask(true)}>{confirm?tr('确认删除','Confirm deletion'):tr('删除草稿','Delete draft')}</button>}
      <button disabled={busy||!bot.name.trim()} onClick={()=>submit('save')}>{tr('保存草稿','Save draft')}</button>
      <button disabled={busy||!readyAudience(audience)||!bot.name.trim()||!bot.instructions.trim()} onClick={()=>submit('publish')}>{tr('发布','Publish')}</button>
    </div>
    {error&&<p role="alert">{tr('未保存，请检查团队权限或草稿是否已在其他设备更新。','Not saved. Check team access or changes made on another device.')}</p>}
  </Group>
}
type TeamViewProps=Pick<Props,'api'|'token'|'tr'|'bots'> & {
  initial:string;selected?:string;toggle:ReactNode;modifiedEnter:boolean
  pins:string[];pin:(id:string)=>void;visit:(key?:string)=>void;back:()=>void;invite:(topic?:string)=>void
}

export function TeamView({api,tr,token,bots,initial,selected,toggle,pins,pin,invite,visit,back,modifiedEnter}:TeamViewProps){
  const account=useBotRequest()
  const catalog=useSWR<Shared[]>(['shared',account],()=>api('/shared'))
  const editing=initial==='publish'
  const [changing,changeAccess]=useState(false)
  const creating=initial==='create'||initial.startsWith('draft:')
  const drafts=useSWR<DraftBot[]>(!initial||creating?['team-drafts',token]:null,()=>api('/team-drafts'),{refreshInterval:45000})
  const original=drafts.data?.find(x=>'draft:'+x.id===initial)
  const teams=useSWR<{teams:{id:string;name:string;private:boolean}[]}>(editing||creating||changing?['bot-invites',token]:null,()=>api('/invitations'))
  const options=teams.data?.teams.filter(t=>t.private)||[]
  const [source,select]=useState(selected||'')
  const [audience,choose]=useState(onlyMe)
  const [instructions,type]=useState('')
  const [confirm,ask]=useState(false)
  const [notice,tell]=useState('')
  const [busy,wait]=useState(false)
  const [filter,search]=useState('')
  const [scope,narrow]=useState('all')
  const visibleDrafts=scope==='added'?[]:drafts.data?.filter(x=>x.name.toLowerCase().includes(filter.trim().toLowerCase()))
  const current=catalog.data?.find(x=>x.id===initial)
  const added=pins.includes(initial)
  const id=source||bots[0]?.id
  const exists=catalog.data?.find(x=>x.topic===audience.topic&&x.bot===id)
  const list=catalog.data?.filter(x=>(scope==='all'||(scope==='mine'?x.mine:pins.includes(x.id)))&&
    [x.name,x.team,x.instructions].some(v=>(v||'').toLowerCase().includes(filter.trim().toLowerCase())))
  async function publish(){
    if(busy||!readyAudience(audience)||!id||!instructions.trim()||exists)return
    wait(true);tell('')
    try{
      const result=await api<{id:string}>('/shared','POST',{bot:id,...audienceBody(audience),instructions})
      await catalog.mutate()
      if(!pins.includes(result.id))pin(result.id)
      visit(result.id)
    }catch{tell(tr('发布失败，请重试','Could not publish. Try again.'))}finally{wait(false)}
  }
  async function revoke(){
    if(!current?.mine||busy||!confirm)return
    wait(true);tell('')
    try{
      await api('/shared/'+current.id+'/revoke','POST',{})
      await catalog.mutate(rows=>rows?.filter(row=>row.id!==current.id))
      visit()
    }catch{tell(tr('未能停止共享','Could not stop sharing'))}finally{wait(false)}
  }
  async function copy(){
    try{
      const url=new URL('/bot',location.origin)
      url.searchParams.set('team_bot',initial)
      await navigator.clipboard.writeText(url.href)
      tell(tr('链接已复制，访问范围不变','Link copied. Access is unchanged.'))
    }catch{tell(tr('未能复制链接','Could not copy link'))}
  }
  const publishLabel=tr('共享现有 Bot','Share existing Bot')
  const addLabel=added?tr('从侧栏移除','Remove from sidebar'):tr('添加到侧栏','Add to sidebar')
  const browse=tr('浏览共享 Bot','Browse Shared Bots')
  return <>
    <header>
      {toggle}
      <button className={shell.icon} disabled={busy} aria-label={tr('返回','Back')} onClick={()=>initial?visit():back()}><ArrowLeft/></button>
      {current?<div className={s.teamTitle}>
        <Face index={current.avatar} size={30} ambient/><span><b>{current.name}</b><small>{audienceName(current,tr)} · {tr('私聊','Private chat')}</small></span>
      </div>:<strong>{creating?tr('编辑共享 Bot','Edit Shared Bot'):editing?publishLabel:browse}</strong>}
      {current&&<><button className={shell.icon} title={addLabel} aria-label={addLabel} aria-pressed={added} onClick={()=>pin(initial)}>{added?<Check/>:<Plus/>}</button>
        <ActionMenu label={tr('分享','Share')} trigger={<Share2/>}>{close=><>
          <button disabled={!current.mine} onClick={()=>{close();changeAccess(true)}}><LockKeyhole size={15}/>{current.mine?tr('更改共享范围','Change access'):audienceName(current,tr)}</button>
          <button onClick={()=>{close();void copy()}}><Copy size={15}/>{tr('复制链接','Copy link')}</button>
          {current.mine&&current.topic&&<button onClick={()=>{close();invite(current.topic)}}><Users size={15}/>{tr('邀请队友','Invite teammates')}</button>}
          {current.mine&&<button onClick={()=>{close();ask(true)}}><X size={15}/>{tr('停止共享','Stop sharing')}</button>}
        </>}</ActionMenu></>}
    </header>
    <div className={s.teamBody}>
      {notice&&<div className={s.actions} role="status"><span>{notice}</span><button aria-label={tr('关闭','Close')} onClick={()=>tell('')}><X size={14}/></button></div>}
      {confirm&&current?.mine&&<div className={s.actions}>
        <span>{tr('停止共享将删除所有人的共享 Bot 对话，无法撤销。','Stopping sharing permanently deletes every member’s chats with this Shared Bot.')}</span>
        <button disabled={busy} onClick={()=>ask(false)}>{tr('取消','Cancel')}</button>
        <button disabled={busy} onClick={revoke}>{tr('确认删除对话并停止共享','Delete chats and stop sharing')}</button>
      </div>}
      {catalog.error||teams.error||creating&&drafts.error?<LinkRow label={tr('加载失败，重试','Failed to load. Retry')} go={()=>{void catalog.mutate();if(editing||creating)void teams.mutate();if(creating)void drafts.mutate()}}/>:
        !catalog.data||(editing||creating)&&!teams.data||creating&&!drafts.data?<p role="status">{tr('加载中…','Loading…')}</p>:
        creating?(original||initial==='create'?<TeamEditor tr={tr} api={api} options={options} original={original} invite={()=>invite()}
          done={key=>{void drafts.mutate();void catalog.mutate();visit(key)}}/>:<LinkRow label={tr('草稿不可用，返回目录','Draft unavailable. Browse Shared Bots')} go={()=>visit()}/>):
        editing?<Group name={publishLabel}>
          {bots.length?<><Choice label="Bot" value={id} disabled={busy} change={select} items={bots.map(x=>[x.id,x.name])}/>
            <AudiencePicker tr={tr} options={options} value={audience} change={choose} disabled={busy}/>
            {exists?<LinkRow label={tr('已共享，查看共享 Bot','Already shared. Open Shared Bot')} go={()=>visit(exists.id)}/>:<>
              <p>{tr('成员可见名称、头像、模型和以下指令。私人对话、记忆、保险库和设备不会共享。','Members see the name, avatar, model and instructions below. Personal chats, memory, vault and devices stay private.')}</p>
              <textarea className={s.entry} maxLength={4000} placeholder={tr('这个 Bot 擅长什么？','What does this Bot do?')} value={instructions} onChange={e=>type(e.target.value)}/>
              <div className={s.actions}><button disabled={busy||!instructions.trim()||!readyAudience(audience)} onClick={publish}>{tr('发布','Publish')}</button></div>
            </>}
          </>:!bots.length?<p>{tr('请先创建一个 Bot','Create a Bot first')}</p>:<LinkRow label={tr('新建私有团队','New private team')} go={()=>invite()}/>}
        </Group>:current?.mine&&changing?<EditAudience api={api} tr={tr} item={current} options={options} done={saved=>{
          if(saved)void catalog.mutate();changeAccess(false)
        }}/>:current?<TeamSpace api={api} tr={tr} token={token} share={current} modifiedEnter={modifiedEnter}/>:
        initial?<LinkRow label={tr('无权访问或已停止共享，返回目录','No access or no longer shared. Browse Shared Bots')} go={()=>visit()}/>:
        <>
          <div className={s.directoryBar}>
            <label><Search size={16}/><input type="search" placeholder={tr('搜索 Bot、团队或职责','Search Bots, teams or tasks')} value={filter} onChange={e=>search(e.target.value)}/></label>
            <button onClick={()=>visit('create')}><Plus size={16}/>{tr('新建共享 Bot','New Shared Bot')}</button>
          </div>
          <div className={s.teamNav}>
            {[['all',tr('全部','All')],['added',tr('已添加','Added')],['mine',tr('我共享的','Shared by me')]].map(([k,label])=>
              <button key={k} aria-pressed={scope===k} onClick={()=>narrow(k)}>{label}</button>)}
            <button onClick={()=>visit('publish')}>{publishLabel}</button>
            <button onClick={()=>invite()}>{tr('邀请队友','Invite teammates')}</button>
          </div>
          {visibleDrafts?.map(x=>
            <LinkRow key={x.id} label={<><Face index={x.avatar} size={26}/> {x.name}</>} detail={tr('草稿','Draft')} go={()=>visit('draft:'+x.id)}/>)}
          {!list?.length&&!visibleDrafts?.length&&<p role="status">{filter.trim()||scope!=='all'?tr('没有匹配的 Bot','No matching Bots'):tr('暂无共享 Bot','No Shared Bots yet')}</p>}
          {list?.map(item=><div className={s.teamItem} key={item.id}>
            <button onClick={()=>visit(item.id)}><Face index={item.avatar} size={36}/><span><b>{item.name}</b>
              <small>{audienceName(item,tr)}{item.mine?tr(' · 所有者',' · Owner'):''}</small><span>{item.instructions}</span></span></button>
            <button aria-pressed={pins.includes(item.id)} onClick={()=>pin(item.id)}>{pins.includes(item.id)?tr('移除','Remove'):tr('添加','Add')}</button>
          </div>)}
        </>}
    </div>
  </>
}

function toolGroups(tr:Tr){
  return [['read',tr('文件读取与搜索','Read and search')],['write',tr('文件写入与合并','Write and merge')],
    ['command',tr('Shell 与后台进程','Shell and jobs')],['remote','SSH'],['agent',tr('本机执行工具','Local tools')],['mcp','MCP']]
}
type Device={device:string;platform:string;seen:string;version:number;rules:Record<string,string>;label?:string;label_version?:number}
function computerName(device:Device){
  const platform=({darwin:'Mac',win32:'Windows',linux:'Linux'} as Record<string,string>)[device.platform]
  return platform+' · '+device.device.slice(0,8)
}
function DeviceRules({bot,api,token,tr}:Props){
  const [local,setLocal]=useState('')
  const [selected,pick]=useState('')
  const [editing,edit]=useState<{device:string;version:number;label:string}>()
  const [nameError,report]=useState('')
  const [busy,wait]=useState(false)
  const [error,warn]=useState(false)
  const path='/'+bot?.id+'/device-rules'
  const {data,mutate,error:failed}=useSWR<Device[]>(bot?['device-rules',token,path]:null,()=>api(path))
  useEffect(()=>{
    const bridge=getBotBridge()
    void bridge?.botDevice?.().then(async device=>{
      if(!device)return
      setLocal(device)
      await api('/devices/register','POST',{device,platform:bridge.platform})
      await mutate()
    }).catch(()=>warn(true))
  },[api,mutate])
  const device=data?.find(x=>x.device===(selected||local))||data?.[0]
  async function rename(){
    if(busy||!editing||editing.device!==device?.device)return
    wait(true);report('')
    try{
      await api('/devices/name','POST',editing)
      edit(undefined)
      await mutate()
    }catch(e){
      const message=e instanceof Error?e.message:''
      if(message==='Refresh computer names'){
        edit(undefined)
        report(tr('名称已更改，请重新编辑。','Name changed. Please edit again.'))
        await mutate()
      }else report(message==='Computer name in use'?tr('该名称已被使用','This name is taken')
        :message==='Invalid computer name'?tr('请使用文字、数字、空格或短横线','Use letters, numbers, spaces or hyphens')
        :tr('无法保存名称，请重试','Could not save the name. Try again.'))
    }finally{wait(false)}
  }
  async function apply(group:string,rule:string){
    if(busy||!device)return
    wait(true);warn(false)
    try{await api(path,'POST',{group,rule,device:device.device,version:device.version})}
    catch{warn(true)}finally{await mutate();wait(false)}
  }
  return <Group name={bot?.name+tr(' · 跨设备权限',' · Device permissions')}>
    {device&&!failed?<><Choice label={tr('设备','Device')} disabled={busy} value={device.device} change={v=>{pick(v);edit(undefined);report('')}}
      detail={new Date(device.seen).toLocaleString()} items={data!.map(x=>[x.device,(x.label||computerName(x))+(x.device===local?tr('（本机）',' (here)'):'')])}/>
      {editing&&editing.device===device.device?<><Row label={tr('电脑名称','Computer name')}>
        <input className={s.code} aria-label={tr('电脑名称','Computer name')} disabled={busy} autoFocus maxLength={32}
          value={editing.label} placeholder={computerName(device)} onChange={e=>edit({...editing,label:e.target.value})}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void rename()}}}/>
      </Row><div className={s.actions}>
        <button disabled={busy} onClick={()=>{edit(undefined);report('')}}>{tr('取消','Cancel')}</button>
        <button disabled={busy} onClick={()=>void rename()}>{tr('保存','Save')}</button>
      </div></>:<LinkRow label={tr('重命名电脑','Rename computer')} detail={computerName(device)}
        go={()=>{if(!busy){report('');pick(device.device);edit({device:device.device,label:device.label||'',version:device.label_version||0})}}}/>}
      {nameError&&<p role="alert">{nameError}</p>}
      {toolGroups(tr).map(([key,label])=><Choice key={key} label={label} value={device.rules[key]||'inherit'} disabled={busy}
        change={v=>void apply(key,v)} items={[[ 'inherit',tr('遵循本机','Use local rules')],['ask',tr('始终询问','Always ask')],['deny',tr('禁止','Block')]]}/>)}
      <p>{tr('新工具调用使用更严格的规则。已启动的任务不会被终止。','New tool calls use the stricter rule. Running processes are not stopped.')}</p></>:
      <LinkRow label={tr('刷新设备','Refresh devices')} go={()=>void mutate()}/>}
    {error&&<p role="alert">{tr('未保存，已刷新规则','Not saved. Rules refreshed.')}</p>}
  </Group>
}
function ToolRules({bot,tr,ask}:{bot:Profile;tr:Tr;ask:boolean}){
  const get=getBotBridge()?.botRules
  const [policy,setPolicy]=useState<Record<string,string>>()
  const [error,warn]=useState(false)
  const [busy,save]=useState(false)
  useEffect(()=>{
    let live=true
    void get?.(bot.id).then(r=>{if(live)setPolicy(r)}).catch(()=>{if(live)warn(true)})
    return ()=>{live=false}
  },[bot.id,get])
  async function change(group:string,rule:string){
    if(!get||busy)return
    warn(false);save(true)
    try{setPolicy(await get(bot.id,group,rule))}catch{warn(true)}
    finally{save(false)}
  }
  if(!get)return null
  return <Group name={bot.name+tr(' · 本机工具例外',' · Local tool exceptions')}>
    {policy&&toolGroups(tr).map(([key,label])=><Choice key={key} label={label} disabled={busy} value={policy[key]||'inherit'}
      detail={!policy[key]||policy[key]==='inherit'?(ask?tr('当前询问','Currently ask'):tr('当前允许','Currently allow')):undefined}
      items={([['inherit',tr('跟随本机执行','Use local mode')],['ask',tr('始终询问','Always ask')],
        ['deny',tr('禁止','Block')],...(key==='read'?[['allow',tr('无需询问','Allow reads')]]:[])] as [string,string][])}
      change={value=>void change(key,value)}/>)}
    {error&&<p role="alert">{tr('规则未更新','Rules not updated')}</p>}
  </Group>
}

export default function BotSettings(props:Props){
  const {tr,start,close,user,email,paid,access,ask,bot,panel,account}=props
  const dialog=useRef<HTMLDialogElement>(null)
  const content=useRef<HTMLDivElement>(null)
  const [page,set]=useState(start)
  const detailTitles:Partial<Record<SettingsPage,string>>={
    profile:tr('管理账户','Manage account'),membership:tr('会员与订阅','Membership'),
    notifications:tr('通知','Notifications'),privacy:tr('隐私','Privacy'),
    ilink:tr('微信','WeChat'),feishu:tr('飞书','Feishu'),
  }
  const sections=[
    ['general',tr('通用','General'),Settings],['account',tr('账户','Account'),UserRound],
    ['usage',tr('用量','Usage'),ChartNoAxesColumn],['bot','Bot',Bot],
    ['devices',tr('电脑','Computer'),Monitor],
    ['permissions',tr('权限','Permissions'),ShieldCheck],['vault',tr('保险库','Vault'),Vault],
    ['invite',tr('邀请队友','Invite teammates'),Users],
    ['shared',tr('共享 Bot','Shared Bots'),Bot],
  ] as const
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useEffect(()=>set(start),[start])
  useEffect(()=>{
    content.current?.scrollTo(0,0)
    dialog.current?.querySelector('nav [aria-current]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[page,props.detail])
  return <dialog ref={dialog} className={s.dialog} aria-label={tr('WTT Bot 设置','WTT Bot settings')}
    onCancel={e=>{e.preventDefault();if(props.detail)props.back();else close()}} onKeyDown={e=>e.stopPropagation()}
    onClick={e=>{if(e.target===dialog.current)close()}}>
    <div className={s.layout}>
      <nav aria-label={tr('设置分区','Settings sections')}>
        {sections.map(([id,title,Icon])=><button type="button" key={id} aria-current={page===id?'page':undefined}
          onClick={()=>{props.back();set(id)}}><Icon size={17}/>{title}</button>)}
      </nav>
      <div className={s.content} ref={content} tabIndex={0} role="region"
        aria-label={props.detail?detailTitles[props.detail]:sections.find(item=>item[0]===page)?.[1]}>
        {props.detail?<div className={s.detail}>
          <h2><button type="button" onClick={props.back} aria-label={tr('返回','Back')} title={tr('返回','Back')}><ArrowLeft size={18}/></button>
            {detailTitles[props.detail]}</h2>
          {props.accountContent}
        </div>:<>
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
          {bot&&props.computer}
          {bot&&<Group name={tr('当前 Bot','Current Bot')}>
            <LinkRow label={<><Face index={bot.avatar} size={28}/>{bot.name}</>} detail={'DeepSeek '+(bot.model==='pro'?'Pro':'Flash')} go={()=>panel('settings')}/>
            <LinkRow label={tr('名称、头像与指令','Name, avatar and instructions')} go={()=>panel('settings')}/>
            <LinkRow label={tr('记忆','Memory')} go={()=>panel('memories')}/>
            <LinkRow label={tr('例行任务','Routines')} go={()=>panel('routines')}/>
            <LinkRow label={tr('技能','Skills')} go={()=>panel('skills')}/>
          </Group>}
          <Group><LinkRow label={tr('新建 Bot','New Bot')} go={()=>panel('new')}/>
            {bot&&<LinkRow label={tr('连接应用','Connect apps')} go={()=>panel('apps')}/>}</Group>
          <Group><LinkRow label={tr('电脑与云端管理','Manage computers')} go={()=>set('devices')}/></Group>
        </>}
        {page==='devices'&&<>
          {bot&&props.computer}
          {bot&&getBotBridge()?.botReceiver&&<ComputerSharing key={bot.id} id={bot.id} tr={tr}/>}
          <Group name={tr('这台电脑','This computer')}>
            {getBotBridge()?.sendBotFull&&<Choice label={tr('本机执行','Local execution')} value={ask?'ask':'allow'}
              items={[[ 'ask',tr('需要授权','Ask each time')],['allow',tr('允许','Allow')]]} change={value=>access(value==='ask')}/>}
            {bot&&getDesktopBridge()?.computer&&<LinkRow label={tr('电脑操作','Computer use')} go={()=>panel('computer')}/>}
            <LinkRow label={tr('我的电脑','My computer')} go={()=>panel('hosts')}/>
          </Group>
          <CloudComputer key={bot?.id} {...props}/>
        </>}
        {page==='permissions'&&<>
          <Group name={tr('这台电脑','This computer')}>
            {getBotBridge()?.sendBotFull&&<Choice label={tr('本机执行','Local execution')} value={ask?'ask':'allow'}
              items={[[ 'ask',tr('需要授权','Ask each time')],['allow',tr('允许','Allow')]]} change={value=>access(value==='ask')}/>}
            <LinkRow label={tr('电脑与云端管理','Manage computers')} go={()=>set('devices')}/>
          </Group>
          {bot&&<ToolRules key={bot.id} bot={bot} tr={tr} ask={ask}/>}
          {bot&&<DeviceRules key={'devices'+bot.id} {...props}/>}
          {bot&&<Group name={bot.name}>
            <LinkRow label={tr('知识库访问','Knowledge access')} detail={bot.knowledge?tr('允许','Allow'):tr('关闭','Off')} go={()=>panel('settings')}/>
            <LinkRow label={tr('记忆与自动学习','Memory and learning')} go={()=>panel('memories')}/>
            <LinkRow label={tr('已授权应用','Authorized apps')} go={()=>set('vault')}/>
          </Group>}
        </>}
        {page==='vault'&&<Connections {...props}/>}
        {page==='invite'&&<Invitations {...props}/>}
        {page==='shared'&&<Group>
          <button className={s.link} disabled={props.teamDisabled} onClick={()=>props.visitTeam()}><Bot size={17}/><span>{tr('浏览共享 Bot','Browse Shared Bots')}</span><ChevronRight size={16}/></button>
          <button className={s.link} disabled={props.teamDisabled} onClick={()=>props.visitTeam('publish')}><Share2 size={17}/><span>{tr('共享现有 Bot','Share existing Bot')}</span><ChevronRight size={16}/></button>
          <LinkRow label={tr('邀请队友','Invite teammates')} go={()=>set('invite')}/>
        </Group>}
        </>}
      </div>
      <button type="button" className={s.close} aria-label={tr('关闭对话框','Close dialog')} onClick={close}><X size={19}/></button>
    </div>
  </dialog>
}

function General({tr,prefs:p,update,token}:Props){
  const [notice,notify]=useState('')
  const [checking,check]=useState(false)
  const [device,setDevice]=useState<BotDeviceSettings>()
  const [recording,record]=useState(false)
  const [version,setVersion]=useState('')
  const [mics,setMics]=useState<MediaDeviceInfo[]>([])
  const [micState,setMicState]=useState<'checking'|'none'|'blocked'|'hidden'|'ready'|'error'>('checking')
  const [error,warn]=useState('')
  const [copied,copy]=useState(false)
  const bridge=getBotBridge()
  const mac=bridge?.platform==='darwin'||navigator.platform.includes('Mac')
  useEffect(()=>{
    let live=true
    const media=navigator.mediaDevices
    let scan=0
    let permission:PermissionStatus|undefined
    const microphones=async()=>{
      const id=++scan
      try{
        const inputs=(await media.enumerateDevices()).filter(m=>m.kind==='audioinput')
        if(!live||id!==scan)return
        setMics(inputs.filter(m=>m.deviceId&&m.deviceId!=='default'))
        setMicState(permission?.state==='denied'?'blocked':!inputs.length?'none':
          inputs.some(m=>m.label)?'ready':'hidden')
      }catch{
        if(live&&id===scan){setMics([]);setMicState('error')}
      }
    }
    // Query only: opening Settings must never start audio capture.
    void navigator.permissions?.query({name:'microphone' as PermissionName}).then(status=>{
      if(!live)return
      permission=status
      status.addEventListener('change',microphones)
      void microphones()
    }).catch(()=>{})
    const refresh=()=>{
      microphones()
      void bridge?.botPreferences?.().then(d=>{if(live)setDevice(d)}).catch(()=>{})
    }
    refresh()
    void getDesktopBridge()?.getVersion?.().then(v=>{if(live)setVersion(v)}).catch(()=>{})
    media?.addEventListener?.('devicechange',microphones)
    window.addEventListener('focus',refresh)
    window.addEventListener('wtt-update-state',refresh)
    return ()=>{live=false;permission?.removeEventListener('change',microphones);media?.removeEventListener?.('devicechange',microphones);window.removeEventListener('focus',refresh);window.removeEventListener('wtt-update-state',refresh)}
  },[bridge])
  async function native(key:string,value:boolean|string){
    warn('')
    try{setDevice(await bridge?.botPreferences?.(key,value))}
    catch{warn(key==='shortcut'||key==='pointKey'?tr('快捷键不可用，请选择其他组合','Shortcut unavailable. Choose another combination.'):
      tr('未能更改系统设置','Could not change this system setting'))}
  }
  const build=device?.version||version
  const phase=device?.updateState
  const updating=phase==='checking'||phase==='downloading'
  useEffect(()=>{
    if(!updating||!bridge?.botPreferences)return
    // A renderer may miss the ready event while macOS backgrounds its window.
    const timer=setInterval(()=>window.dispatchEvent(new Event('wtt-update-state')),3000)
    return ()=>clearInterval(timer)
  },[updating,bridge])
  const status=phase==='blocked'?tr('请先完成任务、保存草稿并关闭其他工具窗口','Finish tasks, save drafts and close tool windows first'):
    phase==='rollback'?tr('新版本启动异常，已保留可用版本','Previous version retained after a startup problem'):
    phase==='invalid'?tr('更新包校验失败，请重新下载','Verification failed. Download again.'):
    phase==='failed'?tr('暂时无法获取更新，请重试','Update unavailable. Try again.'):
    device?.pending?tr('WTT Bot '+device.pending+' 已就绪。重启以应用。','WTT Bot '+device.pending+' is ready. Restart to apply.'):
    phase==='current'?tr('已是最新版本','Up to date'):notice
  async function upgrade(){
    if(checking||updating)return
    check(true);notify('')
    try{
      const pending=await bridge?.botUpdate?.(device?.pending?'install':'check',token)
      setDevice(await bridge?.botPreferences?.())
      if(!pending)notify(tr('已是最新版本','Up to date'))
    }catch{notify(tr('更新失败，请重试','Update failed. Try again.'))}
    finally{check(false)}
  }
  const micStatus=micState==='none'?tr('未检测到输入设备','No input detected'):
    micState==='blocked'?tr('麦克风权限已关闭','Microphone access blocked'):
    micState==='error'?tr('无法读取设备列表','Devices unavailable'):undefined
  const choices:[string,string][]=[['',micStatus||tr('系统默认','System default')]]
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
      <Choice label={tr('麦克风','Microphone')} value={p.microphone} change={microphone=>update({microphone})} items={choices}
        disabled={!!micStatus&&!p.microphone}
        detail={micState==='hidden'?tr('授权后可查看设备名称','Device names hidden until allowed'):p.microphone?micStatus:undefined}/>
    </Group>
    {device?.point!==undefined&&<Group name={tr('划选屏幕提问','Point and Chat')}>
      {device.companion!==undefined&&!window.wttBotWindow?.companion&&
        <Toggle label={tr('桌面宠物','Desktop companion')} value={device.companion}
          change={value=>void native('companion',value)}/>}
      <Toggle label={tr('键盘快捷键','Keyboard shortcut')} value={device.point}
        change={v=>void native('point',v)}/>
      {device.pointKey&&<Row label={tr('快捷键组合','Key combination')}>
        <button type="button" onClick={e=>{e.currentTarget.focus();record(true)}} onBlur={()=>record(false)}
          onKeyDown={e=>{
            if(!recording)return
            e.preventDefault();e.stopPropagation()
            if(e.key==='Escape'){record(false);return}
            const key=e.code.replace(/^(Key|Digit)/,'')
            if(!/^(Space|[A-Z0-9])$/.test(key)||!(e.altKey||(mac?e.metaKey:e.ctrlKey)))return
            record(false)
            void native('pointKey',[(mac?e.metaKey:e.ctrlKey)&&'CommandOrControl',e.altKey&&'Alt',e.shiftKey&&'Shift',key].filter(Boolean).join('+'))
          }}><kbd>{recording?tr('按下组合键…','Press keys…'):device.pointKey.replace('CommandOrControl',mac?'⌘':'Ctrl').replace('Alt',mac?'⌥':'Alt').replace('Shift',mac?'⇧':'Shift').replaceAll('+',' + ')}</kbd></button>
      </Row>}
      <Toggle label={tr('划选后发起语音聊天','Start voice chat after selection')} value={p.pointVoice}
        change={pointVoice=>update({pointVoice})}/>
      {error&&<p role="alert">{error}</p>}
    </Group>}
    {device&&<Group name={tr('快捷唤起','Quick Chat')}>
      <Toggle label={tr('键盘快捷键','Keyboard shortcut')} value={!!device.shortcut} change={on=>void native('shortcut',on?'CommandOrControl+Shift+Space':'')}/>
      <Choice label={tr('快捷键组合','Key combination')} value={device.shortcut} change={v=>void native('shortcut',v)}
        items={[[ '',tr('关闭','Off')],['Alt+Space',mac?'⌥ Space':'Alt + Space'],['Alt+Shift+Space',mac?'⌥ ⇧ Space':'Alt + Shift + Space'],
          ['CommandOrControl+Shift+Space',mac?'⌘ ⇧ Space':'Ctrl + Shift + Space']]}/>
      {!device.pointKey&&error&&<p role="alert">{error}</p>}
      {device.login!==undefined&&<Toggle label={tr('登录时打开','Open at login')} value={device.login} change={v=>void native('login',v)}/>}
      <Toggle label={tr('快捷唤起时发起语音聊天','Start a voice chat on quick launch')} value={p.quickVoice} change={quickVoice=>update({quickVoice})}/>
      <Toggle label={mac?tr('在菜单栏中显示','Show in menu bar'):tr('在系统托盘中显示','Show in system tray')}
        value={device.tray} change={v=>void native('tray',v)}/>
    </Group>}
    {build&&<Group name={tr('更新','Updates')}>
      {device?.updates!==undefined&&<Toggle label={device.awayUpdates?tr('在你离开时自动更新','Automatically update while away'):
        tr('自动下载更新，重启时安装','Download updates and install on restart')} value={device.updates}
          change={v=>void native('updates',v)}/>}
      <Row label={tr('版本','Version')+'  '+build}>
      <button type="button" title={tr('复制版本','Copy version')} aria-label={tr('复制版本','Copy version')}
        onClick={()=>void navigator.clipboard.writeText(build).then(()=>copy(true)).catch(()=>copy(false))}>{copied?<Check size={17}/>:<Copy size={17}/>}</button>
      </Row>
      {device?.updates!==undefined&&<div className={s.upgrade} role="status">
        <small>{updating?'':status}</small>
        <button type="button" disabled={checking||updating} onClick={()=>void upgrade()}>
          {phase==='downloading'?tr('正在下载…','Downloading…'):checking||updating?tr('正在检查…','Checking…'):
          device.pending?tr('更新并重启','Update and restart'):tr('检查更新','Check for updates')}
        </button>
      </div>}
    </Group>}
    <Group name={tr('性能','Performance')}>
      {device&&<Toggle label={tr('使用硬件加速','Use hardware acceleration')} value={device.acceleration} change={v=>void native('acceleration',v)}>
        {device.restart&&<small>{tr('重启后生效','Restart required')}</small>}</Toggle>}
      <Toggle label={tr('头像动画','Animate avatars')} value={p.motion} change={motion=>update({motion})}/>
      {device&&<Toggle label={tr('后台任务结束通知 · 多设备只提醒一次','Background task alerts · once across devices')}
        value={p.taskAlerts} change={taskAlerts=>update({taskAlerts})}/>}
    </Group>
  </>
}
