import {useEffect,useRef,useState} from 'react'
import {AppWindow, Link2, Download, FileText, FileAudio, Film, ImageIcon, LoaderCircle, Paperclip, X} from 'lucide-react'
import useSWR from 'swr'
import dynamic from 'next/dynamic'
import {useBotRequest,type BotRequest} from './transport'
import type {Api,Run,Tr,WindowReference} from './model'
import s from './bot.module.css'
import Markdown from './markdown'

const PdfViewer=dynamic(()=>import('@/components/ui/pdf-viewer'),{ssr:false})
const previewTypes:Record<string,string>={
  png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',bmp:'image/bmp',avif:'image/avif',
  mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm',ogg:'audio/ogg',wav:'audio/wav',mp3:'audio/mpeg',
  pdf:'application/pdf',txt:'text/plain',log:'text/plain',json:'text/plain',csv:'text/plain',tsv:'text/plain',
  md:'text/markdown',markdown:'text/markdown',yaml:'text/plain',yml:'text/plain',xml:'text/plain',html:'text/html',htm:'text/html',
  css:'text/plain',js:'text/plain',ts:'text/plain',tsx:'text/plain',py:'text/plain',sql:'text/plain',
}
function previewType(name:string){
  const ext=name.split('.').at(-1)?.toLowerCase()||''
  return Object.prototype.hasOwnProperty.call(previewTypes,ext)?previewTypes[ext]:undefined
}
const textLimit=512*1024
const office=/\.(docx?|pptx?|xlsx?|odt|ods|odp|wps|et|dps)$/i
export function PagePreview({html,title}:{html:string;title:string}){
  const policy="default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"
  return <iframe className={s.pagePreview} title={title} sandbox="" referrerPolicy="no-referrer"
    srcDoc={'<meta http-equiv="Content-Security-Policy" content="'+policy+'">'+html.replace(/<meta\b[^>]*>/gi,'')}/>
}

type Preview={name:string;mime:string;url?:string;text?:string;excerpt?:boolean;converted?:boolean}
function PreviewDialog({item,tr,close}:{item:Preview;tr:Tr;close:()=>void}){
  const viewer=useRef<HTMLDialogElement>(null)
  useEffect(()=>{viewer.current?.showModal()},[])
  return <dialog ref={viewer} aria-label={tr('预览 ','Preview ')+item.name} className={s.viewer} onClose={close}
    onClick={e=>{if(e.target===viewer.current)viewer.current?.close()}}>
    <div><span title={item.name}>{item.name}</span>
      {item.url&&!item.converted&&<a href={item.url} download={item.name} title={tr('下载原件','Download original')}
        aria-label={tr('下载原件','Download original')}><Download size={18}/></a>}
      <button onClick={()=>viewer.current?.close()} aria-label={tr('关闭','Close')}><X size={18}/></button></div>
    {item.excerpt&&<small>{tr('文本摘录','Text excerpt')}</small>}
    {item.mime==='application/pdf'&&item.url?<div className={s.documentPreview}><PdfViewer url={item.url}/></div>:
     item.mime==='text/html'?<PagePreview title={item.name} html={item.text||''}/>:
     item.mime==='text/markdown'?<div className={s.textPreview}><Markdown text={item.text||''}/></div>:
     item.mime.startsWith('text/')?<pre className={s.textPreview}>{item.text}</pre>:
     item.mime.startsWith('video/')?<video controls playsInline src={item.url}/>:
     item.mime.startsWith('audio/')?<audio controls src={item.url}/>:
     <img alt={item.name} src={item.url}/>}
  </dialog>
}

export function TextAttachment({name,text,tr,excerpt=true}:{name:string;text:string;tr:Tr;excerpt?:boolean}){
  const [open,show]=useState(false)
  return <>
    <button type="button" className={s.previewAttachment} onClick={()=>show(true)} title={tr('预览 ','Preview ')+name}>
      <FileText size={16}/><span>{name}</span>
    </button>
    {open&&<PreviewDialog tr={tr} item={{name,text,mime:previewType(name)==='text/markdown'?'text/markdown':'text/plain',excerpt}}
      close={()=>show(false)}/>}
  </>
}

export type Reference = {name:string; content:string; source?:string; partial?:boolean; upload_id?:string; size?:number; saved?:boolean
  context?:WindowReference;icon?:string;localPicture?:File
  kind?:string; readable?:boolean; visual?:boolean; preview?:File}
