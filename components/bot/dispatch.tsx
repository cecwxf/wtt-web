import {useEffect,useState} from 'react'
import {Cloud,Laptop,Server} from 'lucide-react'
import useSWR from 'swr'
import {getBotBridge} from '@/lib/desktop'
import {read,adapters,isAdapter} from './adapters'
import type {Summary,Tr} from './model'
import s from './bot.module.css'

export function destination(d:{place?:string;agent?:string},tr:Tr){
  if(!d.place)return ''
  const place=d.place==='remote'?tr('远端','Remote'):d.place==='cloud'?tr('云端','Cloud'):tr('本机','Local')
  return place+' · '+(d.agent&&isAdapter(d.agent)?adapters[d.agent]:'WTT Bot')
}

export function useDispatch(kind:'room'|'team',target:string,ids:string[],token:string,tr:Tr){
  const [enabled,toggle]=useState(false)
  const [,refresh]=useState(0)
  const available=!!getBotBridge()?.sendBotDispatch
  const on=available&&enabled
  useEffect(()=>{toggle(false)},[target,token])
  useEffect(()=>{
    if(!on)return
    const sync=()=>refresh(v=>v+1)
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[on])
  const routes=on?ids.map(bot=>{
    const {place,agents}=read('wtt.bot.computers.'+bot)
    return {bot,place,agent:agents[place]}
  }):[]
  const remote=routes.filter(r=>r.place==='remote').map(r=>r.bot)
  const ssh=useSWR(remote.length?['bot-dispatch-ssh',token,remote]:null,async()=>Object.fromEntries(
    await Promise.all(remote.map(async bot=>[bot,await getBotBridge()?.botRemote?.(bot,'status')] as const))
  ),{shouldRetryOnError:false})
  const entries=routes.map(d=>({...d,remoteId:d.place==='remote'?ssh.data?.[d.bot]?.id:undefined}))
  const missing=entries.some(d=>d.place==='remote'&&!d.remoteId)
  async function send(prompt:string,request_id:string){
    const bridge=getBotBridge()
    if(!on||!bridge?.sendBotDispatch||!entries.length||missing)
      throw Error(tr('请检查成员的电脑和 SSH 配置','Check computers and SSH settings'))
    if(prompt.length>8000||prompt.trimStart().startsWith('/'))
      throw Error(tr('请发送 8000 字以内的纯文本任务','Send plain text up to 8,000 characters'))
    await bridge.sendBotDispatch(target,token,{prompt,request_id,kind,destinations:entries})
    toggle(false)
  }
  return {on,available,entries,kind,target,toggle,send,missing,ssh}
}

export function DispatchBar({state,bots,tr,disabled,access}:{
  state:ReturnType<typeof useDispatch>;bots:Summary[];tr:Tr;disabled:boolean
  access?:{ask:boolean;change:(ask:boolean)=>void}
}){
  if(!state.available)return null
  return <div className={s.members} data-dispatch-kind={state.on?state.kind:undefined} data-dispatch-target={state.target}>
    <label><input type="checkbox" checked={state.on} disabled={disabled}
      onChange={e=>state.toggle(e.target.checked)}/>{tr('按各自电脑执行','Run on assigned computers')}</label>
    {state.on&&access&&<label data-access={access.ask?'ask':'allow'}>
      <select disabled={disabled} aria-label={tr('本机权限','Local permissions')} value={access.ask?'ask':'allow'}
        onChange={e=>access.change(e.target.value==='ask')}>
        <option value="allow">{tr('允许','Allow')}</option><option value="ask">{tr('需要授权','Ask each time')}</option>
      </select>
    </label>}
    {state.entries.map(d=>{
      const Icon=d.place==='remote'?Server:d.place==='cloud'?Cloud:Laptop
      const host=d.remoteId?state.ssh.data?.[d.bot]:null
      return <span key={d.bot} className={s.dispatch} data-dispatch-bot={d.bot}
        data-place={d.place} data-agent={d.agent} data-remote-id={d.remoteId}>
        <Icon size={13}/>{bots.find(b=>b.id===d.bot)?.name} · {destination(d,tr)}
        {d.place==='remote'&&(host?' · '+host.host+':'+host.port:state.ssh.isLoading?'…':tr(' · 请配置 SSH',' · Set up SSH'))}
      </span>
    })}
  </div>
}
