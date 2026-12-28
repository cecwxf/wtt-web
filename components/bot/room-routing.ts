type Member={id:string;name:string;role?:string;primary?:boolean}
const jobs=[
  /测试|验收|回归|复现|\b(?:qa|tests?|testing)\b/i,
  /研发|开发|工程师|修复|代码|调试|编程|bug|engineer|develop|code/i,
  /设计|界面|交互|design|\b(?:ui|ux)\b/i,
  /产品|需求|product|prd/i,
  /部署|运维|上线|deploy|devops/i,
  /文章|文案|编辑|写作|撰写|writ|edit(?:or)?\b/i,
  /数据|分析|统计|analy|data/i,
]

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
  const personal=ranked.filter(m=>m.role!==undefined)
  const pool=personal.length?personal:ranked
  const auto=new Set<string>()
  for(const job of jobs)if(job.test(text)){
    const best=pool.find(m=>job.test(m.name))||pool.find(m=>job.test(m.role||''))
    if(best)auto.add(best.id)
  }
  const preferred=/^(继续|再来|接着|continue|again)/i.test(text.trim())&&pool.find(m=>m.id===last)
  const lead=preferred||pool.find(m=>m.primary)||pool[0]
  if(!auto.size&&lead)auto.add(lead.id)
  return {auto:Array.from(auto),named:Array.from(named),all,invalid}
}
