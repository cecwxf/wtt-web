import {siAtlassian,siCloudflare,siDiagramsdotnet,siDigitalocean,siExcalidraw,siFigma,siGithub,siGmail,siGooglecalendar,siGoogledrive,siLinear,siMiro,siNeon,siNotion,siPostman,siSentry,siStripe,siSupabase,siSvelte,siTodoist,siVercel,siWebflow,siNetdata,siResend,siAirbyte,siPagerduty,siSwagger} from 'simple-icons'
import type {ReactNode} from 'react'
import {siClickup,siIntercom} from 'simple-icons'
const marks:Record<string,{path:string;hex:string}>={
  atlassian:siAtlassian,cloudflare:siCloudflare,'cloudflare-docs':siCloudflare,'draw-io':siDiagramsdotnet,
  digitalocean:siDigitalocean,excalidraw:siExcalidraw,figma:siFigma,github:siGithub,gmail:siGmail,
  'google-calendar':siGooglecalendar,'google-drive':siGoogledrive,linear:siLinear,miro:siMiro,neon:siNeon,
  notion:siNotion,postman:siPostman,sentry:siSentry,stripe:siStripe,supabase:siSupabase,svelte:siSvelte,
  todoist:siTodoist,vercel:siVercel,webflow:siWebflow,netdata:siNetdata,resend:siResend,airbyte:siAirbyte,
  pagerduty:siPagerduty,swagger:siSwagger,clickup:siClickup,intercom:siIntercom
}
export function Brand({id,children}:{id:string;children:ReactNode}){
  const mark=marks[id]
  return mark?<i style={{background:'#fff',border:'1px solid #ddd',color:'#'+mark.hex}}>
    <svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor" aria-hidden><path d={mark.path}/></svg>
  </i>:children
}
const aliases:Record<string,string>={
  canva:'设计 海报 素材 演示文稿',clickup:'项目管理 任务 看板',intercom:'客户支持 客服 消息',
  supabase:'数据库 项目 组织', 'twelve-data':'市场 行情 财经',
  'draw-io':'流程图 架构图 画图 示意图 diagram flowchart mermaid',
  excalidraw:'白板 草图 画图 图表 图解 手绘 sketch diagram',
  'cloudflare-docs':'云端 技术文档 workers sandbox documentation',
  deepwiki:'源代码 源码 仓库 开源项目 仓库分析 github code repo architecture',
  context7:'开发文档 代码示例 文档库 api library documentation',
  learn:'微软 技术文档 云服务 azure microsoft 365 windows',
  sentry:'异常 错误 监控 排查 error issue',figma:'设计 原型 设计稿 图片 design',
  stripe:'收款 支付 账单 payment',atlassian:'项目管理 任务 jira confluence',
  postman:'接口 调试 api',todoist:'待办 提醒 任务',vercel:'部署 网站 deploy next.js',
  github:'代码 仓库 issue pr pull request',notion:'笔记 页面 知识库 文档',
  'google-drive':'网盘 文件 文档 云盘',gmail:'邮箱 邮件 收件箱','google-calendar':'日历 会议 日程',
  slack:'聊天 群组 消息','microsoft-365':'微软 邮箱 文档 outlook 日程 onedrive'
}
export function keywords(id:string){return aliases[id]||''}
export function suggested(text:string,ids:string[]){
  const input=text.toLowerCase()
  const score=(id:string)=>[id,...keywords(id).split(' ')].reduce((n,t)=>n+(t.length>1&&input.includes(t)?t.length:0),0)
  return ids.filter(id=>score(id)>0).sort((a,b)=>score(b)-score(a))
}
