import type {BotRequest} from './transport'

export const canSpeakOnline=(text:string)=>/^[\x00-\u024f\u2000-\u206f\u20ac]+$/.test(text)

export async function spokenAudio(bot:string,request:BotRequest,text:string,voice:string,signal:AbortSignal){
  const response=await request('/bot/'+bot+'/speech/output',{
    method:'POST',cache:'no-store',signal,
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({text,voice:voice==='orion'?'orion':'luna'}),
  })
  if(!response.ok||!response.headers.get('content-type')?.startsWith('audio/'))throw Error('Speech unavailable')
  return response.blob()
}