const MB=1024**2
const sizeText=(n:number)=>n>=1024*MB?(n/(1024*MB)).toFixed(2)+' GB':n>=MB?(n/MB).toFixed(1)+' MB':Math.ceil(n/1024)+' KB'
const endpoint=(root:string,id:string)=>'/bot'+root+'/uploads/'+id

export function useUploads(root:string,api:Api,tr:Tr,refs:Reference[],
  setRefs:(items:Reference[])=>void,warn:(text:string)=>void,enabled:boolean){
  const request=useBotRequest()
  const active=useRef<AbortController|null>(null)
  const [progress,setProgress]=useState<{name:string;percent:number}>()
  const [dragging,drag]=useState(false)
  useEffect(()=>{
    setProgress(undefined)
    drag(false)
    setRefs([])
    return ()=>{active.current?.abort();active.current=null}
  },[root,setRefs])
  async function add(files:File[],source?:Reference,deferred=false){
    drag(false)
    if(!files.length)return
    if(!enabled||active.current)return warn(tr('请在普通对话中等待上传完成','Use a private chat and finish the current upload first'))
    const ctrl=active.current=new AbortController()
    const next=deferred?refs.filter(x=>!x.localPicture):source?[...refs,source]:refs.slice(),errors:string[]=[]
    const uploaded:{name:string;upload_id:string}[]=[]
    warn('')
    try{
      for(const file of files){
        if(ctrl.signal.aborted)break
        if(next.length>=20){errors.push(tr('每条消息最多 20 个附件','Maximum 20 files per message'));break}
        let name=file.name.trim()||'file'
        if(!file.size||name.length>160){
          errors.push(name+': '+(!file.size?tr('空文件','Empty file'):tr('文件名过长','Filename too long')))
          continue
        }
        const dot=name.lastIndexOf('.'),base=dot>0?name.slice(0,dot):name,ext=dot>0?name.slice(dot):''
        for(let i=2;next.some(x=>x.name===name);i++)name=base.slice(0,154-ext.length)+' ('+i+')'+ext
        let pending=''
        try{
          setProgress({name,percent:0})
          const info=await api<{id:string;chunk:number;kind:string}>(root+'/uploads','POST',{name,size:file.size})
          pending=root+'/uploads/'+info.id
          if(!Number.isSafeInteger(info.chunk)||info.chunk<=0)throw Error(tr('上传配置无效','Invalid upload configuration'))
          for(let offset=0;offset<file.size;offset+=info.chunk){
            const body=file.slice(offset,offset+info.chunk)
            for(let attempt=0;;attempt++){
              try{
                const res=await request(endpoint(root,info.id)+'?offset='+offset,{
                  method:'PUT',body,signal:ctrl.signal,headers:{'Content-Type':'application/octet-stream'}})
                if(res.status===401||res.status===403)throw new AccessDenied(tr('无法访问附件','Attachment access denied'))
                if(!res.ok||(await res.json()).offset!==offset+body.size)throw Error(tr('上传失败','Upload failed')+' ('+res.status+')')
                break
              }catch(e){
                if(ctrl.signal.aborted||attempt>=2||e instanceof AccessDenied)throw e
                await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)))
              }
            }
            if(ctrl.signal.aborted)break
            setProgress({name,percent:Math.floor(100*(offset+body.size)/file.size)})
          }
          if(ctrl.signal.aborted)break
          const parsed=await api<Pick<Reference,'readable'|'partial'|'visual'>>(pending+'/finish','POST',{})
          if(ctrl.signal.aborted)break
          next.push({name,content:'',upload_id:info.id,size:file.size,kind:info.kind,...parsed,
            preview:previewType(name)||info.kind==='image'&&parsed.visual?file:undefined})
          if(deferred)uploaded.push({name,upload_id:info.id})
          else setRefs(next.slice())
          pending=''
        }catch(e){
          if(!ctrl.signal.aborted)errors.push(name+': '+(e instanceof Error?e.message:tr('上传失败','Upload failed')))
        }finally{
          if(pending)void api(pending,'DELETE').catch(()=>{})
        }
      }
      if(deferred){
        if(ctrl.signal.aborted||errors.length||uploaded.length!==files.length){
          for(const file of uploaded)void api(root+'/uploads/'+file.upload_id,'DELETE').catch(()=>{})
          throw Error(errors[0]||tr('上传已取消，草稿已保留','Upload cancelled. Draft kept.'))
        }
        const byName=new Map(next.map(x=>[x.name,x]))
        setRefs(refs.map(x=>byName.get(x.name) || x))
        return uploaded
      }
    }finally{
      if(active.current===ctrl){
        active.current=null
        setProgress(undefined)
        if(errors.length)warn(errors.slice(0,3).join(' · ')+(errors.length>3?' …':''))
      }
    }
  }
  function remove(item:Reference){
    setRefs(refs.filter(x=>x!==item))
    if(item.upload_id&&!item.saved)void api(root+'/uploads/'+item.upload_id,'DELETE').catch(()=>{})
  }
  async function sendPictures(){
    const result=await add(refs.flatMap(f=>f.localPicture?[f.localPicture]:[]),undefined,true)
    if(!result)throw Error(tr('引用尚未上传','Reference not uploaded'))
    return result
  }
  return {add,sendPictures,remove,dragging,drag,reading:!!progress,bar:progress&&
    <div role="status" className={s.transfer}><span>{progress.name}</span><progress max="100" value={progress.percent}/>
      {progress.percent===100?tr('解析中','Processing'):progress.percent+'%'}
      <button type="button" aria-label={tr('取消上传','Cancel upload')} onClick={()=>active.current?.abort()}><X size={14}/></button>
    </div>}
}

