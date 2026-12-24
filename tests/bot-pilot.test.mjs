import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { runInNewContext } from 'node:vm'

const exports = {}
runInNewContext(ts.transpileModule(readFileSync(new URL('../components/bot/pilot.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, {exports})

test('only sort selectors and expandable sections bypass manual review', () => {
  for (const kind of ['text', 'number', 'radio', 'checkbox', 'date', 'textarea']) {
    assert.equal(exports.autoEdit(kind, 'Sort'), false)
  }
  assert.equal(exports.autoEdit('select', 'Sort products'), true)
  assert.equal(exports.autoEdit('select', 'Payment method'), false)
  assert.equal(exports.autoEdit('select', 'Sort and submit'), false)
})
