import {useEffect,useRef,useState} from 'react'
import {Check,ChevronDown,Maximize2,Minus,ScanLine} from 'lucide-react'
import type {CompanionBridge} from '@/lib/desktop'
import Face from './face'
import type {Summary,Tr} from './model'
import {ActionMenu} from './navigation'
import s from './bot.module.css'

export function useCompanion(){
  const pet=typeof window==='undefined'?undefined:window.wttBotWindow?.companion
  const [expanded,expand]=useState(!pet)
  const [picking,pick]=useState(false)
  const [pointing,aim]=useState(false)
  const [bar,compact]=useState(false)
  useEffect(()=>{
    if(!pet)return
    const off=pet.onView((open,choose,small)=>{
      compact(!!open&&!!small)
      expand(open)
      const legacy=choose&&!pet.portalPicker&&!small
      pick(open&&legacy)
      aim(!!(pet.referenceHere||pet.pointHere)&&open&&(pet.portalPicker?choose:!legacy))
    })
    void pet.action('ready')
    return off
  },[pet])
  function reveal(){
    if(!bar)return
    compact(false)
    void pet?.action('expand')
  }
  return {pet,expanded,picking,pick,pointing,aim,bar,reveal}
}

type Props={pet:CompanionBridge;tr:Tr;name:string;avatar:number;phase?:string;activity:string;motion:boolean}

export function CompanionFace({pet,tr,name,avatar,phase,activity,motion}:Props){
  const down=useRef<{x:number;y:number}>()
  const moved=useRef(false)
  const frame=useRef(0)
  useEffect(()=>()=>cancelAnimationFrame(frame.current),[])
  function stop(){
    cancelAnimationFrame(frame.current)
    frame.current=0
    if(down.current)void pet.action('end')
    down.current=undefined
  }
  const label=name+' · '+(activity||tr('打开聊天','Open chat'))
  return <button type="button" className={s.petFace} aria-label={label} title={label} data-phase={phase}
    onContextMenu={e=>{e.preventDefault();void pet.action('menu')}}
    onPointerDown={e=>{
      if(e.button!==0||!e.isPrimary)return
      e.currentTarget.setPointerCapture(e.pointerId)
      down.current={x:e.screenX,y:e.screenY}
      moved.current=false
      void pet.action('start')
    }}
    onPointerMove={e=>{
      if(!down.current||!e.isPrimary)return
      if(Math.hypot(e.screenX-down.current.x,e.screenY-down.current.y)>3)moved.current=true
      if(!moved.current||frame.current)return
      frame.current=requestAnimationFrame(()=>{frame.current=0;void pet.action('move')})
    }}
    onPointerCancel={stop} onPointerUp={stop} onLostPointerCapture={stop}
    onClick={e=>{if(!e.detail||!moved.current)void pet.action(e.shiftKey?'point':pet.quickBar?'bar':'chat')}}>
    <Face index={avatar} size={57} status={phase} motion={motion}/>
    {phase==='done'&&<span className={s.petCheck}><Check size={13} strokeWidth={3}/></span>}
  </button>
}

export function CompanionBar({pet,tr,name,avatar,phase,activity,motion,bots,id,choose,locked,canPick,point,fold,pointing}:Props&{
  pointing:boolean
  bots:Summary[];id?:string;choose:(id:string)=>void;locked:boolean;canPick:boolean;point:()=>void;fold:()=>void
}){
  return <div className={s.petBar}>
    <Face index={avatar} size={28} status={phase} motion={motion}/>
    <ActionMenu label={tr('切换 Bot','Switch Bot')} trigger={<><b>{name}</b><ChevronDown size={14}/></>}>
      {close=>bots.filter(item=>!item.hidden||item.id===id).map(item=>
        <button key={item.id} disabled={locked&&id!==item.id} onClick={()=>{close();if(item.id!==id)choose(item.id)}}>
          <Face index={item.avatar} size={22} status={item.status}/>{item.name}{id===item.id&&<Check size={15}/>}
        </button>)}
    </ActionMenu>
    <span className={s.petDrag} title={activity}>{activity}</span>
    <button className={s.icon} aria-pressed={pointing} disabled={!canPick&&!pointing}
      title={pointing?tr('停止点选','Stop pointing'):tr('划选屏幕提问','Point and Chat')}
      aria-label={pointing?tr('停止点选','Stop pointing'):tr('划选屏幕提问','Point and Chat')} onClick={point}><ScanLine size={17}/></button>
    <button className={s.icon} title={tr('打开主窗口','Open main window')} aria-label={tr('打开主窗口','Open main window')} onClick={()=>void pet.action('main')}><Maximize2 size={15}/></button>
    <button className={s.icon} title={tr('收起','Collapse')} aria-label={tr('收起','Collapse')} onClick={fold}><Minus size={17}/></button>
  </div>
}
