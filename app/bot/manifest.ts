import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/bot',
    name: 'WTT Bot',
    short_name: 'WTT Bot',
    start_url: '/bot',
    scope: '/bot',
    display: 'standalone',
    icons: [
      {src:'/icon.png',sizes:'512x512',type:'image/png'},
      {src:'/apple-icon.png',sizes:'180x180',type:'image/png'},
    ],
  }
}
