import {useEffect,useState} from 'react'
import {Cloud,Laptop,Server,Sparkles} from 'lucide-react'
import useSWR from 'swr'
import {getBotBridge} from '@/lib/desktop'
import {read,adapters,isAdapter} from './adapters'
import {useBotRequest} from './transport'
import type {Summary,Tr} from './model'
import s from './bot.module.css'

export function destination(d:{place?:string;agent?:string;online_desktop?:string},tr:Tr){
  if(!d.place)return ''
  if(d.place==='auto')return tr('自动 · WTT Bot','Auto · WTT Bot')
  if(d.online_desktop)return (d.online_desktop==='darwin'?'Mac':d.online_desktop==='win32'?'Windows':'Linux')+' · WTT Bot'
  const place=d.place==='remote'?tr('远端','Remote'):d.place==='cloud'?tr('云端','Cloud'):tr('本机','Local')
  return place+' · '+(d.agent&&isAdapter(d.agent)?adapters[d.agent]:'WTT Bot')
}

export function shouldMatch(prompt:string){
  const text=prompt.trim()
  if(!text||text.length>8000||/^[\/@]|密码|密钥|口令|令牌|凭据|验证码|不要协作|独自完成|只由你|https?:\/\/|password|api.?key|token|secret|do not delegate|work alone/i.test(text))return false
  return true
}

export function useDispatch(kind:'room'|'team'|'primary',target:string,ids:string[],token:string,tr:Tr,eligible=true){
  const [,refresh]=useState(0)
  const on=eligible&&!!getBotBridge()?.sendBotDispatch
  useEffect(()=>{
    if(!on)return
    const sync=()=>refresh(v=>v+1)
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[on])
  const routes=on?ids.map(bot=>{
    const {place,agents}=read('wtt.bot.computers.'+bot)
    // Room turns have independent model calls. Team worker leases still
    // require a concrete destination, not a second coordinator.
    return place==='auto'?{bot,place:kind==='room'?'auto':'local',agent:'bot'}:{bot,place,agent:agents[place]}
  }):[]
  const remote=routes.filter(r=>r.place==='remote').map(r=>r.bot)
  const account=useBotRequest()
  const ssh=useSWR(remote.length?['bot-dispatch-ssh',account,remote]:null,async()=>Object.fromEntries(
    await Promise.all(remote.map(async bot=>[bot,await getBotBridge()?.botRemote?.(bot,'status').catch(()=>null)] as const))
  ),{shouldRetryOnError:false})
  const entries=routes.map(d=>({...d,remoteId:d.place==='remote'?ssh.data?.[d.bot]?.id:undefined}))
    .filter(d=>kind!=='primary'||d.place!=='remote'||d.remoteId)
  const autoOnly=kind==='room'&&entries.length>0&&entries.every(d=>d.place==='auto')
  const upgrade=!autoOnly&&entries.some(d=>d.place==='auto')&&!getBotBridge()?.roomAutoDispatch
  const missing=upgrade||kind!=='primary'&&entries.some(d=>d.place==='remote'&&!d.remoteId)
  async function send(prompt:string,request_id:string,files?:{name:string;upload_id:string}[],reply_run?:string){
    const bridge=getBotBridge()
    if(!on||!bridge?.sendBotDispatch||!entries.length||missing)
      throw Error(tr('请检查成员的电脑和 SSH 配置','Check computers and SSH settings'))
    if(prompt.length>8000||prompt.trimStart().startsWith('/'))
      throw Error(tr('请发送 8000 字以内的纯文本任务','Send plain text up to 8,000 characters'))
    try{
      if(files?.length&&!bridge.roomAttachments)
        throw Error(tr('请更新桌面版以发送群聊附件','Update the desktop app to send group attachments'))
      if(reply_run&&!bridge.roomThreads)
        throw Error(tr('请更新桌面版以接续指定任务','Update the desktop app to reply to a specific task'))
      return await bridge.sendBotDispatch(target,token,{prompt,request_id,kind,destinations:entries,files,reply_run})
    }catch(error){
      if(error instanceof Error&&/Desktop task unavailable: 409\b/.test(error.message))
        throw Error(tr('暂时无法匹配协作 Bot 或电脑。请检查任务状态和可用成员，草稿已保留。',
          'Could not match collaborators or computers. Check active tasks and available Bots. Draft kept.'))
      throw error
    }
  }
  return {on,entries,kind,target,send,missing,ssh,upgrade,autoOnly}
}

export function DispatchBar({state,bots,tr,disabled,access}:{
  state:ReturnType<typeof useDispatch>;bots:Summary[];tr:Tr;disabled:boolean
  access?:{ask:boolean;change:(ask:boolean)=>void}
}){
  if(!state.on||!state.entries.length)return null
  return <div className={s.members} data-dispatch-kind={state.kind} data-dispatch-target={state.target}>
    {state.kind==='primary'&&<small>{tr('可协作','Available')}</small>}
    {state.upgrade&&<small role="alert">{tr('请升级桌面版以同时使用自动和指定电脑','Update the desktop app to mix Auto and pinned computers')}</small>}
    {access&&!state.autoOnly&&<label data-access={access.ask?'ask':'allow'}>
      <select disabled={disabled} aria-label={tr('本机权限','Local permissions')} value={access.ask?'ask':'allow'}
        onChange={e=>access.change(e.target.value==='ask')}>
        <option value="allow">{tr('允许','Allow')}</option><option value="ask">{tr('需要授权','Ask each time')}</option>
      </select>
    </label>}
    {state.entries.map(d=>{
      const Icon=d.place==='auto'?Sparkles:d.place==='remote'?Server:d.place==='cloud'?Cloud:Laptop
      const host=d.remoteId?state.ssh.data?.[d.bot]:null
      return <span key={d.bot} className={s.dispatch} data-dispatch-bot={d.bot}
        data-place={d.place} data-agent={d.agent} data-remote-id={d.remoteId}>
        <Icon size={13}/>{bots.find(b=>b.id===d.bot)?.name} · {host
          ? <><span title={host.host+':'+host.port}>{host.host}</span> · {isAdapter(d.agent)?adapters[d.agent]:'WTT Bot'}</>
          : destination(d,tr)}
        {d.place==='remote'&&!host&&(state.ssh.isLoading?'…':tr(' · 请配置 SSH',' · Set up SSH'))}
      </span>
    })}
  </div>
}