class AccessDenied extends Error {}

export function Thumb({item}:{item:Reference}){
  const [src,set]=useState('')
  useEffect(()=>{
    if(!item.preview||item.kind!=='image')return
    const url=URL.createObjectURL(item.preview)
    set(url)
    return ()=>URL.revokeObjectURL(url)
  },[item.preview,item.kind])
  const Icon=item.kind==='video'?Film:item.kind==='audio'?FileAudio:item.kind==='image'?ImageIcon:FileText
  return src?<img className={s.thumb} src={src} alt=""/>:<Icon size={15}/>
}

export function WindowCard({item,icon,tr,remove,disabled}:{item:WindowReference;icon?:string;tr:Tr;remove?:()=>void;disabled?:boolean}){
  const dialog=useRef<HTMLDialogElement>(null)
  const domain=item.url?new URL(item.url).hostname:''
  const title=item.title||domain||item.app
  const label=[item.app,domain||item.title].filter(Boolean).join(' · ')
  const target=item.element
  const roles:Record<string,string>={link:'链接',button:'按钮',cell:'单元格',column:'列',row:'行',table:'表格',heading:'标题',checkbox:'复选框',tab:'标签页',image:'图片',text:'文本'}
  const localRole=(role:string)=>tr(roles[role]||role,role)
  const badge=icon?<img src={icon} alt="" width={23} height={23}/>:domain?<Link2 size={18}/>:<AppWindow size={18}/>
  return <div className={s.windowCard}>
    <button type="button" data-window-card data-window-url={item.url} aria-label={tr('预览 ','Preview ')+label}
      title={title} onClick={()=>dialog.current?.showModal()}>
      {badge}<span><b>{title}</b><small>{[item.app,item.title&&domain].filter(Boolean).join(' · ')}</small></span>
    </button>
    {remove&&<button type="button" aria-label={tr('移除 ','Remove ')+label} disabled={disabled} onClick={remove}><X size={14}/></button>}
    <dialog className={s.windowDetail} ref={dialog} aria-label={title} onClose={e=>{
      if(remove)e.currentTarget.closest('[data-companion] footer')?.querySelector<HTMLTextAreaElement>('[data-bot-input]')?.focus({preventScroll:true})
    }} onClick={e=>{if(e.target===dialog.current)dialog.current.close()}}>
      <section>
        <header>{badge}<span>{item.app}</span><button type="button" onClick={()=>dialog.current?.close()} aria-label={tr('关闭','Close')}><X size={16}/></button></header>
        <strong>{title}</strong>
        {item.url&&<a href={item.url} target="_blank" rel="noreferrer">{item.url}</a>}
        {target&&<div>
          <small>{[...(target.ancestors||[]).map(v=>v.replace(/^[a-z]+/,localRole)),localRole(target.role)].join(' › ')}</small>
          {target.label&&<div>{target.label}</div>}
          {target.link&&<a href={target.link} target="_blank" rel="noreferrer">{target.link}</a>}
          {!!target.row_cells?.length&&<table aria-label={tr('所在行','Selected row')}><tbody>
            {target.row_cells.map(({column,text},i)=><tr key={i}><th scope="row">{column}</th><td>{text}</td></tr>)}
          </tbody></table>}
        </div>}
        {item.selected&&<small>{tr('选中文字','Selected text')}</small>}
        {item.text&&<blockquote>{item.text}</blockquote>}
        {!item.url&&!item.text&&!target&&<p>{tr('仅获取到窗口标题。可拖动框选内容。','Only the window title is available. Drag to select content.')}</p>}
      </section>
    </dialog>
  </div>
}

