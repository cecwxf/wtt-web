import {useRef} from 'react'
import type {Api,Tr} from './model'
import s from './bot.module.css'

export class TurnClosed extends Error {}

export type Update={id:string;text:string;at?:string;state?:string;forwarded?:number}
export function Updates({items,tr,to}:{items?:Update[];tr:Tr;to?:string}){
  return items?.map(item=><div key={item.id} className={s.question} data-bot-update>
    <small>{item.state==='applied'?tr('执行器已应用','Applied by agent'):
      item.state==='included'?tr('已纳入本轮推理','Included in this turn'):
      item.state==='delivered'?tr('执行器已收到，尚未应用','Delivered to agent · not yet applied'):
      item.state==='worker'?tr('子任务已收到','Received by subtask'):
      item.state==='received'?tr('已收到补充','Update received'):
      item.state==='closed'?tr('任务已结束，未确认应用','Ended · application unconfirmed'):tr('补充','Update')}
      {item.forwarded?' · '+tr('已转交 ','Forwarded to ')+item.forwarded+' Bot':''}{to?' · '+to:''}</small>{item.text}
  </div>)
}

export function useSteer(api:Api){
  const retry=useRef({key:'',id:''})
  return async(path:string,text:string,targets?:string[])=>{
    const key=JSON.stringify([path,text,targets])
    if(retry.current.key!==key)retry.current={key,id:crypto.randomUUID()}
    await api(path+'/steer','POST',{request_id:retry.current.id,prompt:text,targets})
    retry.current={key:'',id:''}
  }
}
