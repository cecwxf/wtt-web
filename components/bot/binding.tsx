import {useRef,useState} from 'react'
import {Check,ChevronDown,Cloud,Monitor,Terminal,LoaderCircle,ArrowUp,Settings2} from 'lucide-react'
import useSWR from 'swr'
import {getBotBridge,type BotComputer,type CliCatalog,type CliModel} from '@/lib/desktop'
import {adapters,adapterKeys} from './adapters'
import type {Api,Binding,Profile,Schedule,Tr} from './model'
import s from './binding.module.css'

const builtin:CliModel[]=[{id:'flash',label:'DeepSeek Flash'},{id:'pro',label:'DeepSeek V4 Pro'}]
  .map(m=>({...m,efforts:['low','high','max'],preferred:'high'}))
function compatibleEffort(model:CliModel|undefined,effort?:string|null){
  return effort&&model?.efforts.includes(effort)?effort:model?.preferred||''
}
type Props={api:Api;tr:Tr;current:string;initial:Pick<Profile,'name'|'role'|'model'|'avatar'>&Partial<Profile>
  copy?:{skills:string[];routines:Schedule[]};home?:Binding;close:()=>void;finish:(id:string,draft?:string)=>Promise<void>}
type Place={key:string;host:string;device?:string;profile?:string;disabled?:boolean;online:boolean}
const running=new Map<string,Promise<CliCatalog>>()
export function report(api:Api,device:string,profile:string){
  const bridge=getBotBridge()
  const key=device+':'+profile
  let req=running.get(key)
  if(!req){
    req=(async()=>{
      if(!bridge?.botCatalog||device!==await bridge.botDevice?.())throw Error('Update WTT Bot')
      const catalog=await bridge.botCatalog(profile)
      await api('/devices/models/report','POST',{device,profile:profile||null,catalog})
      return catalog
    })().finally(()=>running.delete(key))
    running.set(key,req)
  }
  return req
}

function useCatalog(api:Api,current:string,device?:string|null,profile?:string|null){
  return useSWR(device?['models',api,device,profile||'',current]:null,async()=>{
    if(device===current)return {catalog:await report(api,device,profile||'')}
    return api<{pending?:boolean;catalog?:CliCatalog}>('/devices/models','POST',{device,profile})
  },{refreshInterval:r=>r?.pending?2500:120000,shouldRetryOnError:false,revalidateOnFocus:false})
}

export function ModelChoices({api,tr,current,value,apply}:Pick<Props,'api'|'tr'|'current'>&{
  value:Binding;apply:(choice:Binding)=>void
}){
  const {adapter,device,profile}=value
  const discovery=useCatalog(api,current,adapter==='bot'?null:device,profile)
  const models=adapter==='bot'?builtin:discovery.data?.catalog?.[adapter]?.models||[]
  const chosen=models.find(m=>m.id===value.model)
  if(discovery.isLoading||discovery.data?.pending)return <div className={s.modelStatus} role="status">
    <LoaderCircle size={15} className={s.spin}/>{tr('正在获取模型','Loading models')}
  </div>
  if(!models.length)return <button className={s.modelStatus} type="button" onClick={()=>void discovery.mutate()}>{tr('重新检测模型','Retry discovery')}</button>
  return <div className={s.modelMenu}>
    <label>{tr('模型','Model')}<select title={chosen?.label||value.model} value={value.model} onChange={e=>{
      const model=e.target.value
      apply({...value,model,effort:compatibleEffort(models.find(m=>m.id===model),value.effort)||null})
    }}>
      {!chosen&&<option value={value.model} disabled>{value.model}</option>}
      {models.map(m=><option key={m.id} value={m.id}>{m.label||m.id}</option>)}
    </select></label>
    {!!chosen?.efforts.length&&<label>{tr('推理强度','Think Level')}
      <select value={value.effort||(adapter==='bot'?'high':'')} onChange={e=>apply({...value,effort:e.target.value||null})}>
        {adapter!=='bot'&&<option value="">{tr('默认','Default')}</option>}
        {chosen.efforts.map(e=><option key={e}>{e}</option>)}
      </select>
    </label>}
  </div>
}