export function DraftAttachment({item,tr,remove,disabled,fail,displayName=item.name}:{item:Reference;tr:Tr;remove:()=>void;disabled:boolean;fail:(e:unknown)=>void;displayName?:string}){
  const [preview,show]=useState<Preview>()
  const [opening,start]=useState(false)
  const file=item.preview, mime=previewType(item.name)
  useEffect(()=>{
    if(!opening||!file||!mime)return
    let live=true
    const url=URL.createObjectURL(file.slice(0,file.size,mime))
    const text=mime.startsWith('text/')?file.slice(0,textLimit).text():Promise.resolve(undefined)
    void text.then(value=>{
      if(live)show({name:item.name,mime,url,text:value,excerpt:value!==undefined&&file.size>textLimit})
    }).catch(error=>{if(live){start(false);fail(error)}})
    return ()=>{live=false;URL.revokeObjectURL(url)}
  },[opening,file,mime,item.name,fail])
  if(item.context)return <WindowCard item={item.context} icon={item.icon} tr={tr} disabled={disabled} remove={remove}/>
  const title=tr('预览 ','Preview ')+displayName
  const label=<><Thumb item={item}/><span>{displayName}</span>
    {item.localPicture&&item.kind==='file'&&tr(' · 原文档',' · Saved document')}
    {item.readable===false?(item.visual?tr(' · 首帧',' · Frame'):tr(' · 仅原件',' · Original only')):
      item.partial&&(['video','audio'].includes(item.kind||'')?tr(' · 前 30 秒',' · First 30s'):tr(' · 节选',' · Excerpt'))}</>
  return <div className={s.draftFile}>
    {file&&mime?<button type="button" data-picture-preview={item.localPicture?true:undefined} aria-label={title} title={title} onClick={()=>start(true)}>{label}</button>:<div>{label}</div>}
    <button type="button" aria-label={tr('移除 ','Remove ')+displayName} title={tr('移除 ','Remove ')+displayName}
      disabled={disabled} onClick={remove}><X size={14}/></button>
    {preview&&<PreviewDialog item={preview} tr={tr} close={()=>{
      show(undefined);start(false)
      if(item.localPicture)document.querySelector<HTMLTextAreaElement>('[data-companion] footer textarea[data-bot-input]')?.focus({preventScroll:true})
    }}/>}
  </div>
}

type Upload=NonNullable<Run['attachments']>[number]
export function UploadLibrary({api,tr,root,token,fail,add}:{api:Api;tr:Tr;root:string;token:string;fail:(e:unknown)=>void;add?:(item:Reference)=>void}){
  const {data,error,mutate}=useSWR<(Upload & {readable:boolean;visual:boolean})[]>(['uploaded',token,root],()=>api(root+'/uploads'),{dedupingInterval:0})
  const [query,search]=useState('')
  const [limit,more]=useState(12)
  if(error)return <button onClick={()=>void mutate()}>{tr('重新加载附件','Retry loading files')}</button>
  if(!data?.length)return null
  const results=data.filter(x=>x.name.toLowerCase().includes(query.toLowerCase()))
  return <section className={s.catalog}>
    <small>{tr('已上传 · 原件保留 30 天','Uploads · originals retained for 30 days')}</small>
    {data.length>5&&<label><input type="search" value={query} onChange={e=>search(e.target.value)} placeholder={tr('搜索附件','Search uploads')}/></label>}
    {results.slice(0,limit).map(f=><div key={f.upload_id} className={s.savedFile}>
      <Originals files={[f]} root={root} tr={tr} fail={fail}/>
      {add&&<button type="button" title={tr('再次引用','Attach again')} aria-label={tr('再次引用 ','Attach again ')+f.name}
        onClick={()=>add({...f,saved:true,content:''})}><Paperclip size={15}/></button>}
    </div>)}
    {results.length>limit&&<button onClick={()=>more(limit+12)}>{tr('更多','More')}</button>}
  </section>
}

