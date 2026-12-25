// Keep the active row visible without scrolling the parent chat or moving focus.
export function followStage(list:HTMLOListElement,index:number){
  const item=list.children[Math.min(index,list.children.length-1)]
  if(!item)return
  const box=list.getBoundingClientRect(),row=item.getBoundingClientRect()
  if(row.top<box.top)list.scrollTop+=row.top-box.top
  else if(row.bottom>box.bottom)list.scrollTop+=row.bottom-box.bottom
}
