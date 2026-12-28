import type {ConnectorDirectory} from './market'

type Input={name:string;connect:boolean;diagram:boolean}
export function appRequest(text:string):Input|undefined{
  if(text.length>1200||/^(?:[@/]|.*(?:不要|不用|取消|断开|解除|别用|don't|do not|disconnect))/i.test(text))return
  const q=text.trim().replace(/^(?:请帮我|请|帮我|please\s+)\s*/i,'').toLowerCase()
  const link=/^(?:连接|接入|启用应用|添加应用|connect\s+(?:to\s+)?|add\s+(?:the\s+)?)/.exec(q)
  const use=/^(?:用|使用|通过|在|查询|搜索|查一下|查查|查看|看看|整理|汇总|总结|列出|检查|(?:use|using|search|look up|check|summarize|list|review)\s+)/.exec(q)
  const diagram=/^(?:画|绘制|生成|draw |create ).{0,48}(?:流程图|架构图|flowchart|diagram)/.test(q)
  if(!link&&!use&&!diagram)return
  const name=q.slice((link||use)?.[0].length||0).trim().replace(/^(?:(?:一下|我的|今天的?|明天的?|最近的?|my\s+)\s*)+/,'')
  if(!diagram&&!/^(?:[a-z0-9]|谷歌)/.test(name))return
  return {name,connect:!!link,diagram}
}

export function resolveApp(request:Input,apps:{id:string;connected:boolean;available?:boolean}[],directory:ConnectorDirectory){
  const {name,connect,diagram}=request
  const matches=(title:string)=>name.startsWith(title.toLowerCase())&&!/^[a-z0-9._/-]/.test(name.slice(title.length))
  const aliases:Record<string,string[]>={'draw-io':['draw.io','drawio'],learn:['microsoft learn'],
    'google-drive':['谷歌云盘','谷歌云端硬盘'],'google-calendar':['谷歌日历'],'microsoft-365':['office 365','outlook','onedrive'],
    'cypress-cloud':['cypress cloud'],atlassian:['jira','confluence'],gmail:['谷歌邮箱']}
  const choices=[...apps.map(a=>({native:true,key:a.id,title:a.id.replaceAll('-',' ')})),
    ...Object.entries(directory.directory).map(([key,v])=>({native:false,key,title:v.title}))]
  // Rank the actual matching alias, not the internal provider key (Microsoft vs Microsoft Learn).
  const best=choices.flatMap(app=>[app.key,app.title,...(aliases[app.key]||[])]
    .filter(matches).map(alias=>({app,length:alias.length}))).sort((a,b)=>b.length-a.length)[0]
  const app=best?.app||
    (diagram?choices.find(a=>a.key==='draw-io'):undefined)
  if(!app)return
  const {native,key,title}=app
  const installed=directory.installed.filter(x=>x.provider===key)
  const id=native?apps.find(a=>a.id===key&&a.available!==false&&a.connected)?.id:installed.length===1&&installed[0].connected?installed[0].id:undefined
  const exact=[key,title,...(aliases[key]||[])].some(alias=>alias.toLowerCase()===name.replace(/(?: app)?[。！!]*$/,''))
  return {native,key,title,id,connect:connect&&exact,installed}
}
