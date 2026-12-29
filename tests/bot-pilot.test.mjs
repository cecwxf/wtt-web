import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { runInNewContext } from 'node:vm'
import { webcrypto } from 'node:crypto'

const exports = {}
runInNewContext(ts.transpileModule(readFileSync(new URL('../components/bot/discovery.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {exports})

test('read requests keep their provider and respect opt-outs',()=>{
  const resolve=text=>exports.resolveApp(exports.appRequest(text),[{id:'gmail',connected:true},
    {id:'google-calendar',connected:false}],{directory:{},installed:[]})
  assert.equal(resolve('请帮我整理今天的 Gmail 邮件').id,'gmail')
  assert.equal(resolve('查看我的谷歌日历').key,'google-calendar')
  assert.equal(resolve('查看我的谷歌日历').id,undefined)
  assert.equal(exports.appRequest('不要使用 Gmail'),undefined)
  assert.equal(exports.appRequest('总结 Gmail 但不要查询'),undefined)
})
runInNewContext(ts.transpileModule(readFileSync(new URL('../components/bot/follow-stage.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {exports})

test('long native routes follow the current step inside their own scroll area',()=>{
  const rect=(top,bottom)=>({getBoundingClientRect:()=>({top,bottom})})
  const list={...rect(30,130),children:[rect(10,30),rect(50,70),rect(120,150)],scrollTop:20}
  exports.followStage(list,1)
  assert.equal(list.scrollTop,20)
  exports.followStage(list,2)
  assert.equal(list.scrollTop,40)
  exports.followStage(list,0)
  assert.equal(list.scrollTop,20)
})
runInNewContext(ts.transpileModule(readFileSync(new URL('../components/bot/pilot.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {exports, crypto:webcrypto, setTimeout, clearTimeout})

runInNewContext(ts.transpileModule(readFileSync(new URL('../components/bot/browser-route.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {exports})

test('route a live task but leave existing tools, public screenshots and ordinary chat alone',()=>{
  assert.equal(exports.browserRoute('打开 Sauce Demo，按价格排序').address,'https://www.saucedemo.com/inventory.html')
  assert.equal(exports.browserRoute('访问 https://www.python.org/ 并截图'),undefined)
  assert.equal(exports.browserRoute('不要打开浏览器，解释网页排序'),undefined)
  assert.equal(exports.browserRoute('请用本机 Codex 打开 WTT 的文件'),undefined)
  assert.equal(exports.browserRoute('在本机搜索项目目录'),undefined)
  assert.equal(exports.browserRoute('QA171Mac 查一下这台电脑实际的系统版本和处理器架构，只读，简短回复。'),undefined)
  assert.equal(exports.browserRoute('查一下 d9.7z 包含什么'),undefined)
  assert.equal(exports.browserRoute('Search for a file on this computer'),undefined)
  assert.equal(exports.browserRoute('联网搜索 macOS 最新系统版本').query,'macOS 最新系统版本')
  assert.equal(exports.browserRoute('通过 ssh 在主机上搜索昨天的日志'),undefined)
  assert.equal(exports.browserRoute('只返回 WTT，不访问文件'),undefined)
  assert.equal(exports.browserRoute('统计 sample.xlsx 的价格合计'),undefined)
  assert.equal(exports.browserRoute('请压缩当前会话，然后告诉我最新发布日'),undefined)
  assert.equal(exports.browserRoute('用 grep 搜索目录中的版本号'),undefined)
  assert.equal(exports.browserRoute('搜索 macOS 发布日期，保存到文件').query,'macOS 发布日期')
  assert.equal(exports.outputName('请生成 prices.xlsx'),'prices.xlsx')
})

test('a clarification discards the unapproved edit and updates the completion',async()=>{
  let driver,complete
  const actions=[]
  const command=async(op,data)=>{
    if(op==='drive'){driver=data.key;return true}
    if(op==='status')return {driver,origin:'https://example.org',revision:1}
    if(op==='observe')return {ticket:'ok',page:{text:'Title',links:[],fields:[{id:0,label:'Title',kind:'text'}]}}
    if(op==='act') actions.push(data.kind)
  }
  const api=async(path,method,body)=>{
    if(path.endsWith('/browser'))return {id:'run',limit:3}
    if(path.endsWith('/complete')) {complete=body;return}
    assert.ok(body.history.some(line=>line.endsWith('https://example.org')))
    return {decision:{kind:body.goal.includes('read only')?'finish':'edit',index:0,value:'test',note:'Title'}}
  }
  const task=exports.createPilot('fill','https://example.org',command,api,'/bot',(_,en)=>en,p=>{
    if(p.phase==='approval')queueMicrotask(()=>task.revise('read only'))
  },async()=>{},{reference:''})
  await task.run()
  assert.deepEqual(actions,['finish'])
  assert.match(complete.prompt,/read only/)
  assert.equal(complete.sequence,2)
})

test('on return omit attempted links while retaining the original native index', () => {
  const page = {text:'Choose a page',links:['404','200']}
  const visited = new Set()
  visited.add(exports.availableLinks(page, visited)[0].edge)
  const next = exports.availableLinks(page, visited)
  const others = [...next,{label:'Home',index:2}]
  assert.equal(exports.requestedLinks('先点击 404，再点击 200 链接',others).length,1)
  assert.equal(exports.requestedLinks('先点击 404，再点击 200 链接',others)[0].index,1)
  assert.equal(exports.requestedLinks('不要点击 200',others).length,2)
  assert.equal(next.length, 1)
  assert.equal(next[0].index, 1)
  assert.equal(next[0].label, '200')
  assert.equal(exports.availableLinks({...page,text:'Other page'}, visited).length, 2)
})

test('only sort selectors and expandable sections bypass manual review', () => {
  for (const kind of ['text', 'number', 'radio', 'checkbox', 'date', 'textarea']) {
    assert.equal(exports.autoEdit(kind, 'Sort'), false)
  }
  assert.equal(exports.autoEdit('select', 'Sort products'), true)
  assert.equal(exports.autoEdit('select', 'Payment method'), false)
  assert.equal(exports.autoEdit('select', 'Sort and submit'), false)
})

test('a return to an identical viewport disables a repeated scroll but leaves new pages available', () => {
  const page = {text:'List A',links:[],up:true,down:true}
  const seen = new Set()
  const first = exports.scrollOptions(page, seen)
  seen.add(first.key+'down')
  assert.equal(exports.scrollOptions(page, seen).down, false)
  assert.equal(exports.scrollOptions(page, seen).up, true)
  assert.equal(exports.scrollOptions({...page,text:'List B'}, seen).down, true)
})

test('takeover discards a pending proposal; resume requires a fresh approval', { timeout:5000 }, async () => {
  const origin = 'https://example.org'
  const applied = []
  let driver, observed = 0, approvals = 0, phase
  const command = async (op, data) => {
    if (op === 'drive') { driver = data.key; return true }
    if (op === 'release') driver = undefined
    if (op === 'status') return { origin, driver, revision:1 }
    if (op === 'observe') return { ticket:String(++observed), page:{
      links:[], fields:[{id:0,kind:'text',label:'Title'}], text:'Title'
    }}
    if (op === 'act') applied.push([data.kind,data.ticket])
  }
  const api = async path => {
    if (path.endsWith('/browser')) return {id:'run',limit:4}
    if (path.endsWith('/step')) return { decision:{
      index:0, kind:applied.length?'finish':'edit', value:'Example', note:'Ready'
    }}
  }
  const task = exports.createPilot('Fill title',origin,command,api,'/bot',(_,en)=>en,p=>{
    phase=p.phase
    if (phase === 'approval') queueMicrotask(()=>{
      if (++approvals === 1) { task.pause(); task.resume() }
      else task.accept()
    })
    if (phase === 'paused' && observed>1) queueMicrotask(()=>task.stop())
  }, async()=>{})
  await task.run()
  assert.equal(phase,'done')
  assert.equal(approvals,2)
  assert.deepEqual(applied,[['edit','2'],['finish','3']])
})
