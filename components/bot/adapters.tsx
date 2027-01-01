import {Fragment,useEffect,useRef,useState} from 'react'
import {Check,Cloud,Laptop,Server,RotateCw,Sparkles,Terminal} from 'lucide-react'
import useSWR from 'swr'
import {getBotBridge,type CliCatalog,type BotComputer} from '@/lib/desktop'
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
type Peer={device:string;host:string;profile?:string;adapter:Agent}
type Selection={place:Place;other?:Peer;agents:Record<Exclude<Place,'auto'>,Agent>;choices?:Record<string,{model:string;effort:string}>}
export function read(key:string):Selection{
  const def:Selection={place:'local',agents:{local:'bot',cloud:'bot',remote:'bot'}}
  try{
    const val=JSON.parse(localStorage.getItem(key)||'null')
    if(places.includes(val?.place))def.place=val.place
    if(def.place==='local'&&val?.other?.device&&typeof val.other.host==='string'&&
       (val.other.adapter==='bot'||isAdapter(val.other.adapter)))def.other=val.other
    if(val?.choices&&typeof val.choices==='object')def.choices=Object.fromEntries(
      Object.entries(val.choices as NonNullable<Selection['choices']>).filter(([k])=>!k.startsWith('cloud:')))
    for(const p of ['local','remote'] as const)if(isAdapter(val?.agents?.[p]))def.agents[p]=val.agents[p]
  }catch{}
  return def
}
export function useComputer(id:string,api:Api,enabled:boolean,tr:Tr,current=''){
  const key='wtt.bot.computers.'+id
  const [stored,set]=useState(()=>({key,value:read(key)}))
  const config=key===stored.key?stored.value:read(key)
  const place=config.place
  const agent=place==='auto'||config.other?'bot':config.agents[place]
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
  const localOptions={...options,shouldRetryOnError:true,errorRetryCount:2,errorRetryInterval:1500}
  const local=useSWR(enabled?['bot-installed',api]:null,async()=>{
    const found=await bridge?.botAdapters?.()||[]
    return found.filter(k=>isAdapter(k)&&(k!=='dsh'||!!bridge?.botRemote))
  },localOptions)
  const [setupError,error]=useState(false)
  const [opening,setOpening]=useState(false)
  // After restart the page may be ready before the desktop has attached the account.
  // Retry only the local profile lookup; never replay a task or an SSH login.
  const ssh=useSWR(enabled&&id&&place==='remote'&&bridge?.botRemote?['bot-ssh',id,api]:null,
    async()=>await bridge?.botRemote?.(id,'status'),{
      ...options,shouldRetryOnError:true,errorRetryCount:5,errorRetryInterval:1000,
    })
  const remote=place==='remote'?ssh.data:null
  const other=useSWR(enabled&&id&&remote?['bot-detected',id,api,place,remote?.id]:null,
    async()=>(await bridge?.botRemote?.(id,'detect'))?.adapters||[],options)
  const [link,setLink]=useState<{id:string;state:LinkState}>()
  const retry=useRef<()=>void>(()=>{})
  const rediscover=other.mutate
  const connected=!!(other.data||other.error)
  useEffect(()=>{
    if(!remote?.monitor||!connected)return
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
  },[id,remote?.id,remote?.monitor,connected,rediscover])
  const connection:LinkState|undefined=remote?.monitor?(link?.id===remote.id?link.state:'checking'):undefined
  const connectionText=connection&&({
    online:tr('远端已连接','Remote connected'),checking:tr('正在检查连接','Checking connection'),
    offline:tr('远端离线，正在重连','Offline, reconnecting'),runtime:tr('远端运行环境不可用','Runtime unavailable'),
    authorization:tr('请检查 SSH 密钥和主机指纹','Check SSH key and host identity'),
  })[connection]
  const detected=place==='local'||place==='auto'?local:other
  const installed=detected.data||[]
  const [inspect,setInspect]=useState(false)
  const directory=useSWR<BotComputer[]>(enabled&&inspect&&current&&bridge?.botReceiver?['bot-computers',api]:null,
    ()=>api('/devices/computers'),{...options,refreshInterval:15000})
  const profiles=useSWR(enabled&&inspect&&bridge?.botSSHProfiles&&id?['bot-profiles',api,id]:null,
    async()=>await bridge?.botSSHProfiles?.(id,'list')||[],options)
  useEffect(()=>{
    if(!inspect)return
    const refresh=()=>{void profiles.mutate();void directory.mutate();void ssh.mutate()}
    window.addEventListener('wtt-computers',refresh)
    return ()=>window.removeEventListener('wtt-computers',refresh)
  },[inspect,profiles.mutate,directory.mutate,ssh.mutate])
  const catalogued=!config.other&&!!bridge?.botModels&&(place==='local'||place==='remote')
  const target=place==='remote'?remote?.id||'':place
  const choiceKey=target+':'+agent
  const show=inspect||agent!=='bot'
  const discover=(refresh=false)=>bridge!.botModels!(id,remote?.id||'',installed,refresh)
  const models=useSWR(enabled&&id&&catalogued&&show&&installed.length&&target?
    ['bot-models',api,id,target,installed]:null,()=>discover(),{...(place==='local'?localOptions:options),dedupingInterval:60000})
  const catalog:CliCatalog=models.data||{}
  function reason(a:Agent){
    if(a==='bot'||!catalogued||catalog[a]?.models.length)return ''
    if(models.isLoading||!models.data&&!models.error)return tr('检测中…','Checking…')
    if(catalog[a]?.reason==='login')return tr('未登录','Sign in required')
    if(catalog[a]?.reason==='empty')return tr('无可用模型','No models')
    return tr('检测失败','Check failed')
  }
  const available=installed.filter(a=>!catalogued||!!catalog[a]?.models.length)
  const missing=agent!=='bot'&&!available.includes(agent)
  const entry=agent==='bot'?undefined:catalog[agent]
  const saved=config.choices?.[choiceKey]
  const model=entry?.models.find(m=>m.id===(saved?.model||entry.current))
  const effort=model?.efforts.length?saved?.effort||model.preferred||'':''
  const ready=!catalogued||agent==='bot'||!!model&&(!effort||model.efforts.includes(effort))
  const selectModel=(model:string,effort='')=>save({...config,choices:{...config.choices,[choiceKey]:{model,effort}}})
  const names={local:tr('本机','Local'),auto:tr('自动','Auto'),cloud:tr('云端','Cloud'),remote:tr('远端','Remote')}
  return {place,agent,available,installed,remote,local,names,missing,connection,connectionText,sshReady:!!bridge?.botRemote,
    catalogued,entry,model,effort,ready,reason,selectModel,setInspect,
    busy:detected.isValidating||ssh.isValidating||models.isValidating,opening,setupError,
    failed:!!(detected.error||ssh.error||setupError),
    other:config.other,computers:(directory.data||[]).filter(d=>d.device!==current),profiles:profiles.data||[],
    chooseComputer:(other:Peer)=>{error(false);save({...config,place:'local',other})},
    selectSSH:async(profile:string)=>{
      try{
        await bridge!.botSSHProfiles!(id,'select',profile)
        save({...config,place:'remote',other:undefined})
        await ssh.mutate()
        error(false)
      }catch{error(true)}
    },
    choose:(place:Place)=>{error(false);save({...config,place,other:undefined})},
    select:(a:Agent)=>(place==='local'||place==='remote')&&save({...config,agents:{...config.agents,[place]:a}}),
    refresh:async()=>{error(false);try{
      if(place==='remote'&&(await ssh.mutate())?.id!==remote?.id)return
      const next=await detected.mutate()
      if(catalogued&&next?.length&&next.join()===installed.join())await models.mutate(discover(true),{revalidate:false})
    }catch{error(true)}finally{if(place==='remote')retry.current()}},
    setup:async()=>{
      if(opening)return
      setOpening(true)
      error(false)
      try{
        await bridge?.botRemote?.(id,'setup')
        window.dispatchEvent(new Event('wtt-computers'))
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
export function AgentModelControls({tr,c,inline=false,picker=false}:{tr:Tr;c:ReturnType<typeof useComputer>;inline?:boolean;picker?:boolean}){
  const selection=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(picker)selection.current?.scrollIntoView({block:'nearest'})
  },[picker,c.agent,c.place,c.model?.id,c.entry])
  if(!c.entry?.models.length)return inline?<div className={s.inlineOptions}>
    <span>{!c.busy&&isAdapter(c.agent)&&!c.installed.includes(c.agent)?tr('未检测到 Agent','Agent not detected'):c.reason(c.agent)}</span>
    {!c.busy&&<button type="button" onClick={()=>void c.refresh()}>{tr('重新检测','Check again')}</button>}
  </div>:null
  return <div className={inline?s.inlineOptions:s.options} data-agent-options={inline?'composer':'menu'} ref={selection}>
      <label>{tr('模型','Model')}
        <select value={c.model?.id||''} aria-label={tr('模型','Model')} title={c.model?.label}
          onChange={e=>c.selectModel(e.target.value)}>
          {!c.model&&<option disabled value="">{tr('选择模型','Select model')}</option>}
          {c.entry.models.map(m=><option key={m.id} value={m.id}>{m.label}{c.entry!.models.some(o=>o!==m&&o.label===m.label)?' · '+m.id:''}</option>)}
        </select>
      </label>
      {c.model&&c.model.efforts.length>0&&<label>{tr('思考强度','Think level')}
        <select aria-label={tr('思考强度','Think level')} value={c.ready?c.effort:''}
          onChange={e=>c.selectModel(c.model!.id,e.target.value)}>
          {!c.model.preferred&&<option value="">{tr('默认','Default')}</option>}
          {!c.ready&&<option disabled value="">{tr('请重新选择','Select again')}</option>}
          {c.model.efforts.map(v=><option key={v} value={v}>{v}</option>)}
        </select>
      </label>}
    </div>
}
export function ExecutionSettings({tr,c,change,pick,files=false}:{tr:Tr;c:ReturnType<typeof useComputer>;change:()=>void;pick?:()=>void;files?:boolean}){
  const refresh=tr('重新检测','Check again')
  const {setInspect}=c
  const controls=<AgentModelControls tr={tr} c={c} picker={!!pick}/>
  useEffect(()=>{setInspect(true);return ()=>setInspect(false)},[setInspect])
  return <div className={s.settings}>
    <div className={s.tabs}>{places.map((p,i)=>{
      const Icon=[Laptop,Sparkles,Cloud,Server][i]
      return <button type="button" key={p} aria-pressed={!c.other&&c.place===p}
        onClick={()=>{c.choose(p);change();if(p==='auto'||p==='cloud')pick?.()}}><Icon size={15}/>{c.names[p]}</button>
    })}</div>
    {c.place==='remote'&&c.profiles.length>0&&<div className={s.agents}>
      {c.profiles.map(p=><button key={p.id} type="button" aria-pressed={c.remote?.id===p.id}
        onClick={()=>{void c.selectSSH(p.id);change()}}><Server size={15}/>{p.username}@{p.host}:{p.port}</button>)}
    </div>}
    {c.place==='remote'&&<button className={s.ssh} type="button" disabled={!c.sshReady||c.opening} onClick={()=>void c.setup()}>
      <RemoteDot c={c}/>
      {c.opening?tr('正在配置 SSH…','Configuring SSH…'):c.remote?c.remote.username+'@'+c.remote.host+':'+c.remote.port:c.sshReady?tr('配置 SSH 连接','Configure SSH'):tr('请先升级桌面版','Update the desktop app')}</button>}
    {c.place==='remote'&&c.setupError&&<small role="alert">{tr('未能打开 SSH 配置，请回到当前 Bot 窗口重试。','Could not open SSH settings. Focus this Bot window and try again.')}</small>}
    {c.place==='local'&&(c.computers.length>0||c.other)&&<div className={s.agents}>
      <div>{tr('其他电脑','Other computers')}</div>
      {c.computers.map(d=><Fragment key={d.device}>
        <button type="button" disabled={!d.receive} aria-pressed={c.other?.device===d.device&&!c.other.profile}
          onClick={()=>{c.chooseComputer({device:d.device,host:d.host,adapter:'bot'});change()}}>
          <i className={s.dot} data-connection={d.online?'online':'offline'}/>{d.host}
          {!d.receive&&<small>{d.online?tr('未开启接收','Receiving off'):tr('离线','Offline')}</small>}
        </button>
        {d.receive&&d.remotes?.map(p=><button key={p.id} type="button" disabled={files}
          aria-pressed={c.other?.device===d.device&&c.other.profile===p.id}
          onClick={()=>{c.chooseComputer({device:d.device,profile:p.id,host:p.label+' · '+d.host,adapter:'bot'});change();pick?.()}}>
          <Server size={15}/>{p.label} · {d.host}</button>)}
      </Fragment>)}
      {c.other&&!c.computers.some(d=>d.device===c.other?.device)&&<button type="button" disabled>{c.other.host}</button>}
    </div>}
    {c.other?<div className={s.agents}><div>{c.other.host}</div>
      {(['bot',...adapterKeys.filter(k=>!c.other?.profile&&c.computers.find(d=>d.device===c.other?.device)?.adapters?.includes(k))] as Agent[]).map(k=>
        <button type="button" key={k} disabled={files&&k!=='bot'} aria-pressed={c.other?.adapter===k}
          onClick={()=>{c.chooseComputer({...c.other!,adapter:k});change();pick?.()}}>
          {k==='bot'?<Sparkles size={15}/>:<Terminal size={15}/>}{k==='bot'?'WTT Bot':adapters[k]}</button>)}
    </div>:c.place==='auto'||c.place==='cloud'?null:pick?<div className={s.agents}>
      <div>{tr('执行器','Run with')}
        <button type="button" disabled={c.busy} aria-label={refresh} title={refresh} onClick={()=>void c.refresh()}><RotateCw size={14}/></button>
      </div>
      {(['bot',...adapterKeys.filter(k=>c.installed.includes(k))] as Agent[]).map(k=>
        <Fragment key={k}><button type="button" aria-pressed={c.agent===k} disabled={!!c.reason(k)||files&&k!=='bot'}
          onClick={()=>{c.select(k);change();if(!c.catalogued||k==='bot')pick()}}>
          {k==='bot'?<Sparkles size={15}/>:<Terminal size={15}/>}
          {k==='bot'?'WTT Bot':adapters[k]}
          {c.reason(k)&&<small>{c.reason(k)}</small>}
          {c.agent===k&&<Check size={15}/>}
        </button>{c.agent===k&&controls}</Fragment>)}
    </div>:<div className={s.row}>
      <label>{tr('执行器','Run with')}
        <select value={c.missing?'':c.agent} onChange={e=>{c.select(e.target.value as Agent);change()}}>
          {c.missing&&<option disabled value="">{c.busy?tr('检测中…','Checking…'):tr('请重新选择','Select again')}</option>}
          <option value="bot">WTT Bot</option>
          {adapterKeys.filter(k=>c.installed.includes(k)).map(k=>
            <option key={k} value={k} disabled={!!c.reason(k)}>{adapters[k]}{c.reason(k)&&' · '+c.reason(k)}</option>)}
        </select>
      </label>
      <button type="button" disabled={c.busy} title={refresh} onClick={()=>void c.refresh()}><RotateCw size={15}/></button>
    </div>}
    {!pick&&controls}
    {c.connection&&c.connection!=='online'?<small role="status">{c.connectionText}</small>:c.place!=='cloud'&&c.failed&&<small role="status">{tr('连接失败，请重新检测。','Connection failed. Check again.')}</small>}
  </div>
}