// The desktop credential never goes to the edge. A ticket authorizes just one window.
async function readOriginal(request:BotRequest,path:string,size:number,signal:AbortSignal,
  consume:(bytes:Uint8Array<ArrayBuffer>,offset:number)=>Promise<void>,errorText:string){
  let written=0,failures=0,direct=true
  while(written<size){
    const ctrl=new AbortController()
    const abort=()=>ctrl.abort()
    if(signal.aborted)throw new DOMException('Cancelled','AbortError')
    signal.addEventListener('abort',abort,{once:true})
    let timer=setTimeout(abort,30000)
    let writing=false
    try{
      let end=size,response:Response|undefined
      if(direct){
        const ticket=await request(path+'/window?offset='+written,{method:'POST',signal:ctrl.signal})
        if(ticket.status===404||ticket.status===405)direct=false
        else if(!ticket.ok)throw Error(errorText)
        else{
          const w=await ticket.json()
          if(!w)direct=false
          else{
            if(!Number.isSafeInteger(w.end)||w.end<=written||w.end>size||
                new URL(w.url).origin!=='https://bot-relay.ai-puppet.com')throw Error(errorText)
            end=w.end
            response=await fetch(w.url,{signal:ctrl.signal,credentials:'omit',redirect:'error',
              referrerPolicy:'no-referrer',headers:{'X-Expires':String(w.expires),'X-End':String(end),'X-Signature':w.signature}})
          }
        }
      }
      if(!response){
        response=await request(path,{signal:ctrl.signal,headers:written?{Range:'bytes='+written+'-'}:{}})
        if(written&&(response.status!==206||!response.headers.get('Content-Range')?.startsWith('bytes '+written+'-')))throw Error(errorText)
      }
      if(!response.ok||!response.body)throw Error(errorText)
      const reader=response.body.getReader()
      while(written<end){
        clearTimeout(timer)
        timer=setTimeout(abort,30000)
        const part=await reader.read()
        if(part.done||written+part.value.byteLength>end)throw Error(errorText)
        writing=true
        await consume(part.value,written)
        writing=false
        written+=part.value.byteLength
      }
      failures=0
    }catch(e){
      if(writing)throw e
      if(signal.aborted||++failures>2)throw Error(errorText)
      if(failures===2)direct=false
    }finally{
      clearTimeout(timer)
      signal.removeEventListener('abort',abort)
      ctrl.abort()
    }
  }
}