export function BindingForm({api,tr,current,initial,home,close,finish,copy}:Props){
  const [name,rename]=useState(initial.name)
  const [prompt,write]=useState('')
  const [role,instruct]=useState(initial.role)
  const [show,menu]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,fail]=useState('')
  const [pick,choose]=useState(home?.profile||home?.device||(home?'cloud':''))
  const [adapter,select]=useState<Binding['adapter']>(home?.adapter||'bot')
  const [model,change]=useState(home?.model||initial.model)
  const [effort,think]=useState(home?.effort||'')
  const [advanced,toggle]=useState(false)
  const directory=useSWR<BotComputer[]>(['bot-computers',api],()=>api('/devices/computers'),{refreshInterval:12000})
  const computers=directory.data||[]
  const places:Place[]=computers.map(c=>({device:c.device,key:c.device,host:c.host,online:c.online,
    disabled:!c.online||c.device!==current&&!c.receive}))
  places.sort((a,b)=>Number(b.device===current)-Number(a.device===current))
  places.splice(places[0]?.device===current?1:0,0,{key:'cloud',host:'WTT Cloud',online:true})
  for(const c of computers)for(const remote of c.remotes||[])places.push({
    device:c.device,profile:remote.id,key:remote.id,host:remote.label+' · '+c.host,online:c.online,disabled:!c.online||c.device!==current&&!c.receive})
  const key=pick||current||(directory.data?places.find(p=>p.device&&!p.disabled)?.key||'cloud':'')
  const place=places.find(p=>p.key===key)
  const host=computers.find(c=>c.device===place?.device)
  const native=host?.device===current
  const discovery=useCatalog(api,current,host?.online&&host.binding&&place&&!place.disabled?host.device:null,place?.profile)
  const catalog=discovery.data?.catalog
  const agents=adapterKeys.filter(a=>place?.profile?!!catalog?.[a]:host?.adapters?.includes(a))
  const models=adapter==='bot'?builtin:catalog?.[adapter]?.models||[]
  const selected=models.find(x=>x.id===model)
  const loading=discovery.isLoading||discovery.data?.pending
  const created=useRef('')
  const request=useRef('')
  const title=home?tr('保存','Save'):initial.id?tr('固定到此电脑','Link computer'):tr('创建 Bot','Create Bot')
  function selectAgent(next:Binding['adapter']){
    select(next)
    const list=catalog?.[next]
    const preferred=list?.models.find(x=>x.id===list.current)||list?.models[0]
    change(next==='bot'?initial.model:preferred?.id||'')
    think(preferred?.preferred||'')
  }
  async function save(){
    if(busy||!place||place.disabled||!selected)return
    setBusy(true);fail('')
    try{
      const binding:Binding={target:place.profile?'ssh':place.device?'device':'cloud',device:place.device,profile:place.profile,
        adapter,model,effort:effort||null,version:home?.version||0}
      if(initial.id){
        await api('/'+initial.id+'/binding','PUT',binding)
        await finish(initial.id)
        return
      }
      if(!created.current){
        const saved=await api<{id:string}>(copy?'/copies':'','POST',{...initial,...copy,id:undefined,role,binding,name:name.trim()||prompt.trim().slice(0,32)||place.host})
        created.current=saved.id
      }
      if(prompt.trim()&&native&&!host?.receive){
        await finish(created.current,prompt)
        return
      }
      if(prompt.trim()){
        request.current||=crypto.randomUUID()
        const source=current&&!native&&place.device?{desktop:current,platform:getBotBridge()?.platform}:{}
        await api('/'+created.current+'/send','POST',{...source,request_id:request.current,prompt:prompt.trim(),binding_version:1,mode:'direct'})
      }
      await finish(created.current)
    }catch(e){
      fail(e instanceof Error?e.message:tr('操作失败','Could not save'))
    }finally{setBusy(false)}
  }
  return <form className={s.home} onSubmit={e=>{e.preventDefault();void save()}}>
    {copy?<strong>{name}</strong>:!initial.id&&<input placeholder={tr('Bot 名称（可选）','Bot name (optional)')} value={name} disabled={!!created.current} onChange={e=>rename(e.target.value)} maxLength={60}/>}
    <div className={s.composer}>
      <button type="button" className={s.location} disabled={!!home||!!created.current} aria-expanded={show} onClick={()=>menu(!show)}>
        {place?.device||home?.device?<Monitor/>:<Cloud/>}
        <span>{place?.host||home?.host||tr('选择电脑','Select computer')}</span>{!home&&<ChevronDown/>}
      </button>
      {show&&<div className={s.menu}>
        {places.map(p=><button key={p.key} type="button" disabled={p.disabled} onClick={()=>{choose(p.key);selectAgent('bot');menu(false)}}>
          {p.profile?<Terminal/>:p.device?<Monitor/>:<Cloud/>}
          <span>{p.host}{p.device===current&&!p.profile?' · '+tr('本机','This computer'):''}
          <small>{!p.online?tr('离线','Offline'):p.disabled?tr('未开启接单','Receiving off'):p.profile?'SSH Host':!p.device?tr('在云端环境运行','Runs in a cloud environment'):''}</small></span>
          {key===p.key?<Check/>:p.device&&p.online?<i/>:null}
        </button>)}
      </div>}
      {!initial.id&&!copy&&<textarea rows={3} value={prompt} placeholder={tr('想让 Bot 做什么？','Ask anything')} onChange={e=>write(e.target.value)}
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void save()}}}/>}
      <div className={s.row}>
        <select aria-label="Agent" value={adapter} disabled={!!home||!!created.current} onChange={e=>selectAgent(e.target.value as Binding['adapter'])}>
          <option value="bot">WTT Bot</option>
          {agents.map(a=><option key={a} value={a} disabled={!catalog?.[a]?.models.length}>{adapters[a]}{catalog?.[a]?.reason==='login'?' · '+tr('未登录','Sign in'):''}</option>)}
          {adapter!=='bot'&&!agents.includes(adapter)&&<option value={adapter} disabled>{adapters[adapter]}</option>}
        </select>
        <select value={model} aria-label={tr('模型','Model')} disabled={!!created.current} onChange={e=>{
          const id=e.target.value;change(id);think(compatibleEffort(models.find(m=>m.id===id),effort))
        }}>
          {!selected&&<option value={model} disabled>{model||'...'}</option>}
          {models.map(m=><option value={m.id} key={m.id}>{m.label||m.id}</option>)}
        </select>
        {!!selected?.efforts.length&&<select aria-label={tr('推理强度','Think Level')} value={effort||(adapter==='bot'?'high':'')} disabled={!!created.current} onChange={e=>think(e.target.value)}>
          {adapter!=='bot'&&<option value="">{tr('默认','Default')}</option>}{selected.efforts.map(e=><option key={e}>{e}</option>)}
        </select>}
        {loading&&<LoaderCircle className={s.spin}/>}
        {!initial.id&&!copy&&<button type="button" title={tr('Bot 指令','Instructions')} onClick={()=>toggle(!advanced)}><Settings2/></button>}
      </div>
      {advanced&&<textarea value={role} disabled={!!created.current} maxLength={2000} placeholder={tr('Bot 指令','Bot instructions')} onChange={e=>instruct(e.target.value)}/>}
    </div>
    {host&&host.online&&!host.binding&&<small>{tr('更新目标电脑上的 WTT Bot 后可选择更多 Agent','Update the host for more agents')}</small>}
    {discovery.error&&<button type="button" onClick={()=>void discovery.mutate()}>{tr('重新检测模型','Retry discovery')}</button>}
    {(error||directory.error)&&<small role="alert">{error||tr('电脑列表加载失败','Could not load computers')}</small>}
    <div className={s.actions}>
      <button type="button" onClick={close}>{tr('取消','Cancel')}</button>
      {!!created.current&&<button type="button" onClick={()=>finish(created.current)}>{tr('打开已创建的 Bot','Open created Bot')}</button>}
      <button type="submit" disabled={busy||!place||place.disabled||!selected}>
        {busy?<LoaderCircle className={s.spin}/>:prompt.trim()?<ArrowUp/>:<Check/>}
        {created.current?tr('重试发送','Retry'):prompt.trim()?native&&!host?.receive?tr('创建并打开草稿','Open draft'):tr('创建并发送','Create and send'):title}
      </button>
    </div>
  </form>
}
