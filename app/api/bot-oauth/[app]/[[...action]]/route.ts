import { NextRequest } from 'next/server'
import { forwardBotOAuth } from '@/lib/auth/bot-oauth'

export const dynamic = 'force-dynamic'

type Context = { params: {app: string; action?: string[]} }

export async function GET(request: NextRequest, { params }: Context) {
  if (params.action && (params.action.length !== 1 || params.action[0] !== 'start')) {
    return new Response(null, { status: 404 })
  }
  return forwardBotOAuth(request, params.app, params.action ? 'start' : 'callback')
}
