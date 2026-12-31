import {useEffect,useRef,useState} from 'react'
import {Check,Cloud,Laptop,Server,RotateCw,Sparkles,Terminal} from 'lucide-react'
import useSWR from 'swr'
import {getBotBridge} from '@/lib/desktop'
import type { Tr,Api,Agent as LinkedComputer } from './model'
import s from './adapters.module.css'

export const adapters = { codex: 'Codex', claude: 'Claude Code', dsh: 'DSH', agy: 'AGY', pi: 'Pi', opencode: 'OpenCode' } as const
export type Adapter = keyof typeof adapters
export const adapterKeys = Object.keys(adapters) as Adapter[]
export function isAdapter(value:string): value is Adapter {
  return Object.hasOwn(adapters,value)
}

export function executionLabel(target:{host?:string;adapter?:string},tr:Tr){
  const key=target.adapter==='claude-code'?'claude':target.adapter
  const executor=key==='bot'?'WTT Bot':key&&isAdapter(key)?adapters[key]:''
  return [target.host,executor].filter(Boolean).join(' · ')||tr('已关联电脑','Linked computer')
}

export function executionOptions(items: LinkedComputer[], tr: Tr): [string,string][] {
  const seen = new Map<string,number>()
  return items.map(item => {
    const label = executionLabel(item,tr)
    const count = (seen.get(label) || 0) + 1
    seen.set(label,count)
    return [item.id,count === 1 ? label : label + ' · ' + count]
  })
}

