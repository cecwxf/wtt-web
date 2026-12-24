// A directory match is a candidate, not permission to send data or act.
export const directoryQuery=(query:string)=> /官网|官方网站|official (?:site|website)/i.test(query)
export async function officialSite(query:string) {
  const term=query.replace(/官网|官方网站|official (?:site|website)/ig,'').trim()
  if(!term || !directoryQuery(query))return
  const signal=AbortSignal.timeout(12000)
  async function get(params:Record<string,string>) {
    const res=await fetch('https://www.wikidata.org/w/api.php?'+new URLSearchParams({...params,origin:'*',format:'json'}),{
      credentials:'omit',referrerPolicy:'no-referrer',signal
    })
    if(!res.ok)throw Error('Directory unavailable')
    return res.json()
  }
  const list=await get({action:'wbsearchentities',language:/[\u4e00-\u9fff]/.test(term)?'zh':'en',search:term,limit:'3'})
  const item=list.search?.find((r:{label:string})=>r.label?.toLowerCase()===term.toLowerCase()) || list.search?.[0]
  if(!item || !/^Q\d+$/.test(item.id))return
  const result=await get({action:'wbgetclaims',entity:item.id,property:'P856'})
  const candidates=(result.claims?.P856||[]).filter((r:{rank:string})=>['preferred','normal'].includes(r.rank))
  for(const claim of candidates){
    const raw=claim.mainsnak?.datavalue?.value
    if(!raw?.startsWith('https://'))continue
    const url=new URL(raw)
    if(url.username||url.password||url.port||url.search||url.hash||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname)||/\.(?:local|internal|localhost)$/i.test(url.hostname))continue
    return {label:String(item.label),address:url.href,source:'https://www.wikidata.org/wiki/'+item.id}
  }
}
