import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = readFileSync(new URL('../lib/api/base-url.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

function route(origin, env = {}) {
  const exports = {}
  const window = origin ? { location: new URL(origin) } : undefined
  vm.runInNewContext(js, { exports, window, process: { env }, URL })
  return exports
}

test('production uses the HTTPS API for business requests, never for browser login', () => {
  for (const domain of ['www.ultraspace.ai', 'ultraspace.ai', 'www.wtt.sh', 'wtt.sh']) {
    const client = route('https://' + domain)
    assert.equal(client.CLIENT_WTT_API_BASE, 'https://www.waxbyte.com')
    assert.equal(client.WTT_RELAY_BASE, '/api/wtt')
    assert.equal(client.WS_BASE_URL, 'wss://www.waxbyte.com')
  }
})

test('local, preview, SSR and emergency rollback keep the same-origin relay', () => {
  for (const origin of [undefined, 'http://localhost:3000', 'https://preview.vercel.app',
    'http://www.wtt.sh', 'https://www.wtt.sh.example.org', 'https://www.wtt.sh:8443']) {
    assert.equal(route(origin).CLIENT_WTT_API_BASE, '/api/wtt')
  }
  assert.equal(route('https://www.wtt.sh', { NEXT_PUBLIC_WTT_USE_RELAY: '1' }).CLIENT_WTT_API_BASE, '/api/wtt')
})

