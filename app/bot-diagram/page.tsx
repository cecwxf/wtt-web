'use client'

import {useEffect,useRef,useState} from 'react'
import {Check,Download,LoaderCircle,Workflow} from 'lucide-react'

const origin='https://embed.diagrams.net'
type Graph={id:string;nodes:string[];edges:[number,number][]}

function model({nodes,edges}:Graph){
  const doc=document.implementation.createDocument(null,'mxGraphModel')
  const add=(parent:Element,name:string,attrs:Record<string,string|number>)=>{
    const el=doc.createElement(name)
    for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v))
    parent.appendChild(el)
    return el
  }
  doc.documentElement.setAttribute('page','0')
  const root=add(doc.documentElement,'root',{})
  add(root,'mxCell',{id:0})
  add(root,'mxCell',{id:1,parent:0})
  // Assign a layer on first visit so cycles cannot grow the graph indefinitely.
  const layer=new Map<number,number>()
  for(let i=0;i<nodes.length;i++){
    if(layer.has(i))continue
    const todo=[i]
    layer.set(i,0)
    for(const n of todo)for(const [from,to] of edges){
      if(from===n&&!layer.has(to)){
        layer.set(to,layer.get(n)!+1)
        todo.push(to)
      }
    }
  }
  const across=Math.max(...Array.from(layer.values()))<3
  const positions:{x:number;y:number}[]=[]
  nodes.forEach((value,i)=>{
    const depth=layer.get(i)!
    const peers=nodes.map((_,j)=>j).filter(j=>layer.get(j)===depth)
    const row=peers.indexOf(i)-(peers.length-1)/2
    const end=!edges.some(([a])=>a===i)||!edges.some(([,b])=>b===i)
    const style='rounded=1;whiteSpace=wrap;html=0;spacing=6;fontSize=14;strokeWidth=1.5;'+
      (end?'fillColor=#146C61;strokeColor=#146C61;fontColor=#FFFFFF;':'fillColor=#F3F6FB;strokeColor=#77869B;fontColor=#142238;')
    const el=add(root,'mxCell',{id:'n'+i,parent:1,vertex:1,value,style})
    const pos={x:across?depth*220+40:900+row*210,y:across?650+row*118:40+depth*132}
    positions.push(pos)
    add(el,'mxGeometry',{as:'geometry',...pos,width:160,height:76})
  })
  edges.forEach(([a,b],i)=>{
    const back=layer.get(a)!>=layer.get(b)!
    const route=back?(across?'exitX=0.5;exitY=1;entryX=0.5;entryY=1;':'exitX=1;exitY=0.5;entryX=1;entryY=0.5;'):
      across?'exitX=1;exitY=0.5;entryX=0;entryY=0.5;':'exitX=0.5;exitY=1;entryX=0.5;entryY=0;'
    const el=add(root,'mxCell',{id:'e'+i,parent:1,edge:1,source:'n'+a,target:'n'+b,
      style:route+'edgeStyle=orthogonalEdgeStyle;rounded=1;endArrow=block;strokeWidth=2;strokeColor='+(back?'#168272;':'#64748B;')})
    const geom=add(el,'mxGeometry',{as:'geometry',relative:1})
    if(back){
      const points=add(geom,'Array',{as:'points'})
      const far=Math.max(...positions.map(p=>across?p.y+76:p.x+160))+36
      for(const n of [a,b])add(points,'mxPoint',across?{x:positions[n].x+80,y:far}:{x:far,y:positions[n].y+38})
    }
  })
  return new XMLSerializer().serializeToString(doc)
}

