import type { Tr } from './model'

export const adapters = { codex: 'Codex', claude: 'Claude Code', dsh: 'DSH', agy: 'AGY' } as const
export type Adapter = keyof typeof adapters
export const adapterKeys = Object.keys(adapters) as Adapter[]
export function isAdapter(value:string): value is Adapter {
  return Object.hasOwn(adapters,value)
}
export function defaultAdapter(id:string) {
  try {
    const value=localStorage.getItem('wtt.bot.adapter.'+id)
    if(value && isAdapter(value))return value
  } catch {}
  return 'auto'
}
export function AdapterOptions({tr,available,files=false}:{tr:Tr;available:string[];files?:boolean}){
  return <>{adapterKeys.map(key=>
    <option key={key} value={key} disabled={!available.includes(key)||(files&&key!=='dsh')}>
      {adapters[key]}{!available.includes(key)?tr('（未检测到）',' (Not detected)'):''}
    </option>
  )}</>
}
