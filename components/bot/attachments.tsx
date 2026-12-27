import {useEffect,useRef,useState} from 'react'
import {Download, FileText, FileAudio, Film, ImageIcon, LoaderCircle, Paperclip, X} from 'lucide-react'
import useSWR from 'swr'
import {CLIENT_WTT_API_BASE} from '@/lib/api/base-url'
import type {Api,Run,Tr} from './model'
import s from './bot.module.css'

export type Reference = {name:string; content:string; source?:string; partial?:boolean; upload_id?:string; size?:number; saved?:boolean
  kind?:string; readable?:boolean; visual?:boolean; preview?:File}
const MB=1024**2
const sizeText=(n:number)=>n>=MB?(n/MB).toFixed(1)+' MB':Math.ceil(n/1024)+' KB'
const endpoint=(root:string,id:string)=>CLIENT_WTT_API_BASE+'/bot'+root+'/uploads/'+id
function mediaKind(name:string){
  if(/\.(png|jpe?g|jfif|gif|webp|bmp|tiff?|heic|heif|avif|svg|ico)$/i.test(name))return 'image'
  if(/\.(mp4|mov|avi|webm|mkv|m4v|flv|mpe?g|wmv|3gp|ogv)$/i.test(name))return 'video'
  return 'file'
}

export function useUploads(root:string, token:string,api:Api,tr:Tr,refs:Reference[],
  setRefs:(items:Reference[])=>void,warn:(text:string)=>void,enabled:boolean){
  const active=useRef<AbortController|null>(null)
  const [progress,setProgress]=useState<{name:string;percent:number}>()
  const [dragging,drag]=useState(false)
  useEffect(()=>{
    setProgress(undefined)
    drag(false)
    setRefs([])
    return ()=>{active.current?.abort();active.current=null}
  },[root,token,setRefs])
  async function add(files:File[]){
    drag(false)
    if(!files.length)return
    if(!enabled||active.current)return warn(tr('请在普通对话中等待上传完成','Use a private chat and finish the current upload first'))
    const ctrl=active.current=new AbortController()
    const next=refs.slice(),errors:string[]=[]
    warn('')
    try{
      for(const file of files){
        if(ctrl.signal.aborted)break
        if(next.length>=20){errors.push(tr('每条消息最多 20 个附件','Maximum 20 files per message'));break}
        let name=file.name.trim()||'file'
        const kind=mediaKind(name)
        const limit=kind==='image'?25:kind==='video'?1024:250
        if(!file.size||file.size>limit*MB||name.length>160){
          errors.push(name+': '+(!file.size?tr('空文件','Empty file'):name.length>160?tr('文件名过长','Filename too long'):tr('上限 ','Limit ')+limit+' MB'))
          continue
        }
        if(kind==='image'&&next.reduce((n,f)=>n+(f.kind==='image'?f.size||0:0),file.size)>200*MB){
          errors.push(name+tr('：图片合计超过 200 MB',': images exceed 200 MB'));continue
        }
        const dot=name.lastIndexOf('.'),base=dot>0?name.slice(0,dot):name,ext=dot>0?name.slice(dot):''
        for(let i=2;next.some(x=>x.name===name);i++)name=base.slice(0,154-ext.length)+' ('+i+')'+ext
        let pending=''
        try{
          setProgress({name,percent:0})
          const info=await api<{id:string;chunk:number;kind:string}>(root+'/uploads','POST',{name,size:file.size})
          pending=root+'/uploads/'+info.id
          for(let offset=0;offset<file.size;offset+=info.chunk){
            const body=file.slice(offset,offset+info.chunk)
            for(let attempt=0;;attempt++){
              try{
                const res=await fetch(endpoint(root,info.id)+'?offset='+offset,{
                  method:'PUT',body,signal:ctrl.signal,headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'}})
                if(!res.ok||(await res.json()).offset!==offset+body.size)throw Error(tr('上传失败','Upload failed')+' ('+res.status+')')
                break
              }catch(e){
                if(ctrl.signal.aborted||attempt>=2)throw e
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
            preview:info.kind==='image'&&parsed.visual?file:undefined})
          setRefs(next.slice())
          pending=''
        }catch(e){
          if(!ctrl.signal.aborted)errors.push(name+': '+(e instanceof Error?e.message:tr('上传失败','Upload failed')))
        }finally{
          if(pending)void api(pending,'DELETE').catch(()=>{})
        }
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
  return {add,remove,dragging,drag,reading:!!progress,bar:progress&&
    <div role="status" className={s.transfer}><span>{progress.name}</span><progress max="100" value={progress.percent}/>
      {progress.percent===100?tr('解析中','Processing'):progress.percent+'%'}
      <button type="button" aria-label={tr('取消上传','Cancel upload')} onClick={()=>active.current?.abort()}><X size={14}/></button>
    </div>}
}

export function Thumb({item}:{item:Reference}){
  const [src,set]=useState('')
  useEffect(()=>{
    if(!item.preview)return
    const url=URL.createObjectURL(item.preview)
    set(url)
    return ()=>URL.revokeObjectURL(url)
  },[item.preview])
  const Icon=item.kind==='video'?Film:item.kind==='audio'?FileAudio:item.kind==='image'?ImageIcon:FileText
  return src?<img className={s.thumb} src={src} alt=""/>:<Icon size={15}/>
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
      <Originals files={[f]} root={root} token={token} tr={tr} fail={fail}/>
      {add&&<button type="button" title={tr('再次引用','Attach again')} aria-label={tr('再次引用 ','Attach again ')+f.name}
        onClick={()=>add({...f,saved:true,content:''})}><Paperclip size={15}/></button>}
    </div>)}
    {results.length>limit&&<button onClick={()=>more(limit+12)}>{tr('更多','More')}</button>}
  </section>
}

export function Originals({files,root,token,tr,fail}:{files:Upload[];root:string;token:string;tr:Tr;fail:(e:unknown)=>void}){
  const [pending,set]=useState('')
  const [preview,show]=useState<{url:string;item:Upload}>()
  const viewer=useRef<HTMLDialogElement>(null)
  const controller=useRef<AbortController|null>(null)
  useEffect(()=>()=>controller.current?.abort(),[])
  useEffect(()=>{
    if(!preview)return
    viewer.current?.showModal()
    return ()=>URL.revokeObjectURL(preview.url)
  },[preview])
  async function load(item:Upload,view=false){
    if(!item.upload_id||pending)return
    set(item.upload_id)
    const ctrl=controller.current=new AbortController()
    try{
      const res=await fetch(endpoint(root,item.upload_id),{headers:{Authorization:'Bearer '+token},signal:ctrl.signal})
      if(!res.ok)throw Error(tr('原件已过期或下载失败','Original expired or download failed'))
      const blob=await res.blob()
      if(blob.size!==item.size)throw Error(tr('下载不完整','Incomplete download'))
      if(view){
        const ext=item.name.split('.').pop()?.toLowerCase()
        const mime=ext==='jpg'?'image/jpeg':ext==='mp3'?'audio/mpeg':ext==='mov'?'video/quicktime':item.kind+'/'+ext
        show({url:URL.createObjectURL(blob.slice(0,blob.size,mime)),item})
      }else{
        const a=document.createElement('a')
        a.href=URL.createObjectURL(blob)
        a.download=item.name
        a.click()
        setTimeout(()=>URL.revokeObjectURL(a.href),60000)
      }
    }catch(e){if(!ctrl.signal.aborted)fail(e)}finally{set('')}
  }
  return <div className={s.originals}>{files.map(f=>{
    const expired=!!f.expires&&Date.parse(f.expires)<Date.now()
    const media=/\.(png|jpe?g|webp|gif|bmp|mp4|mov|webm|ogg|wav|mp3)$/i.test(f.name)
    return <div key={f.upload_id||f.name}>
      <button type="button" disabled={!f.upload_id||!!pending||expired} onClick={()=>void load(f,media)}
        title={f.name}><Thumb item={{...f,content:''}}/><span>{f.name}</span></button>
      <small>{expired?tr('已过期','Expired'):f.size?sizeText(f.size):''}</small>
      {f.upload_id&&!expired&&<button type="button" disabled={!!pending} aria-label={tr('下载 ','Download ')+f.name}
        onClick={()=>void load(f)}>{pending===f.upload_id?<LoaderCircle size={15}/>:<Download size={15}/>}</button>}
    </div>
  })}
  {preview&&<dialog ref={viewer} className={s.viewer} onClose={()=>show(undefined)}>
    <div><span>{preview.item.name}</span><a href={preview.url} download={preview.item.name} aria-label={tr('下载','Download')}><Download size={18}/></a>
      <button onClick={()=>viewer.current?.close()} aria-label={tr('关闭','Close')}><X size={18}/></button></div>
    {preview.item.kind==='video'?<video controls src={preview.url}/>:preview.item.kind==='audio'?<audio controls src={preview.url}/>:<img alt={preview.item.name} src={preview.url}/>}
  </dialog>}</div>
}
