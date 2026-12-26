import { NextRequest } from 'next/server'

export const BOT_APPS = [
  'github', 'github-private', 'gmail', 'google-drive', 'google-calendar', 'slack', 'microsoft-365',
] as const
const GOOGLE_APPS = ['gmail', 'google-drive', 'google-calendar']
const WTT = 'https://www.waxbyte.com'
const STATE_PREFIX = 'wttbot.'

export function isBotState(request: NextRequest) {
  return request.nextUrl.searchParams.get('state')?.startsWith(STATE_PREFIX) ?? false
}

export async function forwardBotOAuth(request: NextRequest, app: string, action: 'start' | 'callback') {
  if (!(BOT_APPS as readonly string[]).includes(app)) return new Response(null, { status: 404 })
  if (action === 'callback' && !isBotState(request)) return new Response('Invalid connection', { status: 400 })
  const target = WTT + '/bot/apps/' + app + '/' + action
  const secureCookie = request.cookies.get('__Host-wtt-' + app)
  const {searchParams,search} = request.nextUrl
  try {
    const upstream = await fetch(target+(action==='start'?search:''), {
      method: action==='start'?'GET':'POST',
      redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(12000),
      headers: { ...(secureCookie ? { cookie: secureCookie.name + '=' + secureCookie.value } : {}),
        'content-type':'application/json' },
      body: action==='callback'?JSON.stringify({state:searchParams.get('state'),
        code:searchParams.get('code'),error:searchParams.get('error')}):undefined,
    })
    const headers = new Headers({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
    for (const name of ['location', 'set-cookie', 'content-type']) {
      const value = upstream.headers.get(name)
      if (value) headers.set(name, value)
    }
    return new Response(upstream.body, { status: upstream.status, headers })
  } catch {
    return new Response('WTT Bot connection unavailable. Please retry.', { status: 502,
      headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
  }
}

export async function sharedBotCallback(request: NextRequest, provider: string) {
  if (!isBotState(request)) return
  const candidate = request.nextUrl.searchParams.get('state')?.split('.')[1] || ''
  const allowed = provider === 'github' ? ['github'] : provider === 'google' ? GOOGLE_APPS : []
  if (!allowed.includes(candidate) || !request.cookies.has('__Host-wtt-' + candidate))
    return new Response('Connection expired or opened in another browser.', { status: 400,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
  return forwardBotOAuth(request, candidate, 'callback')
}
