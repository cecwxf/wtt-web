import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { runInNewContext } from 'node:vm'
import { webcrypto } from 'node:crypto'

const exports = {}
runInNewContext(ts.transpileModule(readFileSync(new URL('../components/bot/pilot.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {exports, crypto:webcrypto, setTimeout, clearTimeout})

test('on return omit attempted links while retaining the original native index', () => {
  const page = {text:'Choose a page',links:['404','200']}
  const visited = new Set()
  visited.add(exports.availableLinks(page, visited)[0].edge)
  const next = exports.availableLinks(page, visited)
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