function verified(graph:Graph,xml:string,data:string){
  if(!data?.startsWith('data:image/svg+xml')||data.length<300)return false
  const payload=data.slice(data.indexOf(',')+1)
  const svg=new DOMParser().parseFromString(data.includes(';base64,')?atob(payload):decodeURIComponent(payload),'image/svg+xml')
  if(!svg.querySelector('svg path,svg rect'))return false
  const doc=new DOMParser().parseFromString(xml,'application/xml')
  const cell=(id:string)=>doc.querySelector('mxCell[id="'+id+'"]')
  if(doc.querySelector('mxGraphModel')){
    return graph.nodes.every((v,i)=>cell('n'+i)?.getAttribute('value')===v)&&
      graph.edges.every(([a,b],i)=>cell('e'+i)?.getAttribute('source')==='n'+a&&cell('e'+i)?.getAttribute('target')==='n'+b)
  }
  // Compressed mxfiles still retain cell IDs in the exported vector graphic.
  return graph.nodes.every((_,i)=>svg.querySelector('[data-cell-id="n'+i+'"]'))&&
    graph.edges.every((_,i)=>svg.querySelector('[data-cell-id="e'+i+'"]'))
}

export default function Diagram(){
  const frame=useRef<HTMLIFrameElement>(null)
  const source=useRef('')
  const [state,set]=useState('connecting')
  const [saved,save]=useState(false)
  useEffect(()=>{
    let graph:Graph
    try{
      graph=JSON.parse(decodeURIComponent(location.hash.slice(1)))
      if(!/^[a-f0-9-]{36}$/.test(graph.id)||!Array.isArray(graph.nodes)||graph.nodes.length>16||
         !graph.nodes.every(n=>typeof n==='string'&&n.length<=32)||!Array.isArray(graph.edges)||graph.edges.length>24)throw Error()
    }catch{set('invalid');return}
    const key='wtt:diagram:'+graph.id
    const previous=localStorage.getItem(key)
    if(!previous&&!graph.nodes.length){set('invalid');return}
    const xml=previous||model(graph)
    const post=(payload:object)=>frame.current?.contentWindow?.postMessage(JSON.stringify(payload),origin)
    let ready=false
    function persist(value:string){
      if(!value||value.length>4000000)return save(false)
      source.current=value
      try{localStorage.setItem(key,value);save(true)}catch{save(false)}
    }
    function receive(e:MessageEvent){
      if(e.origin!==origin||e.source!==frame.current?.contentWindow||typeof e.data!=='string')return
      try{
        const msg=JSON.parse(e.data)
        if(msg.event==='init')post({action:'load',xml,autosave:1,title:'WTT.drawio',fit:1,maxFitScale:1,border:26})
        if(msg.event==='load'&&!ready){
          set('checking')
          post({action:'export',format:'svg'})
        }
        if(msg.event==='export'&&!ready){
          if(previous?!msg.data?.startsWith('data:image/svg+xml'):!verified(graph,msg.xml||'',msg.data))return set('invalid')
          ready=true
          persist(previous||xml)
          set('ready')
        }
        if(ready&&(msg.event==='save'||msg.event==='autosave')&&typeof msg.xml==='string'){
          persist(msg.xml)
          if(localStorage.getItem(key)===msg.xml)post({action:'status',message:'',modified:false})
        }
      }catch{set('invalid')}
    }
    window.addEventListener('message',receive)
    frame.current!.src=origin+'/?embed=1&proto=json&spin=1&ui=kennedy&libraries=1&noExitBtn=1&lang=zh'
    return ()=>window.removeEventListener('message',receive)
  },[])
  function download(){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([source.current],{type:'application/xml'}))
    a.download='WTT.drawio'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),10000)
  }
  return <main data-state={state} style={{display:'flex',flexDirection:'column',height:'100dvh',background:'#fff',color:'#18222c'}}>
    <header style={{display:'flex',alignItems:'center',gap:10,padding:'10px 18px',fontSize:14,borderBottom:'1px solid #dde2e7'}}>
      <Workflow size={18}/><strong>WTT</strong><span> / draw.io</span>
      <span style={{flex:1}}/>
      {state==='ready'?<><Check size={16}/>{saved?'已存于本机':'未保存'}
        <button title="下载 .drawio" onClick={download} style={{padding:6}}><Download size={17}/></button></>:
        state==='invalid'?'图表校验失败':<LoaderCircle size={16} className="animate-spin"/>}
    </header>
    <iframe title="draw.io" ref={frame} referrerPolicy="no-referrer" style={{flex:1,width:'100%',border:0}}/>
  </main>
}
