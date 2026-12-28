import {useRef} from 'react'
import type {Api,Tr} from './model'
import s from './bot.module.css'

export type Update={id:string;text:string;at?:string}
export function Updates({items,tr,to}:{items?:Update[];tr:Tr;to?:string}){
  return items?.map(item=><div key={item.id} className={s.question} data-bot-update>
    <small>{tr('补充','Update')}{to?' · '+to:''}</small>{item.text}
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
