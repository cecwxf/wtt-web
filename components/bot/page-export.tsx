import {useState} from 'react'
import {CalendarDays,Mail,Download} from 'lucide-react'
import type {Tr} from './model'
import s from './bot.module.css'

function save(name:string,content:string,type:string){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([content],{type}))
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function encode(text:string){
  const bytes=new TextEncoder().encode(text)
  let data=''
  for(let i=0;i<bytes.length;i+=8192)data+=String.fromCharCode(...Array.from(bytes.subarray(i,i+8192)))
  return btoa(data)
}
function mail(title:string,text:string){
  const words=Array.from(title.replace(/[\r\n]+/g,' ')).reduce<string[]>((list,c)=>{
    if(!list.length||encode(list[list.length-1]+c).length>52)list.push(c)
    else list[list.length-1]+=c
    return list
  },[])
  return ['X-Unsent: 1','Subject: '+words.map(w=>'=?UTF-8?B?'+encode(w)+'?=').join('\r\n '),
    'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',
    encode(text).match(/.{1,76}/g)?.join('\r\n')||'',''].join('\r\n')
}
function event(id:string,title:string,text:string,start:Date,end:Date){
  const escape=(v:string)=>v.replace(/[\\;,]/g,'\\$&').replace(/\r\n?|\n/g,'\\n')
  const utc=(d:Date)=>d.toISOString().replace(/[-:]/g,'').split('.')[0]+'Z'
  const fold=(line:string)=>{
    let width=0,out=''
    const encoder=new TextEncoder()
    for(const c of line){
      const n=encoder.encode(c).length
      if(width+n>75){out+='\r\n ';width=1}
      out+=c;width+=n
    }
    return out
  }
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//WTT//Bot//EN','BEGIN:VEVENT',
    'UID:'+id+'@wtt.sh','DTSTAMP:'+utc(new Date()),'DTSTART:'+utc(start),'DTEND:'+utc(end),
    'SUMMARY:'+escape(title),'DESCRIPTION:'+escape(text),'END:VEVENT','END:VCALENDAR',''].map(fold).join('\r\n')
}
export function PageExport({tr,id,title,answer}:{tr:Tr;id:string;title:string;answer:string}){
  const [mode,choose]=useState<'mail'|'calendar'>()
  const [subject,name]=useState(title)
  const [body,edit]=useState(answer)
  const [start,from]=useState('')
  const [end,to]=useState('')
  return <section className={s.lesson}>
    <button title={tr('下载 Markdown','Download Markdown')} onClick={()=>save('page.md',answer,'text/markdown')}><Download size={16}/></button>
    <button title={tr('邮件草稿','Email draft')} aria-pressed={mode==='mail'} onClick={()=>choose(mode==='mail'?undefined:'mail')}><Mail size={16}/></button>
    <button title={tr('日历事件','Calendar event')} aria-pressed={mode==='calendar'} onClick={()=>choose(mode==='calendar'?undefined:'calendar')}><CalendarDays size={16}/></button>
    {mode&&<>
      <input aria-label={tr('主题','Subject')} maxLength={100} value={subject} onChange={e=>name(e.target.value)}/>
      <textarea aria-label={tr('内容','Body')} value={body} onChange={e=>edit(e.target.value)}/>
      {mode==='mail'?<button disabled={!subject.trim()} onClick={()=>save('draft.eml',mail(subject,body),'message/rfc822')}>{tr('下载邮件草稿','Download email draft')}</button>:<>
        <small>{Intl.DateTimeFormat().resolvedOptions().timeZone}</small>
        <label>{tr('开始','Start')}<input type="datetime-local" value={start} onChange={e=>from(e.target.value)}/></label>
        <label>{tr('结束','End')}<input type="datetime-local" value={end} onChange={e=>to(e.target.value)}/></label>
        <button disabled={!subject.trim()||!(new Date(end)>new Date(start))} onClick={()=>save('event.ics',event(id,subject,body,new Date(start),new Date(end)),'text/calendar')}>{tr('下载日程','Download event')}</button>
      </>}
    </>}
  </section>
}
