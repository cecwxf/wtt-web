import {useEffect,useRef,useState,type ReactNode} from 'react'
import useSWR from 'swr'
import {ArrowLeft,ArrowUpRight,Blocks,BookOpen,Check,ChevronRight,Code2,Database,ExternalLink,Globe,LayoutGrid,LoaderCircle,Monitor,Palette,Plug,Plus,Search,Unplug,Users,X} from 'lucide-react'
import {getBotBridge,getDesktopBridge} from '@/lib/desktop'
import type {Api,Tr} from './model'
import s from './market.module.css'
import {LocalMcp} from './local-mcp'
import {ConnectionCheck} from './connection-check'
import {Brand,keywords,suggested} from './brand'

type Listing={title:string;category:string;url:string;transport:string;source:string}
type AuthStatus='start'|'waiting'|'cancelled'|'failed'|'discovery_failed'|'expired'
type Installed=Pick<Listing,'title'|'url'|'transport'>&{id:string;provider:string;tools:string[];connected:boolean;interactive?:boolean;updated:string;authStatus?:AuthStatus|null;oauth?:boolean}
type Discovery={discovery:string;issuer:string;resource:string;scope:string;registration:'dcr'|'cimd'}
export type ConnectorDirectory={directory:Record<string,Listing>;installed:Installed[];oauth:string[]}
type Props={api:Api;tr:Tr;token:string;draft?:string;pick:(id:string)=>void;insert?:(prompt:string)=>void;template?:()=>void;mention?:string;close?:()=>void;children?:(section:string,query:string)=>ReactNode}
const colors=['#007e80','#3165bd','#ae422e','#975129','#2b7251','#98528c','#565ab3']
const icons:Record<string,typeof Globe>={work:Blocks,dev:Code2,design:Palette,data:Database,business:Users,research:BookOpen}
// Only list services that expose a usable tool catalog without credentials.
export const publicApps=['learn','cloudflare-docs','deepwiki','draw-io','excalidraw','svelte','context7']
function Tile({item,id}:{item:Listing;id:string}){
  const Icon=icons[item.category]||Globe
  return <Brand id={id}><i style={{background:colors[item.title.charCodeAt(0)%colors.length]}}><Icon size={19}/></i></Brand>
}

