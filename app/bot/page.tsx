import type {Metadata} from 'next'
import BotStandalone from '@/components/bot/standalone'

export const metadata: Metadata = {
  title: 'WTT Bot',
  description: 'WTT Bot',
  manifest: '/bot/manifest.webmanifest',
  appleWebApp: {capable:true,title:'WTT Bot',statusBarStyle:'default'},
}

export default function BotPage(){
  return <BotStandalone/>
}
