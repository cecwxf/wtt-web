import type {Metadata} from 'next'
import BotHome from '@/components/bot/home'

export const metadata: Metadata = {
  title: 'WTT Bot',
  description: 'WTT Bot',
}

export default function BotPage(){
  return <BotHome standalone/>
}
