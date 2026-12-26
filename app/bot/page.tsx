import type {Metadata} from 'next'
import BotStandalone from '@/components/bot/standalone'

export const metadata: Metadata = {
  title: 'WTT Bot',
  description: 'WTT Bot',
}

export default function BotPage(){
  return <BotStandalone/>
}
