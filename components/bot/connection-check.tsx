import {useState} from 'react'
import {Activity,CheckCircle2,LoaderCircle,TriangleAlert} from 'lucide-react'
import type {Api,Tr} from './model'
import s from './market.module.css'

type Report={status:string;phase:string;elapsedMs?:number;tools?:number;interactive?:number;protocol?:string;http?:number}

export function ConnectionCheck({api,path,tr}:{api:Api;path:string;tr:Tr}){
  const [report,set]=useState<Report>()
  const [busy,wait]=useState(false)
  const messages:Record<string,string>={
    ok:tr('连接正常','Connected'),changed:tr('服务端工具已变化，请重新连接','Tools changed. Reconnect to refresh.'),
    unavailable:tr('平台暂未开放','Not configured'),needs_auth:tr('需要重新授权','Reconnect to authorize'),
    denied:tr('权限不足，请检查授权范围','Check access permissions'),timeout:tr('服务超时，请重试','Timed out. Try again.'),
    rate_limited:tr('请求频繁，请稍后重试','Rate limited. Try again later.'),
    unverified:tr('无法确认账号授权','Could not confirm account access'),
    incompatible:tr('协议或工具列表不兼容','Incompatible protocol or tools'),
    unreachable:tr('服务暂时不可用','Service unavailable')}
  const phases:Record<string,string>={authorization:tr('账号授权','Authorization'),initialize:tr('初始化','Initialize'),
    tools:tr('工具发现','Tool discovery'),provider:tr('应用服务','Provider')}
  async function check(){
    wait(true);set(undefined)
    try{set(await api<Report>(path+'/diagnose','POST',{}))}
    catch(e){set({status:e instanceof Error&&e.message.includes('three seconds')?'rate_limited':'unreachable',phase:''})}
    finally{wait(false)}
  }
  return <div className={s.health}>
    <button type="button" disabled={busy} onClick={check}>
      {busy?<LoaderCircle size={15}/>:<Activity size={15}/>}{busy?tr('检查中…','Checking…'):tr('诊断连接','Check connection')}
    </button>
    {report&&<div role="status">
      {report.status==='ok'?<CheckCircle2 size={16}/>:<TriangleAlert size={16}/>}
      <span>{messages[report.status]||messages.unreachable}
        <small>{[phases[report.phase],report.http&&'HTTP '+report.http,report.protocol&&'MCP '+report.protocol,
          report.tools!==undefined&&report.tools+tr(' 个工具',' tools'),!!report.interactive&&report.interactive+tr(' 个交互工具',' interactive'),
          report.elapsedMs!==undefined&&report.elapsedMs+' ms'].filter(Boolean).join(' · ')}</small>
      </span>
    </div>}
  </div>
}
