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

export function shouldMatch(prompt:string,others:Summary[]){
  const text=prompt.trim()
  if(!text||text.length>8000||/^[\/@]|密码|密钥|口令|令牌|凭据|验证码|不要协作|独自完成|只由你|https?:\/\/|password|api.?key|token|secret|do not delegate|work alone/i.test(text))return false
  return text.length>=50||/分工|协作|接力|分别|并行|并发|多角度|分头|汇总|协调|综合|对比|调研|复核|交叉验证|制定|设计|开发|实现|上线|交付|编译|部署|远端|远程电脑|云端|云电脑|沙箱|多台|不同电脑|\b(?:remote|ssh|sandbox|cloud|computers|machines|relay)\b|其他\s*bot|parallel|collaborat|coordinate|independently|compare|implement|build|deploy|delegate|other bots/i.test(text)||
    /[,，、；;\n]|并且|以及|然后|同时|再帮|\band\b/i.test(text)&&text.length>=12||
    others.some(b=>b.name.length>1&&text.toLowerCase().includes(b.name.toLowerCase()))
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
    return {bot,place,agent:agents[place]}
  }):[]
  const remote=routes.filter(r=>r.place==='remote').map(r=>r.bot)
  const ssh=useSWR(remote.length?['bot-dispatch-ssh',token,remote]:null,async()=>Object.fromEntries(
    await Promise.all(remote.map(async bot=>[bot,await getBotBridge()?.botRemote?.(bot,'status').catch(()=>null)] as const))
  ),{shouldRetryOnError:false})
  const entries=routes.map(d=>({...d,remoteId:d.place==='remote'?ssh.data?.[d.bot]?.id:undefined}))
    .filter(d=>kind!=='primary'||d.place!=='remote'||d.remoteId)
  const missing=kind==='primary'?remote.length>0&&ssh.isLoading:entries.some(d=>d.place==='remote'&&!d.remoteId)
  async function send(prompt:string,request_id:string){
    const bridge=getBotBridge()
    if(!on||!bridge?.sendBotDispatch||!entries.length||missing)
      throw Error(tr('请检查成员的电脑和 SSH 配置','Check computers and SSH settings'))
    if(prompt.length>8000||prompt.trimStart().startsWith('/'))
      throw Error(tr('请发送 8000 字以内的纯文本任务','Send plain text up to 8,000 characters'))
    await bridge.sendBotDispatch(target,token,{prompt,request_id,kind,destinations:entries})
  }
  return {on,entries,kind,target,send,missing,ssh}
}

export function DispatchBar({state,bots,tr,disabled,access}:{
  state:ReturnType<typeof useDispatch>;bots:Summary[];tr:Tr;disabled:boolean
  access?:{ask:boolean;change:(ask:boolean)=>void}
}){
  if(!state.on||!state.entries.length)return null
  return <div className={s.members} data-dispatch-kind={state.kind} data-dispatch-target={state.target}>
    {state.kind==='primary'&&<small>{tr('自动匹配','Auto-match')}</small>}
    {access&&<label data-access={access.ask?'ask':'allow'}>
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
        <Icon size={13}/>{bots.find(b=>b.id===d.bot)?.name} · {host
          ? <><span title={host.host+':'+host.port}>{host.host}</span> · {isAdapter(d.agent)?adapters[d.agent]:'WTT Bot'}</>
          : destination(d,tr)}
        {d.place==='remote'&&!host&&(state.ssh.isLoading?'…':tr(' · 请配置 SSH',' · Set up SSH'))}
      </span>
    })}
  </div>
}
