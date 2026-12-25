'use client'

import dynamic from 'next/dynamic'
import {useRef, useState} from 'react'
import type {ExcalidrawProps} from '@excalidraw/excalidraw/types'
import {PenTool} from 'lucide-react'

const Board = dynamic(() => import('@excalidraw/excalidraw').then(m => m.Excalidraw), {ssr:false})
const key = 'wtt.canvas.v1'

// The desktop opens this page in a dedicated storage partition for each Bot.
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null')
    if(saved && Array.isArray(saved.elements))return saved
  } catch {}
  return {elements:[],appState:{currentItemStrokeColor:'#166b65',currentItemRoughness:0}}
}

export default function CanvasPage(){
  const [initial]=useState(load)
  const [status,show]=useState('')
  const [saved,mark]=useState(true)
  const timer=useRef<number|undefined>(undefined)
  const host=useRef<HTMLElement>(null)
  const changed:NonNullable<ExcalidrawProps['onChange']>=(elements,state,files)=>{
    const items=elements.filter(e=>!e.isDeleted)
    const last=items.find(e=>state.selectedElementIds[e.id])||items.at(-1)
    const size=last?' · '+Math.round(last.width)+' × '+Math.round(last.height):''
    const text=items.length+' · '+(last?.type||state.activeTool.type)+size
    show(text)
    if(host.current){
      const data=host.current.dataset
      data.tool=state.activeTool.type
      data.shapes=String(items.length)
      data.geometry=JSON.stringify(items.slice(-12).map(e=>[e.type,Math.round(e.x),Math.round(e.y),Math.round(e.width),Math.round(e.height),e.version]))
    }
    window.clearTimeout(timer.current)
    timer.current=window.setTimeout(()=>{
      try{
        const {scrollX,scrollY,zoom,viewBackgroundColor}=state
        localStorage.setItem(key,JSON.stringify({elements:items,files,appState:{scrollX,scrollY,zoom,viewBackgroundColor}}))
        mark(true)
      }catch{mark(false)}
    },180)
  }
  return <main ref={host} style={{height:'100dvh',display:'grid',gridTemplateRows:'minmax(0,1fr) 34px',background:'white',color:'#212622'}}>
    <div style={{minHeight:0}}><Board initialData={initial} onChange={changed} theme="light"
      UIOptions={{tools:{image:false}}} /></div>
    <footer style={{display:'flex',alignItems:'center',gap:10,padding:'0 16px',borderTop:'1px solid #e6ebe8',fontSize:12}}>
      <PenTool size={14}/> WTT Canvas
      <span style={{marginLeft:'auto',fontVariantNumeric:'tabular-nums'}}>{status}</span>
      <span role="status" style={{color:saved?'#166b65':'#b44522'}}>{saved?'Local':'Not saved'}</span>
    </footer>
  </main>
}
