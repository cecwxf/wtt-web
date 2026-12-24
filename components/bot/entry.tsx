'use client'

import { Bot } from 'lucide-react'
import { useRouter } from 'next/navigation'

export function BotEntry({ compact = false }: { compact?: boolean }) {
  const router = useRouter()
  if (process.env.NEXT_PUBLIC_WTT_BOT_ENABLED === '0') return null
  return (
    <button
      type="button"
      aria-label="WTT Bot"
      title="WTT Bot"
      className={
        compact
          ? 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-zinc-200 dark:hover:bg-zinc-800'
          : 'mx-3 mt-2 flex h-9 items-center gap-2 rounded-md px-2 text-sm font-medium hover:bg-zinc-200 dark:hover:bg-zinc-800'
      }
      onClick={() => {
        const query = new URLSearchParams(location.search)
        query.set('bot', '1')
        router.push(location.pathname + '?' + query)
      }}
    >
      <Bot size={18} />
      {!compact && 'WTT Bot'}
    </button>
  )
}
