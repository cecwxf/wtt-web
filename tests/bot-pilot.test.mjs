import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { runInNewContext } from 'node:vm'

const exports = {}
runInNewContext(ts.transpileModule(readFileSync(new URL('../components/bot/pilot.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {exports})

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
