type Member={id:string;name:string;shared?:boolean;primary?:boolean}

export const continuesTask=(text:string)=>/^(?:请)?(?:继续|接着来|接着做|继续吧|接着|continue|go on|resume)[。.!！]?$/i.test(text.trim())

export function routeMessage(text:string,members:Member[],order:string[],last?:string){
  const named=new Set<string>()
  let invalid=false,all=false
  for(const match of Array.from(text.matchAll(/(?:^|\s)@([^\n]+)/g))){
    let tail=match[1]
    while(tail){
      if(/^(everyone|all|全部|所有人)(?=$|[\s,，:：])/i.test(tail)){all=true;break}
      const choices=members.filter(m=>m.name&&tail.toLowerCase().startsWith(m.name.toLowerCase())
        &&(!tail[m.name.length]||/[\s,，:：、]/.test(tail[m.name.length]))).sort((a,b)=>b.name.length-a.name.length)
      if(!choices.length||choices[0].name.length===choices[1]?.name.length){invalid=true;break}
      named.add(choices[0].id)
      const next=tail.slice(choices[0].name.length).match(/[\s,，、]+@(.+)/)
      tail=next?.[1]||''
    }
  }
  const ranked=order.map(id=>members.find(m=>m.id===id)).filter((m):m is Member=>!!m)
  const personal=ranked.filter(m=>!m.shared)
  const pool=personal.length?personal:ranked
  const preferred=(continuesTask(text)||/^(继续|再来|接着|continue|again)/i.test(text.trim()))&&ranked.find(m=>m.id===last)
  const lead=preferred||pool.find(m=>m.primary)||pool[0]
  return {auto:lead?[lead.id]:[],named:Array.from(named),all,invalid}
}