export function Marketplace({api,tr,token,pick,insert,template,mention,close,children,draft='',initial}:Props&{initial?:{filter:string;detail:string;title:string}}){
  const compact=mention!==undefined
  const modal=useRef<HTMLDialogElement>(null)
  const [filter,search]=useState(initial?.filter||''),[section,choose]=useState('all')
  const [detail,select]=useState(initial?.detail||''),[title,label]=useState(initial?.title||''),[address,setURL]=useState('')
  const [mode,transport]=useState('http'),[error,fail]=useState(''),[busy,wait]=useState(false)
  const [link,oauth]=useState('')
  const [review,preview]=useState<(Discovery&{reconnect?:Installed})>()
  const [waiting,track]=useState<{name:string;provider:string;updated?:string}>()
  const authLabel:Record<AuthStatus,string>={
    start:tr('等待打开浏览器','Waiting for browser'),waiting:tr('等待浏览器授权','Waiting for authorization'),
    cancelled:tr('已取消授权','Authorization cancelled'),expired:tr('授权已过期','Authorization expired'),
    failed:tr('授权失败，请重试','Authorization failed. Try again.'),
    discovery_failed:tr('未能加载工具，请重新授权','Could not load tools. Reconnect to try again.')}
  const {data,error:unavailable,mutate}=useSWR<ConnectorDirectory>(['bot-connectors',token],()=>api('/connectors'),{
    refreshInterval:rows=>link||!compact&&rows?.installed?.some(x=>x.authStatus==='waiting'||x.authStatus==='start')
      ?4000:!compact&&detail&&detail!=='custom'&&detail!=='local'&&!busy?15000:0,shouldRetryOnError:false})
  const skills=useSWR<{id:string;prompt:string}[]>(compact?null:['bot-skills',token],()=>api('/skills'))
  const directory=data?.directory||{},installed=data?.installed||[]
  const app=directory[detail],custom=detail==='custom'
  const chosen=installed.find(x=>x.id===detail)
  const active=installed.find(x=>x.provider===waiting?.provider&&x.title===waiting.name)
  const pending=active?.authStatus==='start'||active?.authStatus==='waiting'
  const query=(mention??filter).toLowerCase().trim()
  const matches=(v:string)=>v.toLowerCase().includes(query)
  const mine=installed.filter(x=>matches(x.title+' '+x.provider+' '+keywords(x.provider)+' '+x.tools.join(' ')))
  const local=getBotBridge()
  const tabs:Record<string,string>={all:tr('全部','All'),installed:tr('你的插件','Your plugins'),
    public:tr('免登录','No sign-in'),oauth:tr('登录授权','Sign in'),
    ...(local?.localDsh?{device:tr('这台电脑','This computer')}:{}),
    work:tr('效率','Productivity'),communication:tr('通信','Communication'),design:tr('设计与媒体','Design & media'),
    dev:tr('开发者工具','Developer tools'),data:tr('数据与分析','Data'),business:tr('业务','Business'),research:tr('研究','Research'),skills:tr('技能','Skills')}
  useEffect(()=>{
    const d=modal.current
    if(!d)return
    d.showModal()
    return ()=>d.close()
  },[])
  useEffect(()=>{
    if(!link||busy||!active)return
    if((active.connected&&active.updated!==waiting?.updated)||(active.authStatus&&!pending)){
      oauth('');select(active.id);track(undefined)
      if(initial&&active.connected&&active.updated!==waiting?.updated)pick(active.id)
    }
  },[active,busy,link,waiting,pending,initial,pick])
  useEffect(()=>{
    if(!link)return
    const t=setTimeout(()=>{oauth('');track(undefined);void mutate()},610000)
    return ()=>clearTimeout(t)
  },[link,mutate])
  function view(next:string){
    select(next);label(directory[next]?.title||'');fail('');oauth('');track(undefined);preview(undefined);setURL('');transport('http')
  }
  async function install(reconnect?:Installed,discovery?:string){
    wait(true);fail('')
    try{
      const provider=reconnect?.provider??(custom?'':detail)
      const body=reconnect?{discovery}:custom?{title,url:address.trim(),transport:mode,discovery}:{title,provider,discovery}
      const r=await api<Discovery|{id?:string;url?:string}>(reconnect?'/connectors/'+reconnect.id+'/reconnect':'/connectors','POST',body)
      if('discovery' in r){preview({...r,reconnect});return}
      preview(undefined)
      if(r.url){
        const u=new URL(r.url)
        if(u.origin!=='https://www.waxbyte.com'||(discovery?!/^\/bot\/apps\/mcp-auto-[a-f0-9]{24}\/start$/.test(u.pathname):
          u.pathname!=='/bot/apps/mcp-'+provider+'/start'))throw Error('Invalid authorization URL')
        track({name:reconnect?.title||title.trim(),updated:reconnect?.updated,provider})
        oauth(r.url);window.open(r.url,'_blank','noopener,noreferrer')
      }
      await mutate()
      if(r.id&&!r.url&&initial)pick(r.id)
      else if(r.id)view(r.id)
    }catch(e){
      preview(undefined)
      const msg=e instanceof Error?e.message:''
      const reasons:Record<string,string>={
        issuer_not_approved:tr('授权域名尚未受信任','Unapproved authorization domain'),
        registration_required:tr('服务商需要预注册客户端','Provider requires client registration'),
        pkce_required:tr('服务商不支持 S256','Provider does not support S256'),
        expired:tr('连接信息已过期，请重试','Connection details expired. Try again.')}
      fail(msg.startsWith('OAuth: ')?reasons[msg.slice(7)]||tr('无法确认授权信息，请检查 MCP 地址','Cannot verify authorization. Check the MCP address.'):
        msg||tr('连接失败','Connection failed'))
    }finally{wait(false)}
  }
  async function remove(id:string){
    wait(true);fail('')
    try{await api('/connectors/'+id,'DELETE');await mutate();view('');choose('installed')}
    catch{fail(tr('未能移除','Could not remove'))}finally{wait(false)}
  }
  const owned=(app?installed.filter(x=>x.provider===detail):chosen?[chosen]:[])
  function row(x:Installed){
    return <button type="button" key={x.id} onClick={()=>compact?pick(x.id):view(x.id)}>
      <Brand id={x.provider}><Plug size={18}/></Brand><span><b>{x.title}</b><small>{x.connected?x.tools.length+tr(' 个工具',' tools'):x.authStatus?authLabel[x.authStatus]:tr('尚未授权','Needs auth')}</small></span>
      {x.connected?<Check size={14}/>:<ChevronRight size={14}/>}</button>
  }
  if(compact)return <div className={s.compact}>{mine.filter(x=>x.connected).map(row)}</div>
  function shelf(title:string,ids:string[],key:string){
    const visible=ids.filter(k=>directory[k]&&matches([k,directory[k].title,directory[k].source,keywords(k)].join(' ')))
    if(!visible.length)return null
    const preview=!query&&section==='all'
    return <div className={s.shelf} key={key}><div className={s.heading}><b>{title}</b>
      {preview&&visible.length>6&&<button onClick={()=>choose(key)}>{tr('查看全部','See all')} <ChevronRight size={14}/></button>}</div>
      <div className={s.grid}>{visible.slice(0,preview?6:undefined).map(id=>{
        const x=directory[id],ready=installed.some(r=>r.provider===id&&r.connected)
        return <button key={id} onClick={()=>view(id)}><Tile item={x} id={id}/><span><b>{x.title}</b><small>{publicApps.includes(id)?tabs.public:data?.oauth?.includes(id)?tabs.oauth:new URL(x.url).hostname}</small></span>
          {ready?<Check size={16}/>:<Plus size={16}/>}</button>
      })}</div></div>
  }
  const show=(key:string)=>section==='all'||section===key
  const list=Object.keys(directory)
  const recommendations=suggested(draft.slice(0,1200),list).slice(0,6)
  const prompts=skills.data?.filter(v=>matches(v.prompt))||[]
  const device=[
    ...(getDesktopBridge()?.computer?[['Computer Use','/computer ']]:[]),
    ...(local?.liveBrowser?[[tr('浏览器','Browser'),'/live ']]:[]),
    ...(local?.localDsh?[[tr('文件','Files'),tr('在本机查看文件：','Inspect local files: ')],
      ['MCP · stdio',tr('请使用 mcp_list 列出已配置的本机 MCP 工具，不执行任何操作。','List configured local MCP tools using mcp_list without running any actions.')]]:[])
  ]
  return <dialog ref={modal} aria-label={tr('连接应用','Connect apps')} className={s.modal}
    onCancel={close} onClick={e=>{if(e.target===modal.current)close?.()}}>
    <div className={s.wrap}>
      <div className={s.top}>
        {detail&&<button aria-label={tr('返回','Back')} disabled={busy} onClick={()=>view('')}><ArrowLeft size={19}/></button>}
        <strong>{detail==='local'?tr('本机 MCP','Local MCP'):detail?chosen?.title||app?.title||tr('自定义连接器','Custom connector'):tr('连接应用','Connect apps')}</strong>
        <button aria-label={tr('关闭','Close')} onClick={close}><X size={20}/></button>
      </div>
      {!detail&&<>
        <div className={s.controls}><label><Search size={17}/><input autoFocus type="search" placeholder={tr('在应用和技能中搜索','Search apps and skills')} value={filter} onChange={e=>search(e.target.value)}/></label>
          {template&&<button onClick={template}><LayoutGrid size={16}/>{tr('Bot 模板','Bot templates')}</button>}</div>
        <div className={s.tabs} role="group" aria-label={tr('应用分类','App categories')} onKeyDown={e=>{
          const buttons=Array.from(e.currentTarget.querySelectorAll('button'))
          const i=buttons.indexOf(e.target as HTMLButtonElement)
          if(i<0||e.altKey||e.metaKey||e.ctrlKey)return
          const index=({Home:0,End:buttons.length-1,ArrowRight:(i+1)%buttons.length,
            ArrowLeft:(i+buttons.length-1)%buttons.length} as Record<string,number>)[e.key]
          if(index===undefined)return
          e.preventDefault()
          const next=buttons[index]
          next.focus()
          next.click()
        }}>{Object.entries(tabs).map(([key,name])=>
          <button key={key} aria-pressed={section===key} onClick={e=>{
            choose(key)
            e.currentTarget.scrollIntoView({block:'nearest',inline:'nearest'})
          }}>{name}</button>)}</div>
      </>}
      <div className={s.scroll} key={section+detail}>
        {(unavailable||data&&!Array.isArray(data.installed))&&<button onClick={()=>void mutate()}>{tr('目录加载失败，重试','Reload catalog')}</button>}
        {review?<div className={s.detail}>
          <b>{review.reconnect?.title||title}</b>
          <div className={s.consent}>
            <small>{tr('服务地址','Service')}</small><strong>{review.resource}</strong>
            <small>{tr('授权服务','Authorization server')} · {review.registration.toUpperCase()} · PKCE</small>
            <strong>{review.issuer}</strong>
            <small>{tr('申请权限','Requested permissions')}</small>
            {review.scope||tr('以服务商授权页为准','Shown by the provider')}
            {review.scope==='data:read_write'&&<b>{tr('包含读写权限','Includes write access')}</b>}
          </div>
          <button className={s.dark} disabled={busy} onClick={()=>install(review.reconnect,review.discovery)}>
            <ExternalLink size={15}/>{tr('继续在浏览器中授权','Continue in browser')}</button>
          <button disabled={busy} onClick={()=>preview(undefined)}>{tr('取消','Cancel')}</button>
        </div>:detail==='local'&&local?.botMcp?<LocalMcp bridge={local.botMcp} token={token} tr={tr} insert={insert}/>:detail?<div className={s.detail}>
          {app&&<><Tile item={app} id={detail}/><b>{app.title}</b><small>{app.url} · {app.source}</small></>}
          {owned.map(x=><div key={x.id} className={s.account}>
            <b>{x.title}</b><small>{x.transport.toUpperCase()} · {x.url}</small>
            {x.interactive&&<small>{tr('支持交互式卡片','Interactive cards')}</small>}
            {x.authStatus&&<small role="status">{authLabel[x.authStatus]}{x.connected&&tr(' · 保留原连接',' · Previous connection kept')}</small>}
            {x.connected?<><div className={s.tools}>{x.tools.map(t=><code key={t}>{t}</code>)}</div>
              <button className={s.dark} disabled={busy} onClick={()=>pick(x.id)}>{tr('在对话中使用','Use in chat')}<ArrowUpRight size={15}/></button></>:
              !x.authStatus&&<small>{tr('需要授权','Needs authorization')}</small>}
            {x.connected&&<ConnectionCheck api={api} tr={tr} path={'/connectors/'+x.id}/>}
            {(x.oauth||data?.oauth?.includes(x.provider))&&<button disabled={busy} onClick={()=>install(x)}>{tr('重新授权','Reconnect')}</button>}
            <button disabled={busy} onClick={()=>void remove(x.id)}><Unplug size={14}/>{tr('移除连接','Remove connection')}</button>
          </div>)}
          {(app||custom)&&<>
            <label>{tr('连接名称','Connection name')}<input value={title} maxLength={50} onChange={e=>label(e.target.value)}/></label>
            {installed.some(x=>x.title===title.trim())&&<small>{tr('名称已使用，请为其他账号换一个名称','Name in use. Choose a different name for another account.')}</small>}
            {custom&&<>
              <label>{tr('传输方式','Transport')}<select value={mode} onChange={e=>transport(e.target.value)}>
                <option value="http">Streamable HTTP</option><option value="sse">SSE</option></select></label>
              <label>{tr('服务地址','Server URL')}<input type="url" placeholder="https://example.com/mcp" value={address} onChange={e=>setURL(e.target.value)}/></label>
            </>}
            <button className={s.dark} disabled={busy||!title.trim()||custom&&!address.startsWith('https://')||installed.some(x=>x.title===title.trim())}
              onClick={()=>install()}>{busy?<LoaderCircle size={16}/>:data?.oauth?.includes(detail)?tr('在浏览器中授权','Authorize in browser'):tr('连接并获取工具','Connect and discover tools')}</button>
          </>}
          {link&&active?.authStatus==='waiting'&&!owned.includes(active)&&<small role="status">{authLabel.waiting}</small>}
          {link&&active?.authStatus!=='waiting'&&<a href={link} target="_blank" rel="noreferrer">{tr('继续在浏览器中授权','Continue in browser')} <ExternalLink size={15}/></a>}
          {error&&<p role="alert">{error}</p>}
        </div>:<>
          {(section==='installed'||section==='all')&&!!mine.length&&<div className={s.shelf}><b>{tabs.installed}</b><div className={s.grid}>{mine.map(row)}</div></div>}
          {section==='all'&&!query&&shelf(recommendations.length?tr('与你的消息相关','Suggested for your message'):tr('为你推荐','Featured'),recommendations.length?recommendations:['learn','context7','deepwiki','cloudflare-docs','draw-io','excalidraw'],'featured')}
          {children?.(section,query)}
          {section==='public'&&shelf(tabs.public,publicApps,'public')}
          {section==='oauth'&&shelf('MCP · OAuth',data?.oauth||[],'oauth')}
          {show('device')&&device.some(([name])=>matches(name))&&<div className={s.shelf}><b>{tabs.device}</b><div className={s.grid}>
            {device.filter(([n])=>matches(n)).map(([n,p])=><button key={n} onClick={()=>local?.botMcp&&n==='MCP · stdio'?view('local'):insert?.(p)}><Monitor size={18}/>{n}</button>)}
          </div></div>}
          {Object.keys(tabs).filter(k=>k!=='all'&&show(k)).map(k=>shelf(tabs[k],list.filter(id=>directory[id].category===k),k))}
          {(section==='installed'||show('skills'))&&!!prompts.length&&<div className={s.shelf}><b>{tabs.skills}</b>
            <div className={s.grid}>{prompts.map(x=><button key={x.id} onClick={()=>insert?.(x.prompt)}><BookOpen size={16}/><span>{x.prompt.slice(0,75)}</span></button>)}</div></div>}
        </>}
      </div>
      {!detail&&<div className={s.bottom}><button onClick={()=>view('custom')}><Plus size={16}/>{tr('添加自定义连接器','Add custom connector')}</button>
        {local?.botMcp&&<button onClick={()=>view('local')}><Monitor size={16}/>{tr('本机 MCP','Local MCP')}</button>}</div>}
    </div>
  </dialog>
}