const places=['local','auto','cloud','remote'] as const
type Place=typeof places[number]
type Agent=Adapter|'bot'
type Selection={place:Place;agents:Record<Exclude<Place,'auto'>,Agent>}
export function read(key:string):Selection{
  const def:Selection={place:'local',agents:{local:'bot',cloud:'bot',remote:'bot'}}
  try{
    const val=JSON.parse(localStorage.getItem(key)||'null')
    if(places.includes(val?.place))def.place=val.place
    for(const p of places)if(p!=='auto'&&isAdapter(val?.agents?.[p]))def.agents[p]=val.agents[p]
  }catch{}
  return def
}
export function useComputer(id:string,api:Api,enabled:boolean,tr:Tr){
  const key='wtt.bot.computers.'+id
  const [stored,set]=useState(()=>({key,value:read(key)}))
  const config=key===stored.key?stored.value:read(key)
  const place=config.place
  const agent=place==='auto'?'bot':config.agents[place]
  useEffect(()=>{
    const sync=(e:StorageEvent)=>{if(e.key===key)set({key,value:read(key)})}
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[key])
  function save(value:Selection){
    localStorage.setItem(key,JSON.stringify(value))
    set({key,value})
  }
  const bridge=getBotBridge()
  const options={revalidateOnFocus:false,shouldRetryOnError:false,keepPreviousData:false}
  const local=useSWR(enabled?['bot-installed',api]:null,async()=>{
    const found=await bridge?.botAdapters?.()||[]
    return found.filter(k=>isAdapter(k)&&(k!=='dsh'||!!bridge?.botRemote))
  },options)
  const [setupError,error]=useState(false)
  const [opening,setOpening]=useState(false)
  // After restart the page may be ready before the desktop has attached the account.
  // Retry only the local profile lookup; never replay a task or an SSH login.
  const ssh=useSWR(enabled&&id&&place==='remote'&&bridge?.botRemote?['bot-ssh',id,api]:null,
    async()=>await bridge?.botRemote?.(id,'status'),{
      ...options,shouldRetryOnError:true,errorRetryCount:5,errorRetryInterval:1000,
    })
  const remote=place==='remote'?ssh.data:null
  const other=useSWR(enabled&&id&&(place==='cloud'||remote)?['bot-detected',id,api,place,remote?.id]:null,
    async()=>place==='cloud'?(await api<{adapters:string[]}>('/'+id+'/cloud-adapters')).adapters:
      (await bridge?.botRemote?.(id,'detect'))?.adapters||[],options)
  const [link,setLink]=useState<{id:string;state:LinkState}>()
  const retry=useRef<()=>void>(()=>{})
  const rediscover=other.mutate
  const ready=!!(other.data||other.error)
  useEffect(()=>{
    if(!remote?.monitor||!ready)return
    const key=remote.id
    let disposed=false,running=false,misses=0
    let timer:ReturnType<typeof setTimeout>
    let previous:LinkState=other.error?'offline':'checking'
    const check=async()=>{
      if(disposed||running||document.hidden)return
      clearTimeout(timer)
      running=true
      let state:LinkState='offline'
      try{
        if(navigator.onLine){
          const result=await getBotBridge()?.botRemote?.(id,'probe')
          if(disposed)return
          if(result?.id===key)state=result.state||'offline'
          if(state==='online'&&previous==='offline'){
            await rediscover()
          }else if(state==='runtime'&&previous!=='runtime'){
            await rediscover()
            if(disposed)return
            const next=await getBotBridge()?.botRemote?.(id,'probe')
            state=next?.id===key?next.state||'offline':'offline'
          }
        }
      }catch{state='offline'}
      running=false
      if(disposed)return
      previous=state
      setLink({id:key,state})
      misses=state==='offline'?Math.min(misses+1,5):0
      const ms=state==='authorization'?0:state==='online'?30000:Math.min(60000,3000*2**misses)
      if(ms)timer=setTimeout(check,ms)
    }
    const resume=()=>{if(!document.hidden){setLink({id:key,state:'checking'});void check()}}
    retry.current=resume
    void check()
    document.addEventListener('visibilitychange',resume)
    window.addEventListener('online',resume)
    window.addEventListener('offline',resume)
    return ()=>{
      disposed=true;clearTimeout(timer);retry.current=()=>{}
      document.removeEventListener('visibilitychange',resume)
      window.removeEventListener('online',resume)
      window.removeEventListener('offline',resume)
    }
  },[id,remote?.id,remote?.monitor,ready,rediscover])
  const connection:LinkState|undefined=remote?.monitor?(link?.id===remote.id?link.state:'checking'):undefined
  const connectionText=connection&&({
    online:tr('远端已连接','Remote connected'),checking:tr('正在检查连接','Checking connection'),
    offline:tr('远端离线，正在重连','Offline, reconnecting'),runtime:tr('远端运行环境不可用','Runtime unavailable'),
    authorization:tr('请检查 SSH 密钥和主机指纹','Check SSH key and host identity'),
  })[connection]
  const detected=place==='local'||place==='auto'?local:other
  const available=detected.error?[]:detected.data||[]
  const missing=agent!=='bot'&&!available.includes(agent)
  const names={local:tr('本机','Local'),auto:tr('自动','Auto'),cloud:tr('云端','Cloud'),remote:tr('远端','Remote')}
  return {place,agent,available,remote,local,names,missing,connection,connectionText,sshReady:!!bridge?.botRemote,
    busy:detected.isValidating||ssh.isValidating,opening,setupError,
    failed:!!(detected.error||ssh.error||setupError),
    choose:(place:Place)=>{error(false);save({...config,place})},
    select:(a:Agent)=>save({...config,agents:{...config.agents,[place]:a}}),
    refresh:async()=>{error(false);try{if(place==='remote')await ssh.mutate();await detected.mutate()}catch{error(true)}finally{if(place==='remote')retry.current()}},
    setup:async()=>{
      if(opening)return
      setOpening(true)
      error(false)
      try{
        await bridge?.botRemote?.(id,'setup')
        const saved=await ssh.mutate()
        if(saved&&saved.id===remote?.id)retry.current()
      }
      catch{error(true)}
      finally{setOpening(false)}
    }}
}
type LinkState='checking'|'online'|'offline'|'runtime'|'authorization'
export function RemoteDot({c}:{c:ReturnType<typeof useComputer>}){
  return c.connection?<i className={s.dot} data-connection={c.connection} role="img" aria-label={c.connectionText} title={c.connectionText}/>:null
}
export function AdapterOptions({available,files=false}:{available:string[];files?:boolean}){
  return <>{adapterKeys.filter(k=>available.includes(k)).map(key=>
    <option key={key} value={key} disabled={files}>{adapters[key]}</option>
  )}</>
}
export function ExecutionSettings({tr,c,change,pick,files=false}:{tr:Tr;c:ReturnType<typeof useComputer>;change:()=>void;pick?:()=>void;files?:boolean}){
  const refresh=tr('重新检测','Check again')
  return <div className={s.settings}>
    <div className={s.tabs}>{places.map((p,i)=>{
      const Icon=[Laptop,Sparkles,Cloud,Server][i]
      return <button type="button" key={p} aria-pressed={c.place===p}
        onClick={()=>{c.choose(p);change();if(p==='auto')pick?.()}}><Icon size={15}/>{c.names[p]}</button>
    })}</div>
    {c.place==='remote'&&<button className={s.ssh} type="button" disabled={!c.sshReady||c.opening} onClick={()=>void c.setup()}>
      <RemoteDot c={c}/>
      {c.opening?tr('正在配置 SSH…','Configuring SSH…'):c.remote?c.remote.username+'@'+c.remote.host+':'+c.remote.port:c.sshReady?tr('配置 SSH 连接','Configure SSH'):tr('请先升级桌面版','Update the desktop app')}</button>}
    {c.place==='remote'&&c.setupError&&<small role="alert">{tr('未能打开 SSH 配置，请回到当前 Bot 窗口重试。','Could not open SSH settings. Focus this Bot window and try again.')}</small>}
    {c.place==='auto'?null:pick?<div className={s.agents}>
      <div>{tr('执行器','Run with')}
        <button type="button" disabled={c.busy} aria-label={refresh} title={refresh} onClick={()=>void c.refresh()}><RotateCw size={14}/></button>
      </div>
      {(['bot',...adapterKeys.filter(k=>c.available.includes(k))] as Agent[]).map(k=>
        <button key={k} type="button" aria-pressed={c.agent===k} disabled={files&&k!=='bot'}
          onClick={()=>{c.select(k);change();pick()}}>
          {k==='bot'?<Sparkles size={15}/>:<Terminal size={15}/>}
          {k==='bot'?'WTT Bot':adapters[k]}
          {c.agent===k&&<Check size={15}/>}
        </button>)}
    </div>:<div className={s.row}>
      <label>{tr('执行器','Run with')}
        <select value={c.missing?'':c.agent} onChange={e=>{c.select(e.target.value as Agent);change()}}>
          {c.missing&&<option disabled value="">{c.busy?tr('检测中…','Checking…'):tr('请重新选择','Select again')}</option>}
          <option value="bot">WTT Bot</option>
          <AdapterOptions available={c.available}/>
        </select>
      </label>
      <button type="button" disabled={c.busy} title={refresh} onClick={()=>void c.refresh()}><RotateCw size={15}/></button>
    </div>}
    {c.connection&&c.connection!=='online'?<small role="status">{c.connectionText}</small>:c.failed&&<small role="status">{c.place==='cloud'?tr('未能检测，请确认云端电脑已唤醒。','Check that your cloud computer is awake.'):tr('连接失败，请重新检测。','Connection failed. Check again.')}</small>}
  </div>
}
