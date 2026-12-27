import {useEffect,useState} from 'react'
import {Cloud,Laptop,Server,RotateCw} from 'lucide-react'
import useSWR from 'swr'
import {getBotBridge} from '@/lib/desktop'
import type { Tr,Api } from './model'
import s from './adapters.module.css'

export const adapters = { codex: 'Codex', claude: 'Claude Code', dsh: 'DSH', agy: 'AGY', pi: 'Pi Agent', opencode: 'OpenCode' } as const
export type Adapter = keyof typeof adapters
export const adapterKeys = Object.keys(adapters) as Adapter[]
export function isAdapter(value:string): value is Adapter {
  return Object.hasOwn(adapters,value)
}

const places=['local','cloud','remote'] as const
type Place=typeof places[number]
type Agent=Adapter|'bot'
type Selection={place:Place;agents:Record<Place,Agent>}
export function read(key:string):Selection{
  const def:Selection={place:'local',agents:{local:'bot',cloud:'bot',remote:'bot'}}
  try{
    const val=JSON.parse(localStorage.getItem(key)||'null')
    if(places.includes(val?.place))def.place=val.place
    for(const p of places)if(isAdapter(val?.agents?.[p]))def.agents[p]=val.agents[p]
  }catch{}
  return def
}
export function useComputer(id:string,token:string,api:Api,enabled:boolean,tr:Tr){
  const key='wtt.bot.computers.'+id
  const [stored,set]=useState(()=>({key,value:read(key)}))
  const config=key===stored.key?stored.value:read(key)
  const place=config.place
  const agent=config.agents[place]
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
  const local=useSWR(enabled?['bot-installed',token]:null,async()=>{
    const found=await bridge?.botAdapters?.()||[]
    return found.filter(k=>isAdapter(k)&&(k!=='dsh'||!!bridge?.botRemote))
  },options)
  const [setupError,error]=useState(false)
  // After restart the page may be ready before the desktop has attached the account.
  // Retry only the local profile lookup; never replay a task or an SSH login.
  const ssh=useSWR(enabled&&id&&token&&place==='remote'&&bridge?.botRemote?['bot-ssh',id,token]:null,
    async()=>await bridge?.botRemote?.(id,'status'),{
      ...options,shouldRetryOnError:true,errorRetryCount:5,errorRetryInterval:1000,
    })
  const remote=place==='remote'?ssh.data:null
  const other=useSWR(enabled&&id&&(place==='cloud'||remote)?['bot-detected',id,token,place,remote?.id]:null,
    async()=>place==='cloud'?(await api<{adapters:string[]}>('/'+id+'/cloud-adapters')).adapters:
      (await bridge?.botRemote?.(id,'detect'))?.adapters||[],options)
  const detected=place==='local'?local:other
  const available=detected.error?[]:detected.data||[]
  const missing=agent!=='bot'&&!available.includes(agent)
  const names={local:tr('本机','Local'),cloud:tr('云端','Cloud'),remote:tr('远端','Remote')}
  return {place,agent,available,remote,local,names,missing,sshReady:!!bridge?.botRemote,
    busy:detected.isValidating||ssh.isValidating,
    failed:!!(detected.error||ssh.error||setupError),
    choose:(place:Place)=>{error(false);save({...config,place})},
    select:(a:Agent)=>save({...config,agents:{...config.agents,[place]:a}}),
    refresh:async()=>{error(false);if(place==='remote')await ssh.mutate();await detected.mutate()},
    setup:async()=>{
      error(false)
      try{await bridge?.botRemote?.(id,'setup');await ssh.mutate()}
      catch{error(true)}
    }}
}
export function AdapterOptions({available,files=false}:{available:string[];files?:boolean}){
  return <>{adapterKeys.filter(k=>available.includes(k)).map(key=>
    <option key={key} value={key} disabled={files}>{adapters[key]}</option>
  )}</>
}
export function ExecutionSettings({tr,c,change}:{tr:Tr;c:ReturnType<typeof useComputer>;change:()=>void}){
  return <div className={s.settings}>
    <div className={s.tabs}>{places.map((p,i)=>{
      const Icon=[Laptop,Cloud,Server][i]
      return <button type="button" key={p} aria-pressed={c.place===p}
        onClick={()=>{c.choose(p);change()}}><Icon size={15}/>{c.names[p]}</button>
    })}</div>
    {c.place==='remote'&&<button className={s.ssh} type="button" disabled={!c.sshReady} onClick={()=>void c.setup()}>
      {c.remote?c.remote.username+'@'+c.remote.host+':'+c.remote.port:c.sshReady?tr('配置 SSH 连接','Configure SSH'):tr('请先升级桌面版','Update the desktop app')}</button>}
    <div className={s.row}>
      <label>{tr('执行 Agent','Run with')}
        <select value={c.missing?'':c.agent} onChange={e=>{c.select(e.target.value as Agent);change()}}>
          {c.missing&&<option disabled value="">{c.busy?tr('检测中…','Checking…'):tr('请重新选择','Select again')}</option>}
          <option value="bot">WTT Bot</option>
          <AdapterOptions available={c.available}/>
        </select>
      </label>
      <button type="button" disabled={c.busy} title={tr('重新检测','Check again')} onClick={()=>void c.refresh()}><RotateCw size={15}/></button>
    </div>
    {c.failed&&<small role="status">{c.place==='cloud'?tr('未能检测，请确认云端电脑已唤醒。','Check that your cloud computer is awake.'):tr('连接失败，请重新检测。','Connection failed. Check again.')}</small>}
  </div>
}