type CloudFile=NonNullable<Run['action']['outputs']>[number]
type CloudProps={api:Api;root:string;tr:Tr;fail:(e:unknown)=>void}
export function CloudLibrary({api,root,tr,fail}:CloudProps){
  const [open,toggle]=useState(false)
  const [limit,more]=useState(20)
  const {data,error,isLoading,mutate}=useSWR(open?['cloud-output',root,api]:null,()=>api<CloudFile[]>(root+'/outputs'),
    {revalidateOnFocus:false,shouldRetryOnError:false})
  return <details onToggle={e=>toggle(e.currentTarget.open)} className={s.cloudLibrary}>
    <summary>{tr('云端文件','Cloud files')} · /work</summary>
    {isLoading?<LoaderCircle size={16}/>:error?<button onClick={()=>void mutate()}>{tr('重新加载','Retry')}</button>:
      !data?.length?<small>{tr('暂无文件','No files yet')}</small>:
      <CloudOutputs files={data.slice(0,limit)} {...{api,root,tr,fail}}/>}
    {!!data&&data.length>limit&&<button onClick={()=>more(limit+20)}>{tr('更多','More')}</button>}
  </details>
}
export function CloudOutputs({files,run,api,root,tr,fail}:CloudProps&{files:CloudFile[];run?:string}){
  return <Originals {...{root,tr,fail}} files={files.map(f=>({name:f.path,size:f.size,cloud:f}))}
    prepare={file=>api<Upload>(root+'/outputs','POST',{path:file.path,version:file.version,run})}/>
}
export function Originals({files,root,tr,fail,prepare}:{files:(Upload&{cloud?:CloudFile})[];root:string;tr:Tr;fail:(e:unknown)=>void;prepare?:(f:CloudFile)=>Promise<Upload>}){
  const request=useBotRequest()
  const [pending,set]=useState('')
  const [percent,progress]=useState(0)
  const [preview,show]=useState<Preview>()
  const controller=useRef<AbortController|null>(null)
  useEffect(()=>()=>controller.current?.abort(),[])
  useEffect(()=>{
    if(preview?.url)return ()=>URL.revokeObjectURL(preview.url!)
  },[preview])
  async function load(file:Upload&{cloud?:CloudFile},view=false){
    if((!file.upload_id&&!file.cloud)||pending)return
    set(file.upload_id||file.name)
    progress(0)
    const ctrl=controller.current=new AbortController()
    try{
      // Preparing a cloud snapshot may outlive the click's user activation.
      const picker=(window as Window & {showSaveFilePicker?:(options:{suggestedName:string})=>Promise<FileSystemFileHandle>}).showSaveFilePicker
      const target=!view&&(file.size||0)>64*MB&&picker
        ?await picker.call(window,{suggestedName:file.name.split('/').pop()!}):undefined
      if(ctrl.signal.aborted)return
      const item=file.cloud&&prepare?await prepare(file.cloud):file
      if(!item.upload_id||ctrl.signal.aborted)return
      if(view&&office.test(item.name)){
        const pdf=await request(endpoint(root,item.upload_id)+'/preview',{signal:ctrl.signal})
        if(!pdf.ok)throw Error(tr('文档转换失败，可下载原件','Cannot preview. Download the original instead.'))
        const blob=await pdf.blob()
        if(!ctrl.signal.aborted)show({url:URL.createObjectURL(blob),name:item.name,mime:'application/pdf',converted:true})
        return
      }
      const size=item.size||0
      if(!size)throw Error(tr('原件不可用','Original unavailable'))
      const dst=await target?.createWritable()
      const parts:BlobPart[]=[]
      try{
        await readOriginal(request,endpoint(root,item.upload_id),size,ctrl.signal,async(bytes,offset)=>{
          if(dst)await dst.write(bytes)
          else parts.push(bytes)
          progress(Math.floor((offset+bytes.byteLength)*100/size))
        },tr('原件已过期或下载失败','Original expired or download failed'))
        if(dst){await dst.close();return}
      }catch(error){
        await dst?.abort().catch(()=>{})
        throw error
      }
      const blob=new Blob(parts)
      const mime=previewType(item.name)
      if(view&&mime){
        const isText=mime.startsWith('text/')
        const limit=mime==='text/html'?12*MB:textLimit
        const previewText=isText?await blob.slice(0,limit).text():undefined
        if(ctrl.signal.aborted)return
        show({url:URL.createObjectURL(blob.slice(0,blob.size,mime)),name:item.name,mime,text:previewText,
              excerpt:isText&&blob.size>limit})
      }else{
        const a=document.createElement('a')
        a.href=URL.createObjectURL(blob)
        a.download=item.name
        a.click()
        setTimeout(()=>URL.revokeObjectURL(a.href),60000)
      }
    }catch(e){if(!ctrl.signal.aborted&&!(e instanceof DOMException&&e.name==='AbortError'))fail(e)}finally{ctrl.abort();set('')}
  }
  return <div className={s.originals}>{files.map(f=>{
    if(f.window)return <WindowCard key={f.name} item={f.window} tr={tr}/>
    const expired=!!f.expires&&Date.parse(f.expires)<Date.now()
    const canPreview=(!!previewType(f.name)||office.test(f.name))&&(f.size||0)<=64*MB
    const key=f.upload_id||f.name
    const available=!!(f.upload_id||f.cloud)&&!expired
    return <div key={key}>
      <button type="button" disabled={!available||!!pending} onClick={()=>void load(f,canPreview)}
        title={(canPreview?tr('预览 ','Preview '):tr('下载 ','Download '))+f.name}><Thumb item={{...f,content:''}}/><span>{f.name}</span></button>
      <small>{expired?tr('已过期','Expired'):pending===key&&percent?percent+'%':f.size?sizeText(f.size):''}</small>
      {available&&<button type="button" disabled={!!pending} aria-label={tr('下载 ','Download ')+f.name}
        onClick={()=>void load(f)}>{pending===key?<LoaderCircle size={15}/>:<Download size={15}/>}</button>}
    </div>
  })}
  {preview&&<PreviewDialog item={preview} tr={tr} close={()=>show(undefined)}/>}</div>
}
