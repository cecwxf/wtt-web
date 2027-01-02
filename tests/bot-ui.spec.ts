import { expect, test, type Page } from '@playwright/test'

const bot = '31abf8a5-862e-42a6-8cd8-8f20754f2b03'
const recent = '**/bot/'+bot+'?limit=8'
const stamp = '2026-12-20T12:00:00Z'

async function prepare(page: Page, dark: boolean, extraBot?: string) {
  await page.addInitScript(({ dark }) => {
    localStorage.setItem('wtt-web.locale', 'en')
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }, { dark })
  await page.routeWebSocket('**', socket => socket.close())
  await page.route('**/api/auth/session', route => route.fulfill({ json: {
    user: { name: 'Bot UI fixture' }, userId: 'fixture', accessToken: 'bot-fixture-token', expires: '2099-01-01T00:00:00Z',
  } }))
  await page.route('**/api/wtt/**', route => {
    const path = new URL(route.request().url()).pathname
    const profile = { id: bot, name: 'Atlas', avatar: 0, model: 'flash', updated: stamp }
    const second = extraBot ? { ...profile, id: extraBot, name: 'Nova' } : null
    const json = path.endsWith('/bot/connectors') ? {directory:{},installed:[],oauth:[]}
      : path.endsWith('/bot/directory') ? { agents: [], projects: [] }
      : path.endsWith('/bot') ? { paid: true, bots: second ? [profile, second] : [profile] }
      : path.endsWith('/bot/' + bot) || (second && path.endsWith('/bot/' + second.id)) ? {
          profile: second && path.endsWith('/bot/' + second.id) ? second : profile, more: false, routines: [
            { id: 'release', repeat: 'github', prompt: 'Summarize release issues', filter_field: 'wtt/release', filter_value: 'issue_opened' },
          ],
          runs: [{
            id: 'run', status: 'done', created: stamp, updated: stamp, steps: [],
            prompt: 'Anything left before the release?',
            answer: 'The desktop build passed. The mobile review is still open.',
            action: {}, artifact: {}, tokens: 12,
          }],
        } : []
    return route.fulfill({ json })
  })
}

test('the assistant reply stands alone; prior activity is still accessible',async({page})=>{
  await prepare(page,false)
  await page.route(recent,route=>route.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},more:false,routines:[],
    runs:[{id:'one',status:'done',outcome:'review',prompt:'What changed?',answer:'Saved the document. Preview was unavailable.',
      steps:[{name:'desktop_result',outcome:'ok'},{name:'needs_review'}],created:stamp,updated:stamp,action:{},artifact:{},tokens:12}]
  }}))
  await page.goto('/bot')
  await expect(page.getByText('Saved the document. Preview was unavailable.')).toBeVisible()
  await expect(page.getByText('Check result',{exact:true})).toHaveCount(0)
  await page.getByTitle('View activity',{exact:true}).first().click()
  await expect(page.getByText(/Check result · 12 tokens/)).toBeVisible()
})

for(const [platform,dark] of [['darwin',false],['win32',true],['linux',false]] as const)
test('companion keeps drafts and sends both picks to the chosen Bot: '+platform,async({page})=>{
  const second='55df4751-0588-40cc-bd8f-5482bfae3620'
  await prepare(page,dark,second)
  await page.emulateMedia({colorScheme:dark?'dark':'light'})
  await page.setViewportSize({width:78,height:78})
  await page.addInitScript(platform=>{
    let update:(shown:boolean,point:boolean)=>void
    Object.assign(window,{wttBotWindow:{platform,companion:{
      onView:(cb:typeof update)=>{update=cb;return ()=>{}},
      action:async(op:string)=>{
        if(['ready','chat','point','fold'].includes(op))update(op==='chat'||op==='point',op==='point')
      },
    },botRegion:async()=>undefined,botRegions:async()=>['red','blue'].map(color=>{
      const c=document.createElement('canvas')
      c.width=96;c.height=64
      const ctx=c.getContext('2d')!
      ctx.fillStyle=color;ctx.fillRect(0,0,96,64)
      return c.toDataURL()
    })}})
  },platform)
  const uploads:string[]=[],sends:unknown[]=[]
  const sidebar:string[]=[]
  page.on('request',req=>{
    if(/\/bot\/(rooms|shared)$/.test(new URL(req.url()).pathname))sidebar.push(req.url())
  })
  await page.route('**/bot/'+second+'/uploads**',async r=>{
    const req=r.request(),url=new URL(req.url())
    if(url.pathname.endsWith('/uploads')){
      uploads.push(req.postDataJSON().name)
      return r.fulfill({json:{kind:'image',id:'pick'+uploads.length,chunk:10240}})
    }
    return r.fulfill({json:req.method()==='PUT'?{offset:req.postDataBuffer()!.length}:{visual:true,readable:true}})
  })
  await page.route('**/bot/'+second+'/send',r=>{sends.push(r.request().postDataJSON());return r.fulfill({json:{id:'reply'}})})
  await page.goto('/bot')
  const face=page.locator('[data-companion=face] > button')
  await expect(face).toHaveAccessibleName(/Atlas/)
  await page.screenshot({path:'test-results/face-'+platform+'.png',omitBackground:true})
  const expand=async()=>{
    await face.click()
    await page.setViewportSize({width:428,height:590})
    await expect(page.locator('main[data-companion=chat]')).toBeVisible()
  }
  await expand()
  await expect(page.locator('main[data-companion=chat]')).toHaveAttribute('data-dark',String(dark))
  const input=page.locator('[data-bot-input]')
  await input.fill('Atlas private draft')
  await page.getByRole('button',{name:'Collapse',exact:true}).click()
  await page.setViewportSize({width:78,height:78})
  await expand()
  await expect(input).toHaveValue('Atlas private draft')
  await page.getByRole('button',{name:'Switch Bot'}).click()
  await page.getByRole('button',{name:'Nova',exact:true}).click()
  await expect(input).toHaveValue('')
  await page.getByRole('button',{name:'Point and Chat',exact:true}).click()
  await expect(page.getByRole('button',{name:/Preview Selection/})).toHaveCount(2)
  await page.getByRole('button',{name:'Preview Selection 1'}).click()
  await expect(page.locator('dialog[open]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button',{name:'Start voice chat',exact:true})).toBeEnabled()
  await input.fill('Compare the two regions')
  await page.screenshot({path:'test-results/companion-'+platform+'.png',omitBackground:true})
  await page.locator('[data-bot-send]').click()
  await expect.poll(()=>sends.length).toBe(1)
  expect(sends[0]).toMatchObject({prompt:'Compare the two regions',attachment:{upload_id:'pick1'},files:[{upload_id:'pick2'}]})
  await expect(input).toHaveValue('')
  await page.getByRole('button',{name:'Switch Bot'}).click()
  await page.getByRole('button',{name:'Atlas',exact:true}).click()
  await expect(input).toHaveValue('Atlas private draft')
  expect(uploads.length).toBe(2)
  expect(sends.length).toBe(1)
  expect(sidebar).toEqual([])
})

for(const [platform,scale,dark] of [['darwin',2,false],['win32',1.5,true],['linux',1.25,false]] as const)
test('companion bar hints follow typing and pointing: '+platform,async({browser})=>{
  const page=await browser.newPage({viewport:{width:720,height:64},deviceScaleFactor:scale,colorScheme:dark?'dark':'light'})
  try{
    await prepare(page,dark,'55df4751-0588-40cc-bd8f-5482bfae3620')
    await page.addInitScript(platform=>{
      localStorage.setItem('wtt.bot.preferences.v1',JSON.stringify({language:'zh'}))
      let update:(show:boolean,pick:boolean,small:boolean)=>void
      let done:()=>void
      Object.assign(window,{wttBotWindow:{platform,companion:{
        quickBar:true,onView:(cb:typeof update)=>{update=cb;return ()=>{}},
        action:async(op:string)=>{if(op==='bar')update(true,false,true)},
        referenceHere:()=>new Promise<void>(resolve=>{done=resolve}),cancelPoint:async()=>done?.()
      },botRegion:async()=>undefined}})
    },platform)
    await page.goto('/bot')
    await page.locator('[data-companion=face] > button').click()
    const input=page.locator('[data-bot-input]')
    const hint=page.locator('#bar-switch')
    await expect(input).toBeFocused()
    await expect(input).toHaveAttribute('placeholder','悬停在任意内容上，点击即可选择')
    await expect(page.locator('main[data-companion=bar]')).toHaveAttribute('data-dark',String(dark))
    await expect(hint).toHaveText('Tab切换 Bot')
    await expect(hint).toBeInViewport({ratio:1})
    await page.evaluate(()=>document.fonts.ready)
    await page.screenshot({path:'test-results/bar-'+platform+'.png',omitBackground:true})
    await input.press('Tab')
    await expect(input).toHaveAttribute('aria-label',/Nova/)
    await input.fill('问题')
    await expect(hint).toHaveCount(0)
    await input.fill('')
    await input.press('Escape')
    await expect(input).toHaveAttribute('placeholder','问点什么…')
    await expect(hint).toBeVisible()
    await page.setViewportSize({width:340,height:64})
    await expect(hint).toBeHidden()
    await expect(page.locator('[data-bot-send]')).toBeInViewport({ratio:1})
  }finally{await page.close()}
})

test('Mac companion opens in one line and expands only for Chat',async({page})=>{
  await prepare(page,false,'55df4751-0588-40cc-bd8f-5482bfae3620')
  await page.setViewportSize({width:720,height:64})
  await page.addInitScript(()=>{
    let update:(show:boolean,pick:boolean,small:boolean)=>void
    let done:(data?:unknown)=>void
    Object.assign(window,{wttBotWindow:{platform:'darwin',companion:{
      quickBar:true,onView:(cb:typeof update)=>{update=cb;return ()=>{}},
      action:async(op:string)=>{if(op!=='expand')update(op==='bar',false,op==='bar')},
      pointHere:async()=>undefined,referenceHere:()=>new Promise(resolve=>{
        done=resolve
        document.body.dataset.picker=document.querySelector('[data-bot-input]')?.getAttribute('aria-label')||''
      }),
      cancelPoint:async()=>done?.()
    },botRegion:async()=>undefined}})
    window.addEventListener('qa-pick',()=>done({context:{app:'TextEdit',title:'Report',text:'Test 8437'}}))
  })
  await page.goto('/bot')
  await page.locator('[data-companion=face] > button').click()
  const input=page.locator('[data-bot-input]')
  await expect(input).toBeFocused()
  await expect(page.locator('[data-companion=bar]')).toBeVisible()
  await expect(input).toHaveAttribute('placeholder','Hover over anything, click to select')
  await expect(page.locator('#bar-switch')).toBeVisible()
  await page.screenshot({path:'test-results/mac-bar.png'})
  await input.press('Tab')
  await expect(input).toHaveAttribute('aria-label',/Nova/)
  await expect(page.locator('body')).toHaveAttribute('data-picker',/Nova/)
  await page.evaluate(()=>window.dispatchEvent(new Event('qa-pick')))
  await expect(page.getByRole('button',{name:/Preview TextEdit/})).toBeVisible()
  await expect(input).toHaveAttribute('placeholder','Ask anything…')
  await expect(page.locator('#bar-switch')).toHaveCount(0)
  await input.fill('Read this')
  await page.screenshot({path:'test-results/mac-bar-ref.png'})
  await expect(page.locator('[data-bot-send]')).toBeInViewport({ratio:1})
  await expect(input).toBeInViewport({ratio:1})
  await page.getByRole('button',{name:'Expand chat'}).click()
  await expect(page.locator('[data-companion=chat]')).toBeVisible()
  await expect(input).toHaveValue('Read this')
  await page.setViewportSize({width:428,height:590})
  const card=page.getByRole('button',{name:/Preview TextEdit/})
  await card.click()
  await page.getByRole('dialog').getByRole('button',{name:'Close'}).click()
  await expect(input).toBeFocused()
  await page.getByRole('button',{name:'Switch Bot'}).click()
  await page.getByRole('button',{name:'Atlas',exact:true}).click()
  await expect(input).toHaveAttribute('aria-label',/Atlas/)
  await expect(input).toHaveValue('')
  await expect(card).toBeVisible()
  await input.press('Tab')
  await expect(input).toHaveValue('Read this')
})

test('Wayland companion opens without a modal and stages only the selected portal window',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    let update:(shown:boolean,pick:boolean,small:boolean)=>void
    let calls=0
    Object.assign(window,{wttBotWindow:{platform:'linux',companion:{
      quickBar:true,portalPicker:true,windowDrafts:true,
      onView:(cb:typeof update)=>{update=cb;return ()=>{}},
      action:async(op:string)=>{if(op!=='expand')update(op==='bar',false,op==='bar')},
      referenceHere:async()=>{
        document.body.dataset.chooser=String(++calls)
        if(calls===1)return
        return {portal:true,images:[document.createElement('canvas').toDataURL()]}
      },
    },botRegion:async()=>undefined}})
  })
  const requests:string[]=[]
  await page.route('**/bot/*/uploads**',r=>{
    requests.push(r.request().method())
    return r.fulfill({json:r.request().url().endsWith('/uploads')?{kind:'image',id:'portal',chunk:10240}:
      r.request().method()==='PUT'?{offset:r.request().postDataBuffer()!.length}:{visual:true}})
  })
  const sends:unknown[]=[]
  await page.route('**/bot/*/send',r=>{sends.push(r.request().postDataJSON());return r.fulfill({json:{id:'reply'}})})
  await page.goto('/bot')
  await page.locator('[data-companion=face] > button').click()
  const select=page.getByRole('button',{name:'Select window'})
  await expect(select).toBeVisible()
  expect(await page.locator('body').getAttribute('data-chooser')).toBeNull()
  await select.click()
  await expect(page.locator('body')).toHaveAttribute('data-chooser','1')
  await expect(page.locator('[data-bot-attachments]')).toHaveCount(0)
  await select.click()
  await expect(page.getByRole('button',{name:/Preview Selection/})).toBeVisible()
  expect(requests).toEqual([])
  await page.locator('[data-bot-send]').click()
  await expect.poll(()=>sends.length).toBe(1)
  expect(sends[0]).toMatchObject({attachment:{upload_id:'portal'},files:[]})
})

test('quiet Windows dictation retains one character, punctuation and the existing draft',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{
      const ctx=new AudioContext({sampleRate:48000})
      const output=ctx.createMediaStreamDestination()
      const tone=ctx.createOscillator()
      const gain=ctx.createGain()
      gain.gain.value=.007
      tone.connect(gain).connect(output)
      await ctx.resume()
      tone.start(ctx.currentTime+.1)
      tone.stop(ctx.currentTime+.55)
      output.stream.getAudioTracks()[0].addEventListener('ended',()=>void ctx.close())
      return output.stream
    }
  })
  const sizes:number[]=[]
  await page.route('**/bot/'+bot+'/speech',route=>{
    sizes.push(route.request().postDataBuffer()?.length||0)
    return route.fulfill({json:{text:['好','收到。',''][sizes.length-1]}})
  })
  await page.goto('/bot')
  const mic=page.getByRole('button',{name:'Start voice input',exact:true})
  const input=page.locator('[data-bot-input]')
  await mic.click()
  await expect(input).toHaveValue('好')
  await input.fill('前后')
  await input.evaluate((element:HTMLTextAreaElement)=>element.setSelectionRange(1,1))
  await mic.click()
  await expect(input).toHaveValue('前收到。后')
  await mic.click()
  await expect(page.getByText(/No speech recognized/)).toBeVisible()
  await expect(input).toHaveValue('前收到。后')
  expect(sizes).toHaveLength(3)
  expect(sizes.every(n=>n>=6400&&n%3200===0)).toBe(true)
})

for(const cancel of [false,true])test('companion voice keeps a crop local until speech and respects hangup: '+cancel,async({page})=>{
  await prepare(page,false)
  await page.setViewportSize({width:494,height:64})
  await page.addInitScript(()=>{
    let update:(shown:boolean,pick:boolean,small:boolean)=>void
    Object.assign(window,{wttBotWindow:{platform:'linux',companion:{
      quickBar:true,windowDrafts:true,
      onView:(cb:typeof update)=>{update=cb;return ()=>{}},
      action:async(op:string)=>{if(op!=='expand')update(op==='bar',false,op==='bar')},
      referenceHere:async()=>({images:[document.createElement('canvas').toDataURL()]}),
    },botRegion:async()=>undefined}})
    navigator.mediaDevices.getUserMedia=async()=>{
      const audio=new AudioContext()
      const target=audio.createMediaStreamDestination()
      const tone=audio.createOscillator()
      tone.connect(target)
      await audio.resume()
      tone.start()
      tone.stop(audio.currentTime+0.55)
      return target.stream
    }
  })
  const events:string[]=[],sends:unknown[]=[]
  let resume:()=>void
  const gate=new Promise<void>(resolve=>{resume=resolve})
  await page.route('**/bot/'+bot+'/speech',r=>{
    events.push('speech')
    return r.fulfill({json:{text:'Describe the crop'}})
  })
  await page.route('**/bot/'+bot+'/uploads**',async r=>{
    if(r.request().url().endsWith('/uploads')){
      events.push('upload')
      await gate
      return r.fulfill({json:{id:'crop',chunk:10240,kind:'image'}})
    }
    return r.fulfill({json:r.request().method()==='PUT'?{offset:r.request().postDataBuffer()!.length}:{visual:true}})
  })
  await page.route('**/bot/'+bot+'/send',r=>{sends.push(r.request().postDataJSON());return r.fulfill({json:{id:'reply'}})})
  await page.goto('/bot')
  await page.locator('[data-companion=face] > button').click()
  await expect(page.getByRole('button',{name:/Preview Selection/})).toBeVisible()
  expect(events).toEqual([])
  await page.getByRole('button',{name:'Expand chat'}).click()
  await page.setViewportSize({width:428,height:590})
  await page.getByRole('button',{name:'Start voice chat',exact:true}).click()
  await expect.poll(()=>events).toEqual(['speech','upload'])
  if(cancel)await page.getByRole('button',{name:'Hang up'}).click()
  resume!()
  if(cancel){
    await expect(page.locator('progress')).toHaveCount(0)
    await expect(page.getByRole('button',{name:/Preview Selection/})).toBeVisible()
    expect(sends).toEqual([])
  }else{
    await expect.poll(()=>sends.length).toBe(1)
    expect(sends[0]).toMatchObject({prompt:'Describe the crop',attachment:{upload_id:'crop'},voice_call:expect.any(String)})
  }
})

test('companion restores its own last Bot only after roster validation',async({page})=>{
  const nova='55df4751-0588-40cc-bd8f-5482bfae3620'
  await prepare(page,false,nova)
  await page.addInitScript(main=>{
    localStorage.setItem('wtt.bot.main.fixture',main)
    let update:(show:boolean,pick:boolean,small:boolean)=>void
    Object.assign(window,{wttBotWindow:{platform:'win32',selectBot:async()=>{},companion:{
      quickBar:true,onView:(cb:typeof update)=>{update=cb;return ()=>{}},
      action:async(op:string)=>update(op==='bar',false,op==='bar'),
    }}})
  },bot)
  await page.goto('/bot')
  const face=page.locator('[data-companion=face] > button')
  await expect(face).toHaveAccessibleName(/Atlas/)
  await face.click()
  await page.locator('[data-bot-input]').press('Tab')
  await expect(page.locator('[data-bot-input]')).toHaveAccessibleName('Message Nova')
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem('wtt.bot.companion.fixture'))).toBe(nova)
  await page.reload()
  await expect(face).toHaveAccessibleName(/Nova/)
  expect(await page.evaluate(()=>localStorage.getItem('wtt.bot.main.fixture'))).toBe(bot)
  await page.route('**/api/wtt/bot',r=>r.fulfill({json:{paid:true,bots:[
    {id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},
    {id:nova,name:'Nova',hidden:true,avatar:1,model:'flash',updated:stamp}
  ]}}))
  const loads:string[]=[]
  page.on('request',r=>{if(r.url().includes(nova+'?limit='))loads.push(r.url())})
  await page.reload()
  await expect(face).toHaveAccessibleName(/Atlas/)
  expect(loads).toEqual([])
})

test('Tab picks a Bot for an application window without mixing drafts',async({page})=>{
  const nova='55df4751-0588-40cc-bd8f-5482bfae3620'
  await prepare(page,true,nova)
  await page.setViewportSize({width:428,height:590})
  await page.addInitScript(()=>{
    let update:(show:boolean,pick:boolean)=>void
    let done:(data?:unknown)=>void
    Object.assign(window,{wttBotWindow:{platform:'win32',companion:{
      onView:(cb:typeof update)=>{update=cb;return ()=>{}},
      action:async(op:string)=>update(op==='chat',false),
      pointHere:async()=>undefined,
      referenceHere:()=>new Promise(resolve=>{done=resolve}),
      cancelPoint:async()=>done?.()
    },botRegion:async()=>undefined}})
    window.addEventListener('qa-pick',()=>done({context:{app:'Editor',title:'Quarterly Report',text:'Subtotal 934'}}))
  })
  const sends:string[]=[]
  await page.route('**/bot/*/send',r=>{sends.push(r.request().url());return r.fulfill({json:{id:'reply'}})})
  await page.goto('/bot')
  await page.locator('[data-companion=face] > button').click()
  const input=page.locator('[data-bot-input]')
  await expect(page.getByRole('button',{name:'Stop pointing'})).toBeVisible()
  await input.fill('Atlas private')
  await input.press('Tab')
  await expect(input).toHaveAttribute('placeholder',/Nova/)
  await expect(input).toHaveValue('')
  await expect(page.getByRole('button',{name:'Stop pointing'})).toBeVisible()
  await input.press('Shift+Tab')
  await expect(input).toHaveValue('Atlas private')
  await expect(page.getByRole('button',{name:'Stop pointing'})).toBeVisible()
  await input.press('Escape')
  await expect(page.getByRole('button',{name:'Point and Chat'})).toBeEnabled()
  await input.press('Tab')
  await expect(input).toHaveAttribute('placeholder',/Nova/)
  await page.getByRole('button',{name:'Point and Chat'}).click()
  await expect(input).toBeFocused()
  await expect(page.getByRole('button',{name:'Stop pointing'})).toBeVisible()
  await page.evaluate(()=>window.dispatchEvent(new Event('qa-pick')))
  const card=page.getByRole('button',{name:/Preview Editor/})
  await expect(card).toBeVisible()
  await input.press('Shift+Tab')
  await expect(input).toHaveValue('Atlas private')
  await expect(card).toBeVisible()
  await input.press('Tab')
  await expect(input).toHaveAttribute('placeholder',/Nova/)
  await expect(input).toHaveValue('')
  await input.fill('Summarize the selected window')
  await page.screenshot({path:'test-results/window-reference.png'})
  await page.locator('[data-bot-send]').click()
  await expect.poll(()=>sends.length).toBe(1)
  expect(sends[0]).toContain('/'+nova+'/send')
})

test('a visual pick keeps both the offline application and the selected image',async({page})=>{
  const nova='55df4751-0588-40cc-bd8f-5482bfae3620'
  await prepare(page,true,nova)
  await page.setViewportSize({width:494,height:64})
  await page.addInitScript(()=>{
    let update:(shown:boolean,pick:boolean,small:boolean)=>void
    Object.assign(window,{wttBotWindow:{platform:'win32',companion:{
      onView:(cb:typeof update)=>{update=cb;return ()=>{}},
      quickBar:true,action:async(op:string)=>{if(op!=='expand')update(op==='bar',false,op==='bar')},
      windowDrafts:true,
      referenceHere:async()=>{
        const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!
        ctx.fillStyle='#44bd97'
        ctx.fillRect(0,0,300,150)
        return {context:{app:'Offline editor',title:'Notes',element:{role:'button',label:'Calculate'}},images:[canvas.toDataURL()]}
      }
    },botRegion:async()=>undefined}})
  })
  const requests:string[]=[]
  await page.route('**/bot/*/uploads**',r=>{
    const req=r.request()
    requests.push(req.url())
    return r.fulfill({json:req.url().endsWith('/uploads')?{kind:'image',id:'visual',chunk:10240}:
      req.method()==='PUT'?{offset:req.postDataBuffer()!.length}:{visual:true,readable:true}})
  })
  const sends:unknown[]=[]
  await page.route('**/bot/'+nova+'/send',r=>{sends.push(r.request().postDataJSON());return r.fulfill({json:{id:'reply'}})})
  await page.goto('/bot')
  await page.locator('[data-companion=face] > button').click()
  await expect(page.getByRole('button',{name:/Preview Offline editor/})).toBeVisible()
  for(const width of [494,395,340]){
    await page.setViewportSize({width,height:64})
    await expect(page.locator('[data-companion=bar]')).toBeVisible()
    for(const selector of ['[data-bot-input]','[data-bot-send]','[data-window-card]','[data-picture-preview]'])
      await expect(page.locator(selector)).toBeInViewport({ratio:1})
    await page.screenshot({path:'test-results/inline-picture-'+width+'.png'})
  }
  await page.getByRole('button',{name:/Preview Selection/}).click()
  await page.setViewportSize({width:428,height:590})
  await expect(page.locator('[data-companion=chat]')).toBeVisible()
  await page.getByRole('dialog').getByRole('button',{name:'Close'}).click()
  const input=page.locator('[data-bot-input]')
  await expect(input).toBeFocused()
  await input.press('Tab')
  await expect(input).toHaveAttribute('placeholder',/Nova/)
  await expect(page.getByRole('button',{name:/Preview Selection/})).toBeVisible()
  expect(requests).toEqual([])
  await page.locator('[data-bot-send]').click()
  await expect.poll(()=>sends.length).toBe(1)
  expect(requests).toHaveLength(3)
  expect(requests.every(r=>r.includes('/'+nova+'/uploads'))).toBe(true)
  expect(sends[0]).toMatchObject({attachment:{window:{app:'Offline editor',element:{role:'button',label:'Calculate'}}},files:[{upload_id:'visual'}]})
})

test('a page pick stays local until Send and passes the link, not pixels',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    let update:(show:boolean,pick:boolean)=>void
    Object.assign(window,{wttBotWindow:{platform:'darwin',companion:{
      onView:(cb:typeof update)=>{update=cb;return ()=>{}},
      action:async(op:string)=>update(op==='chat',false),
      pointHere:async()=>{throw Error('unexpected screenshot')},
      referenceHere:async()=>({context:{app:'Browser',title:'QA',url:'https://example.org/docs',text:'Test 8731',
        element:{role:'link',label:'Detail',link:'https://example.net/detail',ancestors:['table','row: 3'],
          row_cells:[{column:'Units',text:'8153'}]}}})
    },botRegion:async()=>undefined}})
  })
  const uploads:string[]=[],sends:unknown[]=[]
  page.on('request',r=>{if(r.url().endsWith('/uploads')&&r.method()==='POST')uploads.push(r.url())})
  await page.route('**/bot/*/send',r=>{sends.push(r.request().postDataJSON());return r.fulfill({json:{id:'reply'}})})
  await page.goto('/bot')
  await page.locator('[data-companion=face] > button').click()
  await page.getByRole('button',{name:/Preview Browser/}).click()
  await expect(page.locator('dialog[open]')).toContainText('https://example.org/docs')
  await expect(page.locator('dialog[open]')).toContainText('table › row: 3 › link')
  await expect(page.getByRole('rowheader',{name:'Units'})).toBeVisible()
  await expect(page.getByRole('cell',{name:'8153'})).toBeVisible()
  await expect(page.locator('dialog[open] a').last()).toHaveAttribute('href','https://example.net/detail')
  await page.keyboard.press('Escape')
  expect(sends).toEqual([])
  await page.getByRole('button',{name:'Point and Chat',exact:true}).click()
  await expect(page.getByRole('button',{name:/Preview Browser/})).toHaveCount(2)
  await page.getByRole('button',{name:/Remove Browser/}).last().click()
  await page.locator('[data-bot-input]').evaluate(el=>{
    const data=new DataTransfer()
    data.setData('text/uri-list','https://example.org/info?token=private&page=5')
    el.dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}))
  })
  await expect(page.getByRole('button',{name:'Preview Link · example.org'})).toBeVisible()
  await page.locator('[data-bot-input]').fill('What is selected?')
  await page.locator('[data-bot-send]').click()
  await expect.poll(()=>sends.length).toBe(1)
  expect(sends[0]).toMatchObject({prompt:'What is selected?',attachment:{window:{app:'Browser',title:'QA',url:'https://example.org/docs',text:'Test 8731'}}})
  expect(sends[0]).toMatchObject({files:[{window:{app:'Link',url:'https://example.org/info?page=5'}}]})
  expect(JSON.stringify(sends[0])).not.toContain('.txt')
  const send=page.locator('[data-bot-send]')
  await expect(send).toBeDisabled()
  await page.getByRole('button',{name:'Point and Chat',exact:true}).click()
  await expect(send).toBeEnabled()
  if(await page.evaluate(()=>matchMedia('(pointer: coarse)').matches))await send.click()
  else await page.locator('[data-bot-input]').press('Enter')
  await expect.poll(()=>sends.length).toBe(2)
  expect(sends[1]).toMatchObject({prompt:'Summarize the attached content.',attachment:{window:{url:'https://example.org/docs'}}})
  expect(sends[1]).toMatchObject({attachment:{window:{element:{role:'link',link:'https://example.net/detail',
    row_cells:[{column:'Units',text:'8153'}]}}}})
  expect(uploads).toEqual([])
})

test('one pet click arms pointing alongside an editable draft; Escape keeps chat',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    let update:(show:boolean,pick:boolean)=>void
    let finish:(value?:string[])=>void
    Object.assign(window,{wttBotWindow:{platform:'darwin',companion:{
      onView:(cb:typeof update)=>{update=cb;return ()=>{}},
      action:async(op:string)=>update(op==='chat',false),
      pointHere:()=>new Promise<string[]|undefined>(resolve=>{finish=resolve}),
      cancelPoint:async()=>finish?.()
    },botRegion:async()=>undefined}})
  })
  const uploads:string[]=[]
  page.on('request',r=>{if(r.url().endsWith('/uploads')&&r.method()==='POST')uploads.push(r.url())})
  await page.goto('/bot')
  await page.locator('[data-companion=face] > button').click()
  const input=page.locator('[data-bot-input]')
  await expect(page.getByRole('button',{name:'Stop pointing'})).toBeVisible()
  await input.fill('Plain text draft')
  await input.press('Escape')
  await expect(input).toHaveValue('Plain text draft')
  await expect(page.getByRole('button',{name:'Point and Chat',exact:true})).toBeEnabled()
  expect(uploads).toEqual([])
})

test('workshop creates, updates and withdraws one preview for the active Bot', async ({page})=>{
  await prepare(page,false)
  const url='https://preview-'+'a'.repeat(32)+'.ai-puppet.com/'
  let live=false
  const prompts:string[]=[]
  let revision=0
  await page.route('**/bot/'+bot+'/preview*',async route=>{
    const req=route.request()
    if(req.method()==='POST'){
      expect(req.postDataJSON().revision).toBe(revision++)
      prompts.push(req.postDataJSON().prompt)
      live=true
    }else if(req.method()==='DELETE'){
      const expected=new URL(req.url()).searchParams.get('revision')
      if(expected!==String(revision))
        return route.fulfill({status:409,json:{detail:'Preview changed; refresh before trying again'}})
      revision++
      live=false
    }
    await route.fulfill({json:{busy:false,revision,published:live,url:live?url:null,prompt:prompts.at(-1)}})
  })
  await page.goto('/bot')
  await page.getByRole('button',{name:'Composer actions'}).click()
  await page.getByText('More tools',{exact:true}).click()
  await page.getByText('App studio',{exact:true}).first().click()
  const field=page.getByRole('textbox',{name:'App request'})
  await field.fill('Build counter')
  await page.getByRole('button',{name:'Create public preview'}).click()
  const link=page.getByRole('link',{name:'Open preview'})
  await expect(link).toHaveAttribute('href',url)
  await field.fill('Add reset')
  await page.getByRole('button',{name:'Update public preview'}).click()
  await expect(field).toHaveValue('')
  expect(prompts).toEqual(['Build counter','Add reset'])
  // A newer site was published on another device while this tab was idle.
  revision++
  prompts.push('New version from second device')
  page.once('dialog',d=>d.accept())
  await page.getByRole('button',{name:'Take offline'}).click()
  await expect(page.getByText('New version from second device')).toBeVisible()
  await expect(link).toHaveAttribute('href',url)
  await expect(page.getByText(/Preview changed/)).toBeVisible()
  page.once('dialog',d=>d.accept())
  await page.getByRole('button',{name:'Take offline'}).click()
  await expect(link).toHaveCount(0)
})

test('computer labels sync independently of permissions and room reviews appear in the sidebar', async ({page})=>{
  await prepare(page,false)
  const device='ad321a20-3241-4273-9a36-f1374c1fb70a'
  await page.setViewportSize({width:1100,height:800})
  await page.addInitScript(device=>Object.assign(window,{wttBotWindow:{
    botDevice:async()=>device,botAdapters:async()=>[],botRemote:async()=>null,reviewBotTool:async()=>({ok:true}),
    localDsh:true,platform:'darwin'
  }}),device)
  await page.route('**/bot/devices/register',r=>r.fulfill({json:{ok:true}}))
  await page.route('**/bot/rooms*',r=>r.fulfill({json:[{
    id:'room',name:'Quality',members:[bot],updated:stamp,reviews:r.request().url().endsWith('?review_device='+device)?1:0
  }]}))
  let label=''
  await page.route('**/bot/'+bot+'/device-rules',r=>r.fulfill({json:[{
    device,platform:'darwin',label,label_version:label?4:3,version:42,rules:{write:'deny'},seen:stamp
  }]}))
  await page.route('**/bot/devices/name',r=>{
    expect(r.request().postDataJSON()).toEqual({device,label:'Design Mac',version:3})
    label='Design Mac'
    return r.fulfill({json:{label,version:4}})
  })
  await page.goto('/bot')
  await expect(page.getByText('Review here · 1')).toBeVisible()
  await page.getByRole('button',{name:'Settings',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'WTT Bot settings'})
  await dialog.getByRole('button',{name:'Permissions',exact:true}).click()
  await dialog.getByRole('button',{name:/Rename computer/}).click()
  await dialog.getByLabel('Computer name').fill('Design Mac')
  await dialog.getByRole('button',{name:'Save',exact:true}).click()
  await expect(dialog.getByRole('combobox',{name:'Device',exact:true})).toContainText('Design Mac (here)')
  await expect(dialog.getByRole('combobox',{name:'Write and merge'})).toHaveValue('deny')
})

test('room computer actions require the selected desktop and the current call', async ({page})=>{
  await prepare(page,false)
  const room='00000000-0000-4000-8000-000000000123'
  await page.addInitScript(()=>{Object.assign(window,{wttBotWindow:{
    botDevice:async()=>'desktop',botAdapters:async()=>[],botRemote:async()=>null,
    reviewBotTool:async(...args:string[])=>{document.body.dataset.review=args.slice(0,3).join(':');return {ok:true}},
    localDsh:true,platform:'darwin'
  }})})
  const action={kind:'desktop_tool',call:'review1'}
  await page.route('**/bot/rooms/'+room,route=>route.fulfill({json:{
    id:room,name:'Review',members:[bot],more:false,turns:[{id:'t',prompt:'Check',created:stamp,replies:[
      {bot,name:'Atlas',avatar:0,run:'qa',status:'approval',answer:'',place:'local',agent:'bot',location:{host:'Mac · abcd1234'},action}
    ]}]
  }}))
  let device='wrong'
  await page.route('**/bot/'+bot+'/runs/qa',route=>route.fulfill({json:{
    id:'qa',status:'approval',action:{...action,room,device}
  }}))
  await page.goto('/bot?bot_room='+room)
  await expect(page.getByText(/Mac · abcd1234 · WTT Bot/)).toBeVisible()
  const button=page.getByRole('button',{name:'Review computer action'})
  await button.click()
  await expect(page.getByText('Review on the selected computer')).toBeVisible()
  expect(await page.locator('body').getAttribute('data-review')).toBeNull()
  device='desktop'
  await button.click()
  await expect(page.locator('body')).toHaveAttribute('data-review',bot+':qa:review1')
})

test('group addresses Bots by name, not by legacy role keywords', async ({page})=>{
  await prepare(page,false)
  const room='00000000-0000-4000-8000-000000000124'
  const other='00000000-0000-4000-8000-000000000125'
  const lead={id:bot,name:'Atlas',primary:true,avatar:0,model:'flash',updated:stamp}
  await page.route('**/api/wtt/bot',route=>route.fulfill({json:{paid:true,bots:[
    lead,{...lead,id:other,name:'Nova',primary:false,role:'研发 code'}
  ]}}))
  await page.route('**/bot/rooms/'+room,route=>route.fulfill({json:{
    id:room,name:'Review',members:[other,bot],more:false,turns:[]
  }}))
  await page.setViewportSize({width:1024,height:768})
  await page.goto('/bot?bot_room='+room)
  const input=page.getByPlaceholder('Message Review')
  const area=page.locator('[data-bot-composer]')
  const nova=area.getByRole('button',{name:'Nova',exact:true})
  await input.fill('Review the code')
  await expect(nova).toHaveAttribute('aria-pressed','false')
  await expect(area.getByRole('button',{name:'Atlas',exact:true})).toHaveAttribute('aria-pressed','true')
  await input.fill('@Nova review the code')
  await expect(nova).toHaveAttribute('aria-pressed','true')
  await page.getByRole('button',{name:'Manage members'}).click()
  await expect(page.getByRole('dialog').getByText('Nova',{exact:false})).toBeVisible()
  await expect(page.locator('body')).not.toContainText('研发')
})

for (const mixed of [false,true]) test('room preserves Auto without a local grant, mixed='+mixed,async({page})=>{
  const room='00000000-0000-4000-8000-000000000125'
  const other='00000000-0000-4000-8000-000000000126'
  await prepare(page,false,other)
  await page.addInitScript(({bot,mixed})=>{
    localStorage.setItem('wtt.bot.computers.'+bot,JSON.stringify({place:'auto'}))
    Object.assign(window,{wttBotWindow:{
      botDevice:async()=>'desktop',botAdapters:async()=>[],botRemote:async()=>null,
      localDsh:true,platform:'darwin',roomAutoDispatch:mixed,
      sendBotDispatch:async(_target:string,_token:string,body:unknown)=>{
        document.body.dataset.dispatched=JSON.stringify(body)
        return 'task'
      }
    }})
  },{bot,mixed})
  await page.route('**/bot/rooms/'+room,route=>route.fulfill({json:{
    id:room,name:'Review',members:[bot,other],more:false,turns:[{id:'t',prompt:'Check',created:stamp,replies:[
      {bot,name:'Atlas',avatar:0,run:'qa',status:'done',answer:'Done',place:'local',agent:'bot',
        location:{automatic:true,place:'local',host:'Studio Mac'}}
    ]}]
  }}))
  const calls:any[]=[]
  await page.route('**/bot/rooms/'+room+'/send',route=>{
    calls.push(route.request().postDataJSON())
    return route.fulfill({json:{id:'task'}})
  })
  await page.setViewportSize({width:1100,height:750})
  await page.goto('/bot?bot_room='+room)
  await expect(page.locator('[data-bot-stream]')).toContainText('Auto · Studio Mac · WTT Bot')
  const composer=page.locator('[data-bot-composer]')
  if(mixed)await composer.getByRole('button',{name:'@All'}).click()
  else await composer.getByRole('button',{name:'Atlas'}).click()
  await expect(composer.getByText('Atlas · Auto · WTT Bot')).toBeVisible()
  const input=page.getByPlaceholder('Message Review')
  await input.fill('What is the time?')
  await composer.getByRole('button',{name:'Send',exact:true}).click()
  await expect(input).toHaveValue('')
  const submission=await page.locator('body').getAttribute('data-dispatched')
  expect(calls).toHaveLength(mixed?0:1)
  expect(!!submission).toBe(mixed)
  const body=mixed?JSON.parse(submission!):calls[0]
  expect(body.destinations).toEqual([{bot,place:'auto',agent:'bot'},
    ...(mixed?[{bot:other,place:'local',agent:'bot'}]:[])])
})

test('room composer grows without losing scroll position or keyboard access', async ({page})=>{
  await prepare(page,false)
  const room='00000000-0000-4000-8000-000000000123'
  await page.route('**/bot/rooms/'+room,route=>route.fulfill({json:{
    id:room,name:'Review',members:[bot],more:false,
    turns:Array.from({length:15},(_,i)=>({id:String(i),prompt:'Check '+i,created:stamp,replies:[
      {bot,name:'Atlas',avatar:0,run:String(i),status:'done',answer:'Done'}
    ]}))
  }}))
  await page.setViewportSize({width:929,height:686})
  await page.goto('/bot?bot_room='+room)
  const stream=page.locator('[data-bot-stream]')
  const input=page.getByPlaceholder('Message Review')
  await expect(input).toBeVisible()
  await expect(page.getByRole('button',{name:'Attach text file'})).toBeVisible()
  await expect(input).toHaveCSS('height','36px')
  await input.fill('draft\n'.repeat(20))
  await expect(input).toHaveCSS('height','150px')
  await expect.poll(()=>stream.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(2)
  await stream.evaluate(el=>el.scrollTop=10)
  await page.getByRole('button',{name:'Jump to latest'}).click()
  await input.clear()
  await expect(input).toHaveCSS('height','36px')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.getByRole('button',{name:'Manage members'}).click()
  await expect(page.locator('dialog[open]')).toHaveCSS('animation-name','none')
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await page.getByRole('button',{name:'Search',exact:true}).click()
  await page.getByRole('searchbox').fill('Tasks')
  await page.getByRole('option',{name:/Tasks.*Shortcut/}).click()
  await expect(page.locator('aside[aria-label="Tasks"]')).toBeVisible()
})

test('chat stays pinned across reflow unless the reader scrolled up', async ({page})=>{
  await prepare(page,false)
  await page.setViewportSize({width:1100,height:720})
  await page.goto('/desktop?bot=1')
  const stream=page.locator('[data-bot-stream]')
  const article=stream.locator('article').first()
  await expect(article).toBeVisible()
  const gap=()=>stream.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)
  await article.evaluate(el=>{el.style.minHeight='1200px'})
  await expect.poll(gap).toBeLessThan(2)
  await page.setViewportSize({width:840,height:550})
  await expect.poll(gap).toBeLessThan(2)
  await article.evaluate(el=>{
    el.style.minHeight='2400px'
    el.closest('[data-bot-stream]')!.dispatchEvent(new Event('scroll'))
  })
  await expect.poll(gap).toBeLessThan(2)
  await stream.evaluate(el=>{el.scrollTop=50})
  await expect(page.getByRole('button',{name:'Jump to latest'})).toBeVisible()
  await article.evaluate(el=>{el.style.minHeight='2600px'})
  await page.setViewportSize({width:1000,height:700})
  await expect.poll(()=>stream.evaluate(el=>el.scrollTop)).toBe(50)
  await page.getByRole('button',{name:'Jump to latest'}).click()
  await expect.poll(gap).toBeLessThan(2)
})

for(const [label,filename,pattern] of [
  ['Meeting notes','minutes.vtt',/meeting notes/i],['Draft email reply','sample.eml',/draft a reply/i],
] as const)test(label+' stages an editable message without sending it',async({page})=>{
  await prepare(page,false)
  let sends=0
  page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/runs'))sends++})
  await page.route('**/bot/'+bot+'/uploads**',r=>{
    const path=new URL(r.request().url()).pathname
    const json=path.endsWith('/uploads')?{id:'sample',chunk:1024,kind:'document'}:
      path.endsWith('/finish')?{readable:true}:{offset:r.request().postDataBuffer()?.length}
    return r.fulfill({json})
  })
  await page.goto('/bot')
  const menu=page.getByRole('button',{name:'Composer actions'})
  const composer=page.locator('[data-bot-input]')
  for(const cancel of [true,false]){
    await menu.click()
    await page.getByText('More tools',{exact:true}).click()
    const pick=page.waitForEvent('filechooser')
    await page.getByRole('button',{name:label,exact:true}).click()
    await (await pick).setFiles(cancel?[]:[{name:filename,mimeType:'text/plain',buffer:Buffer.from('Demo meeting')}])
    if(cancel)await expect(composer).toHaveValue('')
  }
  await expect(composer).toHaveValue(pattern)
  await expect(page.locator('[data-bot-send]')).toBeEnabled()
  await composer.fill('Revised notes')
  expect(sends).toBe(0)
})

test('Bot rechecks native checkpoints on reconnect without resending or losing drafts',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    let checks=0
    Object.defineProperty(window,'wttDesktop',{value:{isDesktop:true,
      recoverBotTask:async(_bot:string,_token:string,run:string)=>{
        if(run!=='recover')throw Error('bad checkpoint')
        document.body.dataset.checks=String(++checks)
        if(checks===1)throw Error('offline')
      },
    }})
  })
  await page.route(recent,r=>r.fulfill({json:{profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},
    more:false,routines:[],runs:[{id:'recover',status:'failed',answer:'interrupted',created:stamp,updated:stamp,
      prompt:'Original task',steps:[{name:'desktop_dsh'}],action:{},artifact:{},tokens:1}]}}))
  let sends=0
  await page.route('**/bot/'+bot+'/send',r=>{sends++;return r.abort()})
  await page.goto('/bot')
  const input=page.locator('[data-bot-input]:not([data-login-input])')
  await input.fill('New draft')
  await expect(page.locator('body')).toHaveAttribute('data-checks','1')
  await page.evaluate(()=>window.dispatchEvent(new Event('online')))
  await expect(page.locator('body')).toHaveAttribute('data-checks','2',{timeout:1400})
  await expect(input).toHaveValue('New draft')
  expect(sends).toBe(0)
})

for(const status of [503,409,403])test('roster recovery after prolonged gateway response '+status,async({page})=>{
  await prepare(page,false)
  await page.clock.install()
  await page.addInitScript(status=>{
    Object.assign(window,{wttDesktop:{isDesktop:true,
      recoverBotTask:async(_bot:string,_token:string,run:string)=>{
        if(run!=='checkpoint')throw Error('unexpected target')
        const state=document.body.dataset
        state.attempts=String(Number(state.attempts||0)+1)
        if(state.gateway!=='up')throw Error('Desktop task unavailable: '+status)
        state.resumed=run
        return 'successor'
      },
    }})
  },status)
  let sends=0
  await page.route('**/bot/'+bot+'/send',r=>{sends++;return r.abort()})
  await page.route(recent,r=>r.fulfill({json:{profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},
    more:false,routines:[],runs:[{id:'checkpoint',status:'failed',answer:'interrupted',created:stamp,updated:stamp,
      prompt:'Original task',steps:[{name:'desktop_dsh'}],action:{},artifact:{},tokens:1}]}}))
  await page.goto('/bot')
  const input=page.locator('[data-bot-input]:not([data-login-input])')
  await input.fill('Keep the draft')
  const advance=async(ms:number)=>{
    const tick=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/bot')&&r.request().method()==='GET')
    await page.clock.fastForward(ms)
    await tick
  }
  for(const ms of [1000,2500,5500,12500,31000])await page.clock.fastForward(ms)
  await expect(page.locator('body')).toHaveAttribute('data-attempts','5')
  await page.evaluate(()=>{document.body.dataset.gateway='up'})
  await advance(65000)
  if(status===503)await expect(page.locator('body')).toHaveAttribute('data-resumed','checkpoint',{timeout:2000})
  await advance(65000)
  await expect(page.locator('body')).toHaveAttribute('data-attempts',status===503?'6':'5')
  await expect(input).toHaveValue('Keep the draft')
  expect(sends).toBe(0)
})

test('silent rotation resumes the rejected attachment chunk without discarding staged files',async({page})=>{
  await prepare(page,false)
  const session={userId:'alice',mobileWebSessionId:'first',accessToken:'first',
    accessTokenExpiresAt:Date.now()+3600000,expires:'2099-01-01'}
  await page.route('**/api/auth/session',r=>r.fulfill({json:session}))
  await page.addInitScript(session=>{
    let notify:((arg:unknown)=>void)|undefined
    Object.assign(window,{wttBotWindow:{
      onBotSession:(cb:typeof notify)=>{notify=cb;return()=>{notify=undefined}},
      renewBotSession:async(user:string,id:string,rejected:boolean)=>{
        if(user!=='alice'||id!=='first'||!rejected)throw Error('unexpected renewal')
        const next={...session,mobileWebSessionId:'second',accessToken:'second',accessTokenExpiresAt:Date.now()+7200000}
        notify?.(next)
        return next
      },
    }})
  },session)
  const requests:string[]=[]
  await page.route('**/bot/'+bot+'/uploads**',r=>{
    const url=new URL(r.request().url())
    const auth=r.request().headers().authorization
    const offset=Number(url.searchParams.get('offset'))
    if(url.pathname.endsWith('/uploads')){
      const name=r.request().postDataJSON().name
      return r.fulfill({json:{id:name.split('.')[0],chunk:4,kind:'document'}})
    }
    const method=r.request().method()
    const id=url.pathname.split('/uploads/')[1]
    requests.push([method,id,offset,auth].join(' '))
    if(offset===4&&auth==='Bearer first')
      return r.fulfill({status:401,json:{detail:'Invalid or expired token'}})
    return r.fulfill({json:method==='PUT'?{offset:offset+4}:{readable:true}})
  })
  await page.goto('/bot')
  const input=page.locator('[data-bot-input]:not([data-login-input])')
  await input.fill('Keep my attachments')
  const files=page.locator('input[type=file][multiple][data-bot]')
  await files.setInputFiles({name:'before.txt',mimeType:'text/plain',buffer:Buffer.from('test')})
  const before=page.getByRole('button',{name:'Remove before.txt'})
  await expect(before).toBeEnabled()
  await files.setInputFiles({name:'during.txt',mimeType:'text/plain',buffer:Buffer.from('abcdefghijkl')})
  await expect(page.getByRole('button',{name:'Remove during.txt'})).toBeEnabled()
  await expect(before).toBeEnabled()
  await expect(input).toHaveValue('Keep my attachments')
  expect(requests).toEqual(['PUT before 0 Bearer first','POST before/finish 0 Bearer first',
    'PUT during 0 Bearer first','PUT during 4 Bearer first','PUT during 4 Bearer second',
    'PUT during 8 Bearer second','POST during/finish 0 Bearer second'])
})

test('a room keeps its history and draft through a file preview renewal',async({page})=>{
  await prepare(page,false)
  const room='00000000-0000-4000-8000-000000000123'
  const session={userId:'alice',mobileWebSessionId:'first',accessToken:'first',
    accessTokenExpiresAt:Date.now()+3600000,expires:'2099-01-01'}
  await page.route('**/api/auth/session',r=>r.fulfill({json:session}))
  await page.addInitScript(session=>{
    let receive:((arg:unknown)=>void)|undefined
    Object.assign(window,{wttBotWindow:{
      onBotSession:(cb:typeof receive)=>{receive=cb;return()=>{receive=undefined}},
      renewBotSession:async()=>{
        const next={...session,mobileWebSessionId:'second',accessToken:'second',accessTokenExpiresAt:Date.now()+7200000}
        receive?.(next)
        return next
      },
    }})
  },session)
  let reads=0
  await page.route('**/bot/rooms/'+room,r=>{
    reads++
    return r.fulfill({json:{id:room,name:'Review',members:[bot],more:false,
      turns:[{id:'one',prompt:'Totals',created:stamp,replies:[{bot,name:'Atlas',avatar:0,run:'one',
        status:'done',answer:'Finished.',deliveries:[{name:'total.txt',size:4,upload_id:'sum'}]}]}]}})
  })
  const auth:string[]=[]
  await page.route('**/bot/'+bot+'/uploads/sum',r=>{
    auth.push(r.request().headers().authorization)
    return auth.length===1?r.fulfill({status:401,json:{detail:'Invalid or expired token'}})
      :r.fulfill({body:'5525',contentType:'application/octet-stream'})
  })
  await page.goto('/bot?bot_room='+room)
  const input=page.getByPlaceholder('Message Review')
  await input.fill('Recheck the total')
  await page.getByRole('button',{name:'total.txt',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'Preview total.txt'})).toContainText('5525')
  await page.keyboard.press('Escape')
  await expect(input).toHaveValue('Recheck the total')
  expect(reads).toBe(1)
  expect(auth).toEqual(['Bearer first','Bearer second'])
})

for(const cancel of [false,true])test('upload does not replay after '+(cancel?'cancel':'mismatched renewal'),async({page})=>{
  await prepare(page,false)
  await page.route('**/api/auth/session',r=>r.fulfill({json:{userId:'alice',mobileWebSessionId:'first',
    accessToken:'first',accessTokenExpiresAt:Date.now()+3600000,expires:'2099-01-01'}}))
  await page.addInitScript(cancel=>{
    Object.assign(window,{wttBotWindow:{renewBotSession:async()=>{
      document.body.dataset.renewing='yes'
      if(cancel)await new Promise(resolve=>window.addEventListener('test-release',resolve,{once:true}))
      return {userId:cancel?'alice':'bob',accessToken:'second',mobileWebSessionId:'second'}
    }}})
  },cancel)
  let puts=0,cleaned=0
  await page.route('**/bot/'+bot+'/uploads**',r=>{
    if(r.request().method()==='POST')return r.fulfill({json:{id:'test',chunk:4,kind:'document'}})
    if(r.request().method()==='DELETE'){cleaned++;return r.fulfill({json:{}})}
    puts++
    return r.fulfill({status:401,json:{detail:'Invalid or expired token'}})
  })
  await page.goto('/bot')
  await page.locator('input[type=file][multiple][data-bot]').setInputFiles(
    {name:'test.txt',mimeType:'text/plain',buffer:Buffer.from('test')})
  await expect(page.locator('body')).toHaveAttribute('data-renewing','yes')
  if(cancel){
    await page.getByRole('button',{name:'Cancel upload'}).click()
    await page.evaluate(()=>window.dispatchEvent(new Event('test-release')))
  }
  await expect.poll(()=>cleaned).toBe(1)
  expect(puts).toBe(1)
})

test('standalone desktop Chat uses the native API origin and separates slow renewal from read timeouts',async({page})=>{
  await prepare(page,false)
  await page.clock.install()
  const session={userId:'alice',mobileWebSessionId:'first',accessToken:'first',
    accessTokenExpiresAt:Date.now()+3600000,expires:'2099-01-01'}
  await page.route('**/api/auth/session',r=>r.fulfill({json:session}))
  await page.addInitScript(session=>{
    Object.assign(window,{wttBotWindow:{platform:'win32',localDsh:true,onBotSession:()=>()=>{},
      renewBotSession:async()=>{
        document.body.dataset.slowRenew='yes'
        await new Promise(resolve=>setTimeout(resolve,12000))
        return {...session,accessToken:'renewed',mobileWebSessionId:'next'}
      },
    }})
  },session)
  let relayed=0
  const reads:string[]=[]
  await page.route('**/api/wtt/bot**',r=>{relayed++;return r.fulfill({status:502})})
  await page.route('https://www.waxbyte.com/bot**',r=>{
    const path=new URL(r.request().url()).pathname
    const profile={id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp}
    const headers={'access-control-allow-origin':'*'}
    if(path==='/bot/'+bot){
      const bearer=r.request().headers().authorization
      reads.push(bearer)
      if(bearer==='Bearer first')return r.fulfill({headers,status:401,json:{detail:'Invalid or expired token'}})
      return r.fulfill({headers,json:{profile,routines:[],runs:[],more:false}})
    }
    return r.fulfill({headers,json:path==='/bot'?{paid:true,bots:[profile]}:[]})
  })
  await page.goto('/bot',{waitUntil:'domcontentloaded'})
  await expect(page.locator('body')).toHaveAttribute('data-slow-renew','yes')
  const input=page.locator('[data-bot-input]:not([data-login-input])')
  await input.fill('Draft during renewal')
  await page.clock.fastForward(12500)
  await expect(page.locator('[data-bot-send]')).toBeEnabled()
  await expect(input).toHaveValue('Draft during renewal')
  await expect(page.getByText(/Service temporarily unavailable/)).toHaveCount(0)
  expect(reads).toEqual(['Bearer first','Bearer renewed'])
  expect(relayed).toBe(0)
})

test('Chat reports an HTTP rejection instead of a misleading connection failure',async({page})=>{
  await prepare(page,false)
  await page.route(recent,r=>r.fulfill({status:403,body:'Forbidden'}))
  await page.goto('/bot')
  await expect(page.getByRole('alert').filter({hasText:'WTT · 403'})).toBeVisible()
  await expect(page.getByText(/Service temporarily unavailable/)).toHaveCount(0)
})

test('Bot restores a rejected first roster request before showing a login error',async({page})=>{
  await prepare(page,false)
  const session={userId:'alice',mobileWebSessionId:'first',accessToken:'first',
    accessTokenExpiresAt:Date.now()+3600000,expires:'2099-01-01'}
  await page.route('**/api/auth/session',r=>r.fulfill({json:session}))
  await page.addInitScript(session=>{
    let notify:((session:unknown)=>void)|undefined
    Object.assign(window,{wttDesktop:{isDesktop:true,
      onBotSession:(fn:typeof notify)=>{notify=fn;return()=>{notify=undefined}},
      renewBotSession:async(user:string,id:string,rejected:boolean)=>{
        if(user!==session.userId||id!==session.mobileWebSessionId||!rejected)return
        document.body.dataset.renewals=String(Number(document.body.dataset.renewals||0)+1)
        await new Promise(resolve=>setTimeout(resolve,200))
        const next={...session,accessToken:'second',mobileWebSessionId:'second',accessTokenExpiresAt:Date.now()+7200000}
        notify?.(next)
        return next
      },
    }})
    new MutationObserver(()=>{
      if(document.body?.innerText.includes('Invalid or expired token'))document.body.dataset.authFlash='yes'
    }).observe(document,{childList:true,subtree:true})
  },session)
  const reads:string[]=[]
  await page.route('**/api/wtt/bot**',async r=>{
    const auth=r.request().headers().authorization
    if(new URL(r.request().url()).pathname.endsWith('/bot'))reads.push(auth)
    if(auth!=='Bearer first')return r.fallback()
    await new Promise(resolve=>setTimeout(resolve,100))
    return r.fulfill({status:401,json:{detail:'Invalid or expired token'}})
  })
  await page.goto('/bot')
  await expect(page.locator('[data-bot-stream]')).toContainText('The desktop build passed',{timeout:4000})
  await expect(page.locator('body')).not.toHaveAttribute('data-auth-flash','yes')
  await expect(page.locator('body')).toHaveAttribute('data-renewals','1')
  expect(reads).toEqual(['Bearer first','Bearer second'])
})

test('Bot rotates an expired child in place, preserving drafts and retrying only authentication failures',async({page})=>{
  await prepare(page,false)
  const session={userId:'alice',user:{name:'Alice'},mobileWebSessionId:'first',accessToken:'first',
    accessTokenExpiresAt:Date.now()+3600000,expires:'2099-01-01'}
  await page.route('**/api/auth/session',r=>r.fulfill({json:session}))
  await page.addInitScript(session=>{
    let notify:((arg:unknown)=>void)|undefined
    let renewals=0
    const next={...session,mobileWebSessionId:'second',accessToken:'second',accessTokenExpiresAt:Date.now()+7200000}
    Object.defineProperty(window,'wttDesktop',{value:{isDesktop:true,
      onBotSession:(cb:typeof notify)=>{notify=cb;return()=>{notify=undefined}},
      onBotAccess:()=>{document.body.dataset.watching='yes';return()=>{}},
      revokeBotAccess:async()=>{document.body.dataset.revoked='yes'},
      renewBotSession:async(user:string,id:string,rejected:boolean)=>{
        if(user!=='alice'||id!=='first'||!rejected)throw Error('unexpected renewal')
        document.body.dataset.renewals=String(++renewals)
        notify?.(next)
        return next
      },
    }})
  },session)
  let release!:()=>void
  const gate=new Promise<void>(resolve=>{release=resolve})
  const reads:string[]=[]
  await page.route(recent,async r=>{
    reads.push(r.request().headers().authorization)
    if(reads.length>1)return r.fallback()
    await gate
    return r.fulfill({status:401,json:{detail:'Invalid or expired token'}})
  })
  let sends=0
  await page.route('**/bot/'+bot+'/send',r=>{
    sends++
    return r.fulfill({status:401,json:{detail:'Connector needs authorization'}})
  })
  await page.goto('/bot')
  const input=page.locator('[data-bot-input]:not([data-login-input])')
  try{await input.fill('Keep draft through renewal')}finally{release()}
  await expect(page.locator('[data-bot-stream]')).toContainText('The desktop build passed')
  await expect(input).toHaveValue('Keep draft through renewal')
  await expect(page.locator('body')).toHaveAttribute('data-watching','yes')
  await expect(page.locator('body')).not.toHaveAttribute('data-revoked','yes')
  expect(reads).toEqual(['Bearer first','Bearer second'])
  let checks=0
  await page.route('**/api/auth/session',r=>{ checks++;return r.abort() })
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await page.waitForTimeout(150)
  expect(checks).toBe(0)
  await expect(input).toHaveValue('Keep draft through renewal')
  await page.locator('[data-bot-send]').click()
  await expect(page.getByText('Connector needs authorization')).toBeVisible()
  expect(sends).toBe(1)
  await expect(page.locator('body')).toHaveAttribute('data-renewals','1')
})

test('switching Bots joins the pending preview without marking other chats read',async({page})=>{
  const nova='62180507-270e-4055-a19b-a33993d0628a'
  await page.setViewportSize({width:1250,height:840})
  await prepare(page,false,nova)
  await page.route('**/api/wtt/bot',r=>r.fulfill({json:{paid:true,bots:[bot,nova].map((id,i)=>({
    id,name:i?'Nova':'Atlas',avatar:i,latest:'run',status:'done',updated:stamp,unread:!!i,preview:i?'Nova preview':'Atlas preview',
  }))}}))
  let release!:()=>void
  const pending=new Promise<void>(resolve=>{release=resolve})
  let reads=0,first=0,second=0
  await page.route(recent,r=>{first++;return r.fallback()})
  await page.route('**/bot/'+nova+'/seen',r=>{reads++;return r.fulfill({json:{}})})
  await page.route('**/bot/'+nova+'?limit=8',async r=>{second++;await pending;await r.fallback()})
  await page.goto('/bot')
  const stream=page.locator('[data-bot-stream]')
  try{
    await expect(stream).toContainText('The desktop build passed')
    await expect.poll(()=>second).toBe(1)
    expect(first).toBe(1)
    expect(reads).toBe(0)
    await page.locator('nav').getByText('Nova',{exact:true}).click()
    await expect(stream).toContainText('Nova preview')
    await expect(stream).not.toContainText('The desktop build passed')
  }finally{release()}
  await expect(stream).toContainText('The desktop build passed')
  await expect.poll(()=>reads).toBe(1)
  expect(second).toBe(1)
})

test('Chinese Bot dates follow the selected language on English desktops',async({page})=>{
  await prepare(page,true)
  await page.setViewportSize({width:940,height:845})
  await page.addInitScript(()=>localStorage.setItem('wtt.bot.preferences.v1',JSON.stringify({language:'zh'})))
  await page.clock.setFixedTime(new Date('2026-12-25T12:00:00Z'))
  await page.goto('/bot')
  await expect(page.locator('nav time').first()).toHaveText('12月20日')
  await expect(page.locator('[data-bot-stream] time').first()).toHaveText('12月20日')
})

test('desktop optical weights keep the same dark Chat geometry across platforms',async({browser})=>{
  const sizes=[]
  for(const [platform,scale,weight] of [['darwin',2,425],['win32',1,385],['linux',1,405],['win32',1.5,425]] as const){
    const page=await browser.newPage({viewport:{width:940,height:845},deviceScaleFactor:scale,colorScheme:'dark'})
    try{
      await prepare(page,true)
      await page.addInitScript(platform=>Object.assign(window,{wttBotWindow:{platform}}),platform)
      await page.goto('/bot')
      const stream=page.locator('[data-bot-stream]')
      await expect(stream).toContainText('The desktop build passed.')
      await expect(stream).toHaveCSS('font-weight',String(weight))
      await expect(stream).toHaveCSS('font-size','15px')
      await page.evaluate(()=>document.fonts.ready)
      sizes.push(await page.locator('[data-bot-composer]').boundingBox())
      await page.emulateMedia({contrast:'more'})
      await expect(stream).toHaveCSS('font-weight','425')
    }finally{await page.close()}
  }
  expect(sizes[0]?.width).toBe(620)
  for(const size of sizes)expect(size).toEqual(sizes[0])
})

test('standalone window follows the Bot theme and can return to the OS theme',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    localStorage.setItem('wtt.bot.preferences.v1',JSON.stringify({theme:'dark'}))
    Object.assign(window,{wttBotWindow:{
      botPreferences:async(key:string,value:string)=>{
        if(key==='theme')document.body.dataset.windowTheme=value
        return {}
      },
    }})
  })
  await page.emulateMedia({colorScheme:'light'})
  await page.goto('/bot')
  await expect(page.locator('body')).toHaveAttribute('data-window-theme','dark')
  await expect(page.locator('[data-dark=true]').first()).toBeVisible()
  await page.evaluate(()=>{
    const key='wtt.bot.preferences.v1'
    localStorage.setItem(key,JSON.stringify({theme:'system'}))
    window.dispatchEvent(new StorageEvent('storage',{key}))
  })
  await expect(page.locator('body')).toHaveAttribute('data-window-theme','system')
  await expect(page.locator('[data-dark=false]').first()).toBeVisible()
})

test('a device claim is not a human approval when Chat is already allowed',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    Object.assign(window,{wttBotWindow:{
      botDevice:async()=>'desktop',botAdapters:async()=>[],botRemote:async()=>null,
      sendBotFull:async()=>{},localDsh:true,platform:'win32',
      onBotAccess:(cb:(data:unknown)=>void)=>{
        const receive=(event:Event)=>cb((event as CustomEvent).detail)
        window.addEventListener('test-access',receive)
        return ()=>window.removeEventListener('test-access',receive)
      },
    }})
  })
  await page.route(recent,r=>r.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},more:false,routines:[],
    runs:[{id:'run',status:'approval',created:stamp,updated:stamp,steps:[{name:'desktop_tool'}],
      prompt:'Check samples',answer:'',action:{kind:'desktop_tool',text:'Check samples'},artifact:{},tokens:0}],
  }}))
  await page.goto('/bot')
  const turn=page.locator('#bot-turn-run')
  await expect(turn.getByText('Review on desktop')).toBeVisible()
  const claim=(ask:boolean)=>page.evaluate(({bot,ask})=>window.dispatchEvent(
    new CustomEvent('test-access',{detail:{bot,ask,run:'run'}})),{bot,ask})
  await claim(false)
  await expect(turn.getByRole('button',{name:'Waiting for device'})).toBeVisible()
  await expect(turn.getByText(/Needs your OK|Review on desktop/)).toHaveCount(0)
  await expect(page.getByRole('button',{name:'View conversation details'}).getByText('Waiting for device')).toBeVisible()
  await claim(true)
  await expect(turn.getByRole('button',{name:'Needs your OK'})).toBeVisible()
})

test('a second window observes native DSH execution without requesting a second approval',async({page})=>{
  await prepare(page,false)
  await page.setViewportSize({width:1100,height:760})
  await page.route('**/api/wtt/bot',r=>r.fulfill({json:{paid:true,bots:[
    {id:bot,name:'Atlas',latest:'run',status:'approval',deviceClaim:true,avatar:0,updated:stamp},
    {id:'00000000-0000-4000-8000-000000000124',name:'Nova',latest:'two',status:'waiting',deviceClaim:true,avatar:1,updated:stamp},
  ]}}))
  await page.route(recent,r=>r.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},more:false,routines:[],
    runs:[{id:'run',status:'approval',created:stamp,updated:stamp,steps:[{name:'desktop_dsh',native:true},{name:'job_output'}],
      prompt:'Check samples',answer:'',action:{kind:'desktop_tool',text:'Check samples'},artifact:{},tokens:0}],
  }}))
  await page.goto('/bot')
  const turn=page.locator('#bot-turn-run')
  const status=turn.getByRole('button',{name:'Waiting for device'})
  await expect(status).toBeVisible()
  await expect(page.getByRole('button',{name:/Atlas.*Waiting for device/})).toHaveAttribute('data-state','live')
  await expect(page.getByRole('button',{name:/Nova.*Running on desktop/})).toBeVisible()
  await expect(turn.locator('[data-status=approval]')).toHaveCount(0)
  await status.click()
  await expect(page.getByText(/Needs your OK|Review on desktop/)).toHaveCount(0)
})

test('Tasks distinguishes device claims from human approvals for the same Bot',async({page})=>{
  await prepare(page,false)
  await page.setViewportSize({width:1100,height:760})
  const job={bot_id:bot,status:'approval',created:stamp,updated:stamp,tokens:0}
  await page.route('**/bot/tasks',r=>r.fulfill({json:[
    {...job,id:'one',deviceClaim:true,prompt:'Collect samples'},
    {...job,id:'two',deviceClaim:true,status:'waiting',prompt:'Process samples'},
    {...job,id:'three',prompt:'Review connector'},
  ]}))
  await page.goto('/bot')
  await page.getByRole('button',{name:'View conversation details'}).click()
  await page.getByRole('button',{name:'Tasks',exact:true}).click()
  await expect(page.getByRole('button',{name:/Waiting for device.*Collect samples/})).toBeVisible()
  await expect(page.getByRole('button',{name:/Running on desktop.*Process samples/})).toBeVisible()
  await expect(page.getByRole('button',{name:/Needs your OK.*Review connector/})).toBeVisible()
})

test('Chat wakes a native wait only after an accepted update; delivery is not a permission prompt',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    Object.assign(window,{wttBotWindow:{
      wakeBotJob:async(id:string)=>document.body.dataset.woken=id,
    }})
  })
  await page.route(recent,r=>r.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},more:false,routines:[],
    runs:[{id:'run',status:'waiting',created:stamp,updated:stamp,steps:[],
      prompt:'Check samples',answer:'',action:{},artifact:{},tokens:0,
      updates:[{id:'early',text:'Check total',state:'delivered'}]}],
  }}))
  let accepted=false
  await page.route('**/bot/'+bot+'/runs/run/steer',r=>r.fulfill({status:accepted?200:409,json:{}}))
  await page.goto('/bot')
  await expect(page.locator('[data-bot-update]')).toContainText('Delivered to agent')
  const input=page.getByRole('textbox',{name:'Update current task'})
  const send=page.getByRole('button',{name:'Update current task',exact:true})
  await input.fill('Include count')
  await send.click()
  await expect(page.getByText(/Task finished or cannot take an update/)).toBeVisible()
  await expect(input).toHaveValue('Include count')
  await expect(page.locator('body')).not.toHaveAttribute('data-woken','run')
  accepted=true
  await send.click()
  await expect(page.locator('body')).toHaveAttribute('data-woken','run')
  await expect(input).toHaveValue('')
})

test('silent native turns reconcile a missed completion without resubmitting',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    Object.assign(window,{wttBotWindow:{
      recoverBotTask:async()=>{document.body.dataset.recovered='yes'},
      botDevice:async()=>'desktop',botAdapters:async()=>[],botRemote:async()=>null,
      localDsh:true,platform:'darwin',
      onBotAccess:(cb:(data:unknown)=>void)=>{
        const receive=(event:Event)=>cb((event as CustomEvent).detail)
        window.addEventListener('test-access',receive)
        return ()=>window.removeEventListener('test-access',receive)
      },
    }})
  })
  const run={id:'silent',status:'thinking',prompt:'Check totals',answer:'',updated:stamp,created:stamp,
    steps:[{name:'desktop_dsh',native:true}],action:{},artifact:{},tokens:0}
  let reads=0
  await page.route(recent,r=>r.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},more:false,routines:[],runs:[run],
  }}))
  await page.route('**/bot/'+bot+'/runs/silent',r=>{
    expect(r.request().method()).toBe('GET')
    reads++
    Object.assign(run,{status:'done',answer:'Reconciled totals'})
    return r.fulfill({json:run})
  })
  await page.goto('/bot')
  await expect(page.locator('#bot-turn-silent')).toBeVisible()
  await page.evaluate(bot=>window.dispatchEvent(new CustomEvent('test-access',{detail:{bot,run:'silent'}})),bot)
  await page.waitForTimeout(1100)
  expect(reads).toBe(0)
  await expect(page.getByText('Reconciled totals')).toBeVisible({timeout:11000})
  await expect(page.locator('body')).not.toHaveAttribute('data-recovered','yes')
  expect(reads).toBe(1)
})

test('desktop errors do not change the selected tool permission',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    Object.assign(window,{wttBotWindow:{
      botDevice:async()=>'desktop',botAdapters:async()=>[],botRemote:async()=>null,
      sendBotFull:async()=>{},localDsh:true,platform:'linux',
      onBotAccess:(cb:(data:unknown)=>void)=>{
        const receive=(event:Event)=>cb((event as CustomEvent).detail)
        window.addEventListener('test-access',receive)
        return ()=>window.removeEventListener('test-access',receive)
      },
    }})
  })
  await page.goto('/bot')
  const mode=page.locator('footer label[data-access] select')
  await expect(mode).toHaveValue('allow')
  const fail=()=>page.evaluate(bot=>window.dispatchEvent(new CustomEvent('test-access',{detail:{bot,error:true}})),bot)
  await fail()
  await expect(page.getByText('This task was interrupted. Check the result.')).toBeVisible()
  await expect(mode).toHaveValue('allow')
  await mode.selectOption('ask',{force:true})
  await fail()
  await expect(mode).toHaveValue('ask')
})

test('standalone task history labels the execution computer, not its legacy role',async({page})=>{
  await prepare(page,false)
  await page.route(recent,route=>route.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},more:false,routines:[],
    runs:[{id:'legacy',status:'done',created:stamp,updated:stamp,steps:[],prompt:'Check system',answer:'Done',
      action:{kind:'delegate',topic:'t',target:{id:'agent-hidden',name:'研发',host:'Mac',adapter:'claude-code'}},
      artifact:{},tokens:10}],
  }}))
  await page.goto('/bot')
  await expect(page.getByRole('button',{name:/Mac · Claude Code · Open task/})).toBeVisible()
  await expect(page.locator('body')).not.toContainText(/研发|agent-hidden/)
})

test('native model and think level follow the selected computer and disable unavailable agents',async({page},info)=>{
  await page.setViewportSize({width:820,height:700})
  await prepare(page,true,'62180507-270e-4055-a19b-a33993d0628a')
  await page.addInitScript(()=>{
    Object.assign(window,{wttBotWindow:{
      botDevice:async()=>'desktop',botAdapters:async()=>['codex','claude','pi','dsh','opencode','agy'],
      botRemote:async()=>({id:'test-ssh',username:'dev',host:'test',port:22,adapters:['codex']}),
      botModels:async(_:string,remote:string,agents:string[],refresh:boolean)=>({
        codex:remote?{current:'remote',models:[{id:'remote',label:'Remote model',efforts:[]}]}:
          {models:[{id:'fast',label:'Fast',efforts:[]},...refresh?[]:[{id:'pro',label:'Pro',efforts:['low','high'],preferred:'low'}]]},
        claude:{reason:'login',models:[]},pi:{reason:'empty',models:[]},
      }),nativeCli:true,sendBotFull:async()=>{},localDsh:true,platform:'linux',
    }})
  })
  await page.goto('/bot')
  const open=page.getByRole('button',{name:/^Run with:/})
  const menu=page.getByRole('group',{name:/Run with:/})
  const click=(name:string)=>menu.getByRole('button',{name,exact:true}).click()
  const model=menu.getByLabel('Model',{exact:true})
  const effort=menu.getByLabel('Think level')
  const ticket=page.locator('footer select[data-local-adapter]')
  await open.click()
  await expect(menu.getByRole('button',{name:/Claude Code.*Sign in required/})).toBeDisabled()
  await expect(menu.getByRole('button',{name:/Pi.*No models/})).toBeDisabled()
  await click('Codex')
  await model.selectOption('pro')
  await expect(effort).toHaveValue('low')
  await effort.selectOption('high')
  await expect(ticket).toHaveAttribute('data-model','pro')
  await expect(ticket).toHaveAttribute('data-effort','high')
  await page.setViewportSize({width:380,height:560})
  await expect(effort).toBeInViewport()
  await page.screenshot({path:info.outputPath('model.png')})
  await page.keyboard.press('Escape')
  const inline=page.locator('[data-agent-options="composer"]')
  await expect(inline.getByLabel('Model',{exact:true})).toHaveValue('pro')
  await expect(inline.getByLabel('Think level')).toHaveValue('high')
  await inline.getByLabel('Think level').selectOption('low')
  await expect(ticket).toHaveAttribute('data-effort','low')
  await inline.getByLabel('Think level').selectOption('high')
  await page.screenshot({path:info.outputPath('inline-model.png')})
  await page.setViewportSize({width:820,height:700})
  await open.click()
  await click('Remote')
  await click('Codex')
  await expect(ticket).toHaveAttribute('data-model','remote')
  await expect(ticket).toHaveAttribute('data-effort','')
  await expect(effort).toHaveCount(0)
  await click('Cloud')
  await expect(open).toHaveAccessibleName('Run with: Cloud · WTT Bot')
  await open.click()
  await expect(model).toHaveCount(0)
  await expect(menu.getByText('Codex')).toHaveCount(0)
  await click('Local')
  await expect(effort).toHaveValue('high')
  await page.reload()
  await open.click()
  await expect(effort).toHaveValue('high')
  await click('Check again')
  await expect(model).toHaveValue('')
  await expect(ticket).toHaveAttribute('data-model','')
  await model.selectOption('fast')
  await expect(ticket).toHaveAttribute('data-effort','')
})

test('Auto shares only the selected personal roster, Local remains default', async({page})=>{
  const other='62180507-270e-4055-a19b-a33993d0628a'
  await prepare(page,false,other)
  await page.addInitScript((other)=>{
    localStorage.setItem('wtt.bot.computers.'+other,JSON.stringify({place:'cloud'}))
    Object.assign(window,{wttBotWindow:{
      botDevice:async()=>'desktop',botAdapters:async()=>[],botRemote:async()=>null,
      localDsh:true,platform:'darwin',primaryDispatch:true,
      sendBotFull:async()=>{},sendBotDispatch:async(_bot:string,_token:string,body:unknown)=>{
        document.body.dataset.dispatched=JSON.stringify(body)
        return 'task'
      }
    }})
  },other)
  await page.goto('/bot')
  const input=page.getByPlaceholder('Message Atlas')
  await input.fill('Compare these two designs')
  const routes=page.locator('[data-dispatch-kind="primary"]')
  await expect(routes).toHaveCount(0)
  await page.getByRole('button',{name:'Run with: Local · WTT Bot'}).click()
  await page.getByRole('button',{name:'Auto',exact:true}).click()
  await expect(routes).toContainText('Nova · Cloud')
  await page.getByRole('button',{name:'Send',exact:true}).click()
  await expect(page.locator('body')).toHaveAttribute('data-dispatched',/Compare these two designs/)
  const body=JSON.parse(await page.locator('body').getAttribute('data-dispatched')||'{}')
  expect(body.destinations).toEqual([{bot:other,place:'cloud',agent:'bot'}])
})

test('template import waits for the recipient to pick their own computer and model',async({page})=>{
  await prepare(page,false)
  const tid='62180507-270e-4055-a19b-a33993d0628a'
  const device='d190d908-3f08-476d-a6a1-9c5db9746c09'
  const template={name:'Reading',role:'Review a paper',skills:['Check citations'],routines:[],avatar:0,model:'flash'}
  await page.route('**/bot/templates/'+tid,r=>r.fulfill({json:template}))
  await page.route('**/bot/devices/computers',r=>r.fulfill({json:[
    {device,host:'Office',platform:'linux',online:true,receive:true,adapters:[]}
  ]}))
  const copies:unknown[]=[]
  await page.route('**/bot/copies',r=>{
    copies.push(r.request().postDataJSON())
    return r.fulfill({json:{id:bot}})
  })
  await page.goto('/bot?bot_template='+tid)
  await page.getByRole('checkbox',{name:'Check citations'}).check()
  await page.getByRole('button',{name:'Add to my Bots'}).click()
  expect(copies).toEqual([])
  await expect(page.getByRole('button',{name:'Office',exact:true})).toBeVisible()
  await page.getByRole('combobox',{name:'Model'}).selectOption('pro')
  await page.getByRole('button',{name:'Create Bot',exact:true}).click()
  await expect.poll(()=>copies.length).toBe(1)
  expect(copies[0]).toMatchObject({...template,binding:{device,adapter:'bot',model:'pro',target:'device',version:0}})
})

test('composer changes model and effort without moving the Bot or clearing its draft',async({page})=>{
  await prepare(page,false)
  await page.setViewportSize({width:1200,height:840})
  const binding={target:'device',device:'d190d908-3f08-476d-a6a1-9c5db9746c09',profile:null,
    adapter:'codex',model:'first',effort:'low',version:3}
  const saved:unknown[]=[]
  await page.route('**/api/wtt/bot',r=>r.fulfill({json:{paid:true,bots:[
    {id:bot,name:'Atlas',updated:stamp,avatar:0,binding:{...binding,host:'Mac',platform:'darwin'}}
  ]}}))
  await page.route('**/bot/devices/models',r=>r.fulfill({json:{catalog:{codex:{models:[
    {id:'first',efforts:['low']},{id:'second',efforts:['low','high'],preferred:'low'}
  ]}}}}))
  await page.route('**/bot/'+bot+'/binding',async r=>{
    saved.push(r.request().postDataJSON())
    if(saved.length===1)await new Promise(resolve=>setTimeout(resolve,300))
    return r.fulfill({json:{...r.request().postDataJSON(),version:3+saved.length,host:'Mac',platform:'darwin'}})
  })
  await page.goto('/bot')
  const input=page.getByPlaceholder('Message Atlas')
  await input.fill('Keep this draft')
  const menu=page.getByRole('button',{name:'Model and reasoning effort'})
  await menu.click()
  await page.getByRole('combobox',{name:'Model',exact:true}).selectOption('second')
  await expect(page.getByRole('button',{name:'Apply',exact:true})).toHaveCount(0)
  await page.getByRole('combobox',{name:'Think Level'}).selectOption('high')
  await expect.poll(()=>saved).toEqual([{...binding,model:'second'},{...binding,version:4,model:'second',effort:'high'}])
  await expect(menu).toContainText('second · high')
  await expect(input).toHaveValue('Keep this draft')
  await expect(page.getByTitle('Mac').first()).toBeVisible()
})

test('fixed group calls continue without waiting for a full roster poll',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>Object.assign(window,{wttDesktop:{
    isDesktop:true,platform:'linux',localDsh:true,botDevice:async()=>'receiver',
    botAdapters:async()=>[],reviewBotTool:async()=>({ok:true}),
    botReceiver:async()=>({mode:'allow',runtime:{receive:true}}),
    receiveBotTask:async(_bot:string,_token:string,run:string)=>{
      const state=document.body.dataset
      state.pickups=(state.pickups||'')+run+';'
      return run
    }
  }}))
  let first=true
  let checks=0
  await page.route('**/bot/devices/register',r=>r.fulfill({json:{ok:true}}))
  await page.route('**/bot?receiver=receiver',r=>r.fulfill({json:{paid:true,bots:[
    {id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp}
  ],offers:[]}}))
  await page.route('**/bot',r=>{
    if(r.request().resourceType()==='document')return r.fallback()
    const offers=first?[[bot,'roomrun']]:[]
    first=false
    return r.fulfill({json:{paid:true,bots:[{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp}],offers}})
  })
  await page.route('**/bot/'+bot+'/runs/roomrun/continuation?device=receiver',r=>
    r.fulfill({json:{next:['wait','pickup','stop'][checks++]}}))
  await page.goto('/bot')
  await expect(page.locator('body')).toHaveAttribute('data-pickups','roomrun;roomrun;',{timeout:6500})
  await expect.poll(()=>checks).toBe(3)
})

test('account computers skip stale tickets and show the actual executing host',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>Object.assign(window,{wttDesktop:{
    isDesktop:true,platform:'linux',localDsh:true,botDevice:async()=>'receiver',
    botAdapters:async()=>[],reviewBotTool:async()=>({ok:true}),
    botReceiver:async()=>({mode:'allow',runtime:{receive:true}}),
    receiveBotTask:async(_bot:string,_token:string,run:string)=>{
      const state=document.body.dataset
      state.pickups=(state.pickups||'')+run+';'
      if(run==='expired')throw Error('Expired')
      return run
    },
  }}))
  const profile={id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp}
  const row={...profile,status:'waiting',inbox:'receiver'}
  await page.route('**/bot/devices/register',r=>r.fulfill({json:{ok:true}}))
  await page.route('**/bot',r=>r.request().resourceType()==='document'?r.fallback():r.fulfill({json:{paid:true,bots:[
    {...row,latest:'expired'},{...row,id:'second',latest:'next'},{...row,id:'third',latest:'other',inbox:'another-device'},
  ]}}))
  await page.route(recent,r=>r.fulfill({json:{profile,more:false,routines:[],runs:[{
    id:'expired',status:'waiting',created:stamp,updated:stamp,prompt:'Read OS',answer:'',artifact:{},tokens:1,
    location:{host:'Studio PC',source:'darwin',adapter:'bot'},action:{kind:'desktop_tool',dispatch:{}},
    steps:[{name:'device_ticket'},{name:'desktop_running'}],
  }]}}))
  await page.goto('/bot')
  await expect(page.locator('body')).toHaveAttribute('data-pickups','expired;next;')
  await expect(page.getByRole('button',{name:'Studio PC · Running',exact:true})).toBeVisible()
  await expect(page.getByText('Running locally',{exact:true})).toHaveCount(0)
})

test('account computers show a pending SSH claim instead of asking the sender to approve it',async({page})=>{
  await prepare(page,false)
  await page.route(recent,r=>r.fulfill({json:{profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},
    more:false,routines:[],runs:[{
      id:'ssh',status:'approval',created:stamp,updated:stamp,prompt:'Read OS',answer:'',artifact:{},tokens:1,
      location:{host:'SSH via Mac',source:'linux',adapter:'bot'},action:{kind:'desktop_tool',tool:'remote_shell'},
      steps:[{name:'device_ticket',remote_ssh:true},{name:'remote_shell'}],
    }]}}))
  await page.goto('/bot')
  await expect(page.getByRole('button',{name:'SSH via Mac · Waiting for device',exact:true})).toBeVisible()
  await expect(page.getByText('Review on desktop',{exact:true})).toHaveCount(0)
})

test('account computers preserve the native sender and pin a remote destination',async({page})=>{
  await page.setViewportSize({width:820,height:700})
  await prepare(page,true,'62180507-270e-4055-a19b-a33993d0628a')
  await page.addInitScript(()=>Object.assign(window,{wttBotWindow:{
    botDevice:async()=>'sender',botAdapters:async()=>[],botReceiver:async()=>({mode:'off',runtime:{receive:false}}),
    reviewBotTool:async()=>({ok:true}),sendBotFull:async()=>{},localDsh:true,platform:'darwin',
  }}))
  await page.route('**/bot/devices/register',r=>r.fulfill({json:{ok:true}}))
  await page.route('**/bot/devices/computers',r=>r.fulfill({json:[
    {device:'sender',host:'Origin',online:true,receive:true},
    {device:'target',host:'Studio PC',online:true,receive:true,adapters:['codex']},
    {device:'offline',host:'Laptop',online:false},
  ]}))
  let submitted: unknown
  await page.route('**/bot/*/dispatch-computer',r=>{
    submitted=r.request().postDataJSON().computer
    return r.fulfill({json:{id:'turn'}})
  })
  await page.goto('/bot')
  const menu=page.getByRole('group',{name:/Run with:/})
  const click=(name:string)=>menu.getByRole('button',{name,exact:true}).click()
  await page.getByRole('button',{name:'Run with: Local · WTT Bot'}).click()
  await expect(menu.getByText('Origin')).toHaveCount(0)
  await expect(menu.getByRole('button',{name:/Laptop/})).toBeDisabled()
  await click('Studio PC')
  await click('Codex')
  await page.reload()
  await expect(page.getByRole('button',{name:'Run with: Studio PC · Codex'})).toBeVisible()
  const input=page.locator('[data-bot-input]:not([data-login-input])')
  await input.fill('show hostname')
  await page.getByRole('button',{name:'Send',exact:true}).click()
  await expect.poll(()=>submitted).toEqual({origin:'sender',platform:'darwin',device:'target',adapter:'codex'})
  await page.getByRole('button',{name:'Run with: Studio PC · Codex'}).click()
  await click('Local')
  await expect(page.getByRole('button',{name:'Run with: Local · WTT Bot'})).toBeVisible()
})

test('standalone composer separates destinations, agents and one-shot tools',async({page},info)=>{
  await page.setViewportSize({width:820,height:700})
  await prepare(page,true,'62180507-270e-4055-a19b-a33993d0628a')
  await page.addInitScript(()=>{
    Object.assign(window,{wttBotWindow:{
      botDevice:async()=>'desktop',botAdapters:async()=>['codex','pi'],botRemote:async()=>null,
      sendBotFull:async()=>{},localDsh:true,platform:'linux',
    }})
  })
  await page.goto('/bot')
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await button('Run with: Local · WTT Bot').click()
  const menu=page.getByRole('group',{name:/Run with:/})
  await expect(menu.getByRole('button',{name:'Pi',exact:true})).toBeVisible()
  await expect(menu).not.toContainText(/Pi Agent|OpenCode|Cloud control|Bot team|Sandbox/)
  await page.screenshot({path:info.outputPath('local.png')})
  await menu.getByRole('button',{name:'Auto',exact:true}).click()
  await page.reload()
  await button('Run with: Auto · WTT Bot').click()
  await expect(menu.getByText('Codex')).toHaveCount(0)
  await menu.getByRole('button',{name:'Local',exact:true}).click()
  await button('Codex').click()
  await expect(page.locator('footer select[data-local-adapter]')).toHaveValue('codex')
  await button('Run with: Local · Codex').click()
  await menu.getByRole('button',{name:'Cloud',exact:true}).click()
  await button('Run with: Cloud · WTT Bot').click()
  await expect(menu.getByText('DSH')).toHaveCount(0)
  await expect(menu.getByText('Codex')).toHaveCount(0)
  await menu.getByRole('button',{name:'Remote',exact:true}).click()
  await expect(button('Configure SSH')).toBeVisible()
  await menu.getByRole('button',{name:'Local',exact:true}).click()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(button('Run with: Local · Codex')).toBeVisible()
  await button('Composer actions').click()
  await button('Bot team').click()
  await page.getByTitle('Return to Local · Codex').click()
  await expect(button('Run with: Local · Codex')).toBeVisible()
  await page.setViewportSize({width:370,height:600})
  await button('Run with: Local · Codex').click()
  expect(await button('Run with: Local · Codex').locator('span').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBeTruthy()
  await expect(menu).toBeInViewport({ratio:1})
  await page.screenshot({path:info.outputPath('compact.png')})
})

test('auto team shows handoff history and the final worker',async({page})=>{
  await prepare(page,false)
  await page.route(recent,route=>route.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},more:false,routines:[],
    runs:[{id:'run',status:'done',created:stamp,updated:stamp,steps:[],prompt:'Check the numbers',
      answer:'Verified total: 42',artifact:{name:'report.md',content:'Verified total: 42'},tokens:12,action:{coordinated:true,phase:'done',
        crew:['Alpha','Beta','Gamma'].map(name=>({id:name,name})),
        tasks:[{member:2,task:'Calculate',after:[],status:'done',child:'result',
          handoffs:[{from:0,child:'one',reason:'timeout'},{from:1,child:'two',reason:'no_evidence'}]}]}}]
  }}))
  await page.goto('/bot')
  const card=page.locator('details').filter({hasText:'Auto team'})
  await expect(page.getByText('Verified total: 42',{exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'report.md'})).toBeVisible()
  await card.locator('summary').click()
  await expect(card.getByText('Alpha (Timed out) → Beta')).toBeVisible()
  await expect(card.getByText('Beta (Missing execution receipt) → Gamma')).toBeVisible()
})

test('GitHub results keep a following Chinese status outside the link',async({page})=>{
  await prepare(page,false)
  const url='https://github.com/microsoft/vscode/issues/253137'
  await page.route(recent,async route=>{
    await route.fulfill({json:{profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},more:false,routines:[],
      runs:[{id:'run',status:'done',created:stamp,updated:stamp,steps:[],prompt:'Search GitHub',
        answer:url+'（状态 open）',action:{},artifact:{},tokens:12}]}})
  })
  await page.goto('/bot')
  await expect(page.getByRole('link',{name:url,exact:true})).toHaveAttribute('href',url)
  await expect(page.getByText('（状态 open）',{exact:false}).first()).toBeVisible()
})

test('A reply plays on demand, pauses without another synthesis request, and shows its transcript',async({page})=>{
  await prepare(page,true)
  let requests=0
  const wav=Buffer.alloc(44+8000*2*5)
  wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8)
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
  wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32)
  wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40)
  await page.route('**/bot/*/speech/output',route=>{
    requests+=1
    expect(route.request().postDataJSON().text).toContain('The desktop build passed.')
    return route.fulfill({body:wav,contentType:'audio/wav',headers:{'access-control-allow-origin':'*'}})
  })
  await page.goto('/bot')
  const answer=page.getByText('The desktop build passed.',{exact:false})
  await answer.hover()
  expect(requests).toBe(0)
  await page.getByRole('button',{name:'Read aloud'}).click()
  await page.getByRole('button',{name:'Pause reading'}).click()
  await page.getByRole('button',{name:'Reading transcript'}).click()
  await page.mouse.move(0,0)
  await page.locator('[data-bot-input]').focus()
  await expect(page.getByRole('button',{name:'Reading transcript'}).locator('../..')).toHaveCSS('opacity','1')
  await expect(answer).toHaveCount(2)
  await page.getByRole('button',{name:'Read aloud'}).click()
  await expect(page.getByRole('button',{name:'Pause reading'})).toBeVisible()
  expect(requests).toBe(1)
})

test('Chat previews a private Markdown attachment and keeps download available',async({page})=>{
  await prepare(page,false)
  const markdown='# Stable release\n\nThe preview is ready.'
  await page.route(recent,route=>route.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},routines:[],more:false,
    runs:[{id:'preview',created:stamp,updated:stamp,status:'done',prompt:'Review attached notes',answer:'Done.',
      steps:[],action:{},artifact:{},attachments:[{name:'release.md',size:markdown.length,upload_id:'note'}]}]}}))
  await page.route('**/bot/'+bot+'/uploads/note',route=>route.fulfill({body:markdown,contentType:'application/octet-stream'}))
  await page.goto('/bot')
  await page.getByRole('button',{name:'release.md',exact:true}).click()
  const viewer=page.getByRole('dialog',{name:'Preview release.md'})
  await expect(viewer.getByRole('heading',{name:'Stable release'})).toBeVisible()
  await expect(viewer.getByRole('link',{name:'Download original'})).toHaveAttribute('download','release.md')
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
})

test('An incomplete connector response can be reloaded without losing Chat',async({page})=>{
  await prepare(page,false)
  await page.setViewportSize({width:1440,height:850})
  const errors:Error[]=[]
  page.on('pageerror',error=>errors.push(error))
  await page.route('**/bot/connectors',r=>r.fulfill({json:[]}),{times:1})
  await page.goto('/bot')
  await page.getByRole('button',{name:'Connect apps',exact:true}).click()
  const retry=page.getByRole('button',{name:'Reload catalog'})
  await retry.click()
  await expect(retry).toHaveCount(0)
  await expect(page.getByRole('button',{name:'GitHub, email and webhooks'})).toBeVisible()
  expect(errors).toEqual([])
})

test('App filters separate anonymous tools, sign-in and unavailable providers', async ({page})=>{
  await prepare(page,false)
  await page.setViewportSize({width:1100,height:740})
  await page.route('**/bot/apps',r=>r.fulfill({json:[{id:'github',available:true},{id:'slack',available:false}]}))
  await page.route('**/bot/connectors',r=>r.fulfill({json:{
    installed:[],oauth:['canva'],directory:{
      canva:{title:'Canva',url:'https://mcp.canva.com/mcp',category:'design'},
      learn:{title:'Microsoft Learn',url:'https://learn.microsoft.com/api/mcp',category:'dev'}
    }
  }}))
  await page.goto('/bot')
  await page.getByRole('button',{name:'Connect apps',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'Connect apps'})
  await dialog.getByRole('button',{name:'No sign-in',exact:true}).click()
  await page.keyboard.press('ArrowLeft')
  await expect(dialog.getByRole('button',{name:'Your plugins'})).toHaveAttribute('aria-pressed','true')
  await page.keyboard.press('ArrowRight')
  await expect(dialog.getByText('Microsoft Learn')).toBeVisible()
  await expect(dialog.getByText('Canva')).toHaveCount(0)
  await dialog.getByRole('button',{name:'Sign in',exact:true}).click()
  await expect(dialog.getByText('Canva')).toBeVisible()
  await expect(dialog.getByText('GitHub',{exact:true})).toBeVisible()
  await expect(dialog.getByText('Slack',{exact:true})).toHaveCount(0)
  await expect(dialog.getByText('Microsoft Learn')).toHaveCount(0)
})

test('Chat reconciles a running task after a disconnect and gateway interruption',async({page})=>{
  await prepare(page,false)
  const run={id:'run',status:'waiting',created:stamp,updated:stamp,steps:[],prompt:'Check samples',answer:'',action:{},artifact:{},tokens:0}
  let reads=0,sends=0
  await page.route(recent,r=>r.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,model:'flash',updated:stamp},more:false,routines:[],runs:[run],
  }}))
  await page.route('**/bot/'+bot+'/send',r=>{sends++;return r.abort()})
  await page.route('**/bot/'+bot+'/runs/run',r=>{
    if(++reads===1)return r.abort('connectionreset')
    if(reads===2)return r.fulfill({status:502,body:'Unavailable'})
    Object.assign(run,{status:'done',answer:'Sample check completed'})
    return r.fulfill({json:run})
  })
  await page.goto('/bot')
  await expect(page.getByText('Sample check completed')).toBeVisible()
  await expect(page.getByText(/Service temporarily unavailable/)).toHaveCount(0)
  expect(reads).toBe(3)
  expect(sends).toBe(0)
})

test('Chat tolerates two temporary gateway errors without resending or dropping a draft',async({page})=>{
  await prepare(page,false)
  let reads=0,sends=0
  await page.route(recent,r=>++reads<3?r.fulfill({status:503,body:'Unavailable'}):r.fallback())
  await page.route('**/bot/'+bot+'/send',r=>{sends++;return r.abort()})
  await page.goto('/bot')
  await page.locator('[data-bot-input]').fill('Keep me')
  await expect(page.locator('[data-bot-send]')).toBeEnabled()
  await expect(page.locator('[data-bot-input]')).toHaveValue('Keep me')
  await expect(page.getByText(/Service temporarily unavailable/)).toHaveCount(0)
  expect(reads).toBe(3)
  expect(sends).toBe(0)
})

for(const path of ['**/api/wtt/bot',recent])test('Chat recovers a stalled first read: '+path,async({page})=>{
  await prepare(page,false)
  await page.clock.install()
  let reads=0,sends=0
  await page.route('**/bot/'+bot+'/send',r=>{sends++;return r.abort()})
  await page.route(path,r=>++reads===1?new Promise<void>(()=>{}):r.fallback())
  await page.goto('/bot',{waitUntil:'domcontentloaded'})
  await expect.poll(()=>reads).toBe(1)
  const input=page.locator('[data-bot-input]')
  await input.fill('Keep this draft')
  await page.clock.fastForward(11000)
  await expect(page.locator('[data-bot-send]')).toBeEnabled({timeout:2500})
  await expect(input).toHaveValue('Keep this draft')
  expect(reads).toBe(2)
  expect(sends).toBe(0)
})

test('standalone Chat retains early typing until the timeline arrives',async({page})=>{
  await prepare(page,false)
  let release!:()=>void
  const pending=new Promise<void>(resolve=>{release=resolve})
  await page.route(recent,async route=>{await pending;await route.fallback()})
  await page.goto('/bot')
  const input=page.locator('[data-bot-input]')
  const send=page.locator('[data-bot-send]')
  const draft='首字 test 123'
  try{
    await input.fill(draft)
    await expect(send).toBeDisabled()
    await expect(input).toHaveValue(draft)
  }finally{release()}
  await expect(send).toBeEnabled()
  await expect(input).toHaveValue(draft)
})

test('a missing send receipt retries the same Chat task only once',async({page})=>{
  await prepare(page,false)
  const sent:string[]=[]
  await page.route('**/bot/'+bot+'/send',async route=>{
    sent.push(route.request().postData()!)
    if(sent.length===1)return route.fulfill({status:502,body:'bad gateway'})
    return route.fulfill({json:{id:'reply'}})
  })
  await page.goto('/bot')
  await page.locator('[data-bot-input]').fill('one task')
  await page.locator('[data-bot-send]').click()
  await expect.poll(()=>sent.length).toBe(2)
  expect(sent[0]).toBe(sent[1])
  expect(JSON.parse(sent[0]).request_id).toBeTruthy()
})

test('manual retry after two gateway failures preserves the task key until confirmed',async({page})=>{
  await prepare(page,false)
  const sent:string[]=[]
  await page.route('**/bot/'+bot+'/send',async route=>{
    sent.push(route.request().postDataJSON().request_id)
    if(sent.length<=2)return route.fulfill({status:504,body:'timeout'})
    return route.fulfill({json:{id:'reply'}})
  })
  await page.goto('/bot')
  const input=page.locator('[data-bot-input]')
  const send=page.locator('[data-bot-send]')
  await input.fill('one task')
  await send.click()
  await expect.poll(()=>sent.length).toBe(2)
  await expect(input).toHaveValue('one task')
  await send.click()
  await expect.poll(()=>sent.length).toBe(3)
  expect(new Set(sent).size).toBe(1)
  await expect(input).toBeEnabled()
  await input.fill('one task')
  await send.click()
  await expect.poll(()=>sent.length).toBe(4)
  expect(sent[3]).not.toBe(sent[0])
})

test('native receipt unlocks typing before history and avoids duplicate launch reads',async({page})=>{
  await prepare(page,false)
  let release!:()=>void
  const pending=new Promise<void>(done=>{release=done})
  let reads=0
  await page.addInitScript(()=>{
    const listeners=new Set<(state:unknown)=>void>()
    Object.assign(window,{wttBotWindow:{
      botDevice:async()=>'desktop',botAdapters:async()=>[],platform:'win32',localDsh:true,
      onBotAccess:(cb:(state:unknown)=>void)=>{listeners.add(cb);return ()=>listeners.delete(cb)},
      sendBotFull:async(bot:string)=>{
        listeners.forEach(cb=>cb({bot,run:'received',allowed:true}))
        return 'received'
      },
    }})
  })
  await page.route(recent,async route=>{
    if(!reads++)return route.fallback()
    await pending
    return route.fulfill({json:{profile:{id:bot,name:'Atlas',avatar:0,updated:stamp},more:false,routines:[],
      runs:[{id:'received',status:'done',created:stamp,updated:stamp,prompt:'Check receipt',answer:'Complete',
        steps:[],action:{},artifact:{},tokens:0}]}})
  })
  await page.goto('/bot')
  const input=page.locator('[data-bot-input]')
  await input.fill('Check receipt')
  const start=Date.now()
  await page.locator('[data-bot-send]').click()
  try{
    await expect(page.locator('article[data-state=accepted]')).toBeVisible({timeout:1500})
    await expect(input).toBeEnabled()
    console.log('IPC receipt to editable (including click and Playwright):',Date.now()-start,'ms')
    await input.fill('Next question')
    await expect(page.locator('[data-bot-send]')).toBeDisabled()
    await expect.poll(()=>reads).toBe(2)
  }finally{release()}
  await expect(page.getByText('Complete',{exact:true})).toBeVisible()
  await expect(page.locator('article[data-state=accepted]')).toHaveCount(0)
  await expect(input).toHaveValue('Next question')
  await expect(page.locator('[data-bot-send]')).toBeEnabled()
  expect(reads).toBe(2)
})

test('outgoing message appears before the response and failed send restores the draft',async({page})=>{
  await prepare(page,false)
  let release!:()=>void
  const pending=new Promise<void>(done=>{release=done})
  await page.route('**/bot/'+bot+'/send',async route=>{
    await pending
    await route.fulfill({status:409,json:{detail:'Please retry'}})
  })
  await page.goto('/bot')
  const draft='Just echo this text'
  const input=page.locator('[data-bot-input]')
  await input.fill(draft)
  await page.locator('[data-bot-send]').click()
  const bubble=page.locator('article[data-state=sending]')
  try{
    await expect(bubble).toContainText(draft)
    await expect(input).toHaveValue('')
  }finally{release()}
  await expect(input).toHaveValue(draft)
  await expect(bubble).toHaveCount(0)
})

test('Retry preserves an unstarted prompt but does not replay tool calls',async({page})=>{
  await prepare(page,false)
  await page.route(recent,r=>r.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,updated:stamp},more:false,routines:[],
    runs:['original','uncertain'].map(id=>({
      id,prompt:id,answer:'interrupted',status:'failed',created:stamp,updated:stamp,
      steps:[{name:'direct'},{name:'desktop'},{name:'desktop_dsh'},{name:'recall'},
        ...id==='original'?[]:[{name:'shell'}],
        {name:'dsh_checkpoint',origin:id,unknown:false},{name:'failed'}],
      action:{},artifact:{},tokens:0,
    }))
  }}))
  await page.goto('/bot')
  const retry=page.getByRole('button',{name:'Retry',exact:true})
  await retry.first().click()
  const input=page.locator('[data-bot-input]')
  await expect(input).toHaveValue('original')
  await input.clear()
  await retry.last().click()
  await expect(input).toHaveValue('resume last task')
})

test('Chat opens the OAuth provider selected by the model',async({page})=>{
  await prepare(page,false)
  await page.route('**/bot/connectors',r=>r.fulfill({json:{installed:[],oauth:['canva'],
    directory:{canva:{title:'Canva',category:'design'}}}}))
  await page.route(recent,r=>r.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,updated:stamp},more:false,routines:[],
    runs:[{id:'a',prompt:'Set it up',answer:'Choose an account',status:'done',
      steps:[{name:'app_option',provider:'canva',title:'Canva'}],created:stamp,updated:stamp,
      action:{},artifact:{},tokens:0}]
  }}))
  await page.goto('/bot')
  const card=page.getByRole('group',{name:'App connection'})
  await expect(card.getByText('Canva')).toBeVisible()
  await card.getByRole('button',{name:'Connect',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'Connect apps'}).getByText('Canva').first()).toBeVisible()
})

test('cloud settings are passive until the first cloud task',async({page})=>{
  await prepare(page,false)
  await page.setViewportSize({width:1100,height:740})
  let pending=false
  await page.route('**/bot/*/cloud-computer',route=>{
    expect(route.request().method()).toBe('GET')
    return route.fulfill({json:{host:null,status:pending?'starting':'on_demand',workspace:{}}})
  })
  await page.goto('/bot')
  await page.getByRole('button',{name:'Settings',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'WTT Bot settings'})
  await dialog.getByRole('button',{name:'Computer',exact:true}).click()
  await expect(dialog.getByText('Created on first cloud task')).toBeVisible()
  pending=true
  await dialog.getByText('Host status').click()
  await expect(dialog.getByText('Creating',{exact:true})).toBeVisible()
})

test('Chat preserves free text and explicit sandbox without client app routing',async({page})=>{
  await prepare(page,false)
  await page.setViewportSize({width:1100,height:740})
  await page.route('**/bot/apps',r=>r.fulfill({json:[{id:'github',available:true,connected:true}]}))
  await page.route('**/bot/*/send',r=>r.fulfill({json:{}}))
  await page.goto('/bot')
  const input=page.locator('[data-bot-input]')
  for(const prefix of ['','/sandbox ']){
    const q=prefix+'用 GitHub 搜索 repo:facebook/react is:issue is:open'
    await input.fill(q)
    const sent=page.waitForRequest(r=>r.url().endsWith('/send'))
    await page.locator('[data-bot-send]').click()
    const body=(await sent).postDataJSON()
    if(prefix)expect(body.mode).toBe('sandbox')
    expect(body.prompt).toBe(q)
    await expect(input).toHaveValue('')
  }
})

test('app failure offers reconnect without rewriting the next message',async({page})=>{
  await prepare(page,false)
  const app='mcp-588888888888888888'
  await page.route('**/bot/connectors',r=>r.fulfill({json:{
    installed:[{id:app,title:'Cloudflare',connected:true}],directory:{},oauth:[]
  }}))
  await page.route(recent,r=>r.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,updated:stamp},more:false,routines:[],
    runs:[{id:'a',prompt:'@'+app+' billing',answer:'connector_billing',status:'failed',
      steps:[{name:'connected_app'},{name:'connector_read'}],created:stamp,updated:stamp,
      action:{kind:'connector',app,text:'raw code'},artifact:{},tokens:0}]
  }}))
  await page.route('**/bot/*/send',r=>r.fulfill({json:{}}))
  await page.goto('/bot')
  await expect(page.locator('article').getByText('Reconnect',{exact:true})).toBeVisible()
  await expect(page.locator('article')).not.toContainText('raw code')
  const input=page.locator('[data-bot-input]')
  const chip=page.getByRole('button',{name:'Remove Cloudflare'})
  await input.fill('继续')
  await expect(chip).toHaveCount(0)
  const sent=page.waitForRequest(r=>r.url().endsWith('/send'))
  await page.locator('[data-bot-send]').click()
  expect((await sent).postDataJSON().prompt).toBe('继续')
})

test('Chat does not guess Microsoft Learn or enterprise access',async({page})=>{
  await prepare(page,false)
  await page.route('**/bot/*/send',r=>r.fulfill({json:{}}))
  await page.goto('/bot')
  const q='Search Microsoft Learn for Azure Functions'
  await page.locator('[data-bot-input]').fill(q)
  const sent=page.waitForRequest(r=>r.url().endsWith('/send'))
  await page.locator('[data-bot-send]').click()
  expect((await sent).postDataJSON().prompt).toBe(q)
})

test('Chat shows availability for model-suggested native connections',async({page})=>{
  await prepare(page,false)
  const apps=[{id:'gmail',available:false,blocked:'restricted'},{id:'slack',available:false,blocked:'configuration'},
    {id:'linear',available:true,connected:false}]
  await page.route('**/bot/apps',r=>r.fulfill({json:apps}))
  await page.route(recent,r=>r.fulfill({json:{
    profile:{id:bot,name:'Atlas',avatar:0,updated:stamp},more:false,routines:[],
    runs:apps.map(({id})=>({id,prompt:id,answer:'Select account',status:'done',created:stamp,updated:stamp,
      steps:[{name:'app_option',provider:id,title:id,native:true}],action:{},artifact:{},tokens:0}))
  }}))
  await page.goto('/bot')
  const cards=page.getByRole('group',{name:'App connection'})
  for(const expected of ['Google access','Platform OAuth','Issue search']){
    const card=cards.filter({hasText:expected})
    await expect(card).toBeVisible()
    await expect(card.getByRole('button',{name:'Connect',exact:true})).toHaveCount(expected==='Issue search'?1:0)
  }
})
test('Shared Bot directory, pinned private thread, and revoked link', async ({page}, info) => {
  await prepare(page, false)
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('No audio input','NotFoundError')}
  })
  await page.setViewportSize({width:1100,height:740})
  const id='8ae52438-8924-4ca8-8862-ffb66cc14414'
  const share={id,name:'Launch',avatar:47,team:'Design',mine:true,topic:'design',instructions:'Check release plans and prepare the launch notes.'}
  let allowed=true,pinned=false
  const prompts:string[]=[]
  await page.route('**/bot/shared**', route=>{
    const request=route.request(),path=new URL(request.url()).pathname
    if(path.endsWith('/shared'))return route.fulfill({json:allowed?[{...share,pinned}]:[]})
    if(path.endsWith('/options')){
      pinned=request.postDataJSON().action==='add'
      return route.fulfill({json:{pinned}})
    }
    if(!allowed||!path.includes(id))return route.fulfill({status:404,json:{}})
    if(path.endsWith('/manage'))return route.fulfill({json:{
      role:'owner',instructions:share.instructions,members:[],entries:[],linked:['github'],grants:[]}})
    if(request.method()==='POST')prompts.push(request.postDataJSON().prompt)
    return route.fulfill({json:{messages:prompts.map((prompt,i)=>({id:String(i),prompt,status:'done',answer:'Ready to review.'}))}})
  })
  await page.goto('/bot')
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click()
  await click('Create and browse')
  await page.getByRole('group',{name:'Create and browse'}).getByText('Browse Shared Bots').click()
  await page.getByRole('searchbox').fill('design')
  await click('Add')
  await page.screenshot({path:info.outputPath('directory.png')})
  await page.getByRole('navigation').getByText('Launch').click()
  await expect(page).toHaveURL(/team_bot=/)
  await page.emulateMedia({reducedMotion:'no-preference'})
  const avatar=page.locator('header [data-index="47"][data-ambient="true"]')
  await expect.poll(()=>avatar.evaluate(el=>el.getAnimations().some(a=>a.playState==='running'))).toBe(true)
  await page.emulateMedia({reducedMotion:'reduce'})
  await expect.poll(()=>avatar.evaluate(el=>el.getAnimations().length)).toBe(0)
  await click('Start voice input')
  await expect(page.getByRole('alert').filter({hasText:'No microphone found'})).toBeVisible()
  await expect(page.getByRole('button',{name:'Start voice input'})).toBeEnabled()
  await page.getByPlaceholder('Message Launch').fill('Is the release ready?')
  await click('Send')
  await expect(page.getByText('Ready to review.')).toBeVisible()
  expect(prompts).toEqual(['Is the release ready?'])
  await page.reload()
  await expect(page.getByRole('navigation').getByText('Launch')).toBeVisible()
  await click('Share')
  await expect(page.getByText('Copy link')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:360,height:740})
  await expect(page.getByText('Ready to review.')).toBeVisible()
  await page.screenshot({path:info.outputPath('private-mobile.png')})
  await page.getByLabel('More',{exact:true}).selectOption('tasks')
  await expect(page.getByPlaceholder('Task description')).toBeVisible()
  await click('Chat')
  await click('Remove from sidebar')
  await expect(page.getByText('Ready to review.')).toBeVisible()
  allowed=false
  await page.reload()
  await expect(page.getByText(/No access or no longer shared/)).toBeVisible()
  await expect(page.getByText('Ready to review.')).toHaveCount(0)
})

for (const { width, height, dark } of [
  { width: 1440, height: 900, dark: true },
  { width: 1024, height: 768, dark: false },
  { width: 360, height: 780, dark: false },
]) {
  test(`Bot chat and routines at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: width === 360 ? 'reduce' : 'no-preference' })
    await prepare(page, dark)
    await page.goto(width === 360 ? '/mobile/feed?bot=1' : '/desktop?bot=1')
    await expect(page.getByText('The desktop build passed. The mobile review is still open.')).toBeVisible()
    await expect(page.locator('[data-bot-input]')).toBeVisible()
    expect(await page.evaluate(async () => {
      const faces = await document.fonts.load('425 15px "Inter Variable"', 'Atlas')
      const chinese = await document.fonts.load('425 15px "Noto Sans SC Variable"', '本机语音设置')
      const input = document.querySelector('[data-bot-input]')!
      const family = getComputedStyle(input).fontFamily
      return faces.some(face => face.status === 'loaded') && chinese.some(face => face.status === 'loaded')
        && /Inter Variable.*Noto Sans SC Variable/.test(family)
    })).toBe(true)
    await expect(page.locator('html')).toHaveClass(dark ? /\bdark\b/ : /\blight\b/)
    const composer = page.locator('[data-bot-input]')
    const shell = page.locator('[data-bot-composer]')
    await expect(shell).toBeVisible()
    const initialComposer = await shell.boundingBox()
    await composer.focus()
    expect(await shell.boundingBox()).toEqual(initialComposer)
    if (width === 1440) await expect(page.locator('aside[data-open]')).toHaveCSS('width', '280px')
    if (width !== 360) await expect(page.locator('[data-bot-input]').locator('xpath=ancestor::section[1]').locator('header')).toHaveCSS('height','44px')
    await page.getByRole('button', { name: 'Composer actions' }).click()
    const file = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Attach file' }).click()
    expect(await file).toBeTruthy()
    await composer.focus()
    await expect(page.getByLabel('Run with')).toBeVisible()
    await composer.fill('Check the build')
    await expect(page.locator('[data-bot-send]')).toBeEnabled()
    await composer.clear()
    if (width === 360) await page.getByRole('button', { name: 'Bots', exact: true }).click()
    await page.getByRole('button',{name:'Search',exact:true}).click()
    const search = page.getByRole('searchbox')
    await expect(search).toBeVisible()
    await search.fill('no match')
    await expect(page.getByRole('option',{name:/Atlas/})).toHaveCount(0)
    await search.fill('')
    await expect(page.getByRole('option',{name:/Atlas/})).toBeVisible()
    await search.press('ArrowDown')
    await expect(search).toHaveAttribute('aria-activedescendant','bot-option-1')
    await search.press('Escape')
    await expect(page.getByRole('navigation').getByText('Atlas', { exact: true })).toBeVisible()
    await page.getByRole('button',{name:'More options Atlas'}).click()
    await expect(page.getByRole('dialog').getByText('Move to new group')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('button',{name:'Create and browse',exact:true}).click()
    await page.getByRole('button',{name:'New Bot',exact:true}).click()
    const dialog=page.getByRole('dialog',{name:'Create new Bot'})
    await expect(dialog.getByRole('group',{name:'Shape'}).getByRole('button')).toHaveCount(13)
    await expect(dialog.getByRole('group',{name:'Color'}).getByRole('button')).toHaveCount(12)
    await dialog.getByRole('button',{name:'Hexagon'}).click()
    await dialog.getByRole('button',{name:'Gray'}).click()
    await expect(dialog.locator('[data-index="163"]').first()).toBeVisible()
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath('avatars.png'), animations: 'disabled' })
    await dialog.getByRole('button',{name:'Cancel'}).click()
    if(width===360)await page.getByRole('button',{name:'Bots',exact:true}).click()
    if (width === 360) {
      await expect(page.locator('aside[data-open]')).toHaveCSS('width', '360px')
      await page.getByRole('button', { name: 'Back to chat' }).click()
    }
    await page.screenshot({ path: info.outputPath('chat.png'), animations: 'disabled' })
    await page.getByRole('button',{name:'Message actions'}).click()
    await page.getByRole('dialog').getByText('Reply',{exact:true}).click()
    await expect(page.getByRole('button',{name:'Remove quote'})).toBeVisible()
    await page.getByRole('button',{name:'Remove quote'}).click()
    await page.getByTitle('Reply to my message').click()
    await expect(page.locator('footer').getByText('You',{exact:true})).toBeVisible()
    await page.getByRole('button',{name:'Remove quote'}).click()
    await page.getByRole('button', { name: 'View conversation details' }).click()
    const activity = page.getByRole('complementary', { name: 'Conversation details' })
    await expect(activity.getByRole('button', { name: 'Bot computer' })).toBeVisible()
    await expect(activity.getByRole('button', { name: 'Tasks', exact: true })).toBeVisible()
    await activity.getByRole('button', { name: 'Routines', exact: false }).first().click()
    const panel = page.getByRole('complementary', { name: 'Routines' })
    await expect(panel).toHaveCSS('width', width === 360 ? '360px' : '320px')
    await expect(panel.getByRole('navigation', { name: 'Bot panels' }).getByRole('button', { name: 'Activity' })).toHaveAttribute('aria-current', 'true')
    await expect(page.getByText('Summarize release issues')).toBeVisible()
    await page.locator('summary').getByText('GitHub', { exact: true }).click()
    await expect(page.getByRole('link', { name: 'Add webhook on GitHub' })).toBeVisible()
    await page.screenshot({ path: info.outputPath('routines.png'), animations: 'disabled' })
    await panel.getByRole('button',{name:'New routine'}).click()
    const schedule=page.getByRole('complementary',{name:'New routine'})
    await schedule.getByLabel('Hour',{exact:true}).selectOption('22')
    await schedule.getByLabel('Minute',{exact:true}).selectOption('09')
    await expect(schedule.getByLabel('Minute',{exact:true})).toHaveValue('09')
    await schedule.getByRole('button',{name:'Back',exact:true}).click()
    await panel.getByRole('button', { name: 'Library', exact: true }).click()
    const workspace=page.getByRole('complementary', {name:'Workspace'})
    await expect(workspace.getByRole('button', { name: 'Skills', exact: true })).toBeVisible()
    await workspace.getByRole('button',{ name:'Close', exact:true }).click()
    await page.getByRole('button', { name: 'Share', exact:true }).click()
    await expect(page.getByRole('button', { name: 'Copy private link' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Create a copy' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Copy private link' })).toHaveCount(0)
    if(width === 360) await page.getByRole('button', {name:'Bots',exact:true}).click()
    await page.getByRole('button',{name:'Account menu'}).click()
    await expect(page.getByRole('button',{name:'Sign out'})).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button',{name:'Settings',exact:true})).toBeVisible()
    if(width === 1440) {
      const rail=page.getByRole('separator',{name:'Resize sidebar'})
      await rail.focus()
      await page.keyboard.press('ArrowRight')
      await expect(page.locator('aside[data-open]')).toHaveCSS('width','296px')
    }
    await page.getByRole('button', { name: 'Connect apps', exact:true }).click()
    const apps = page.getByRole('complementary', { name: 'Connect apps' })
    await expect(apps.getByRole('button', { name: 'GitHub, email and webhooks' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  })
}

test('voice controls stay under the pointer when the composer acquires focus',async({page})=>{
  await page.setViewportSize({width:1024,height:768})
  await prepare(page,false)
  await page.goto('/desktop?bot=1')
  const input=page.locator('[data-bot-input]')
  const send=page.getByRole('button',{name:'Send',exact:true})
  await expect(send).toBeDisabled()
  for(const name of ['Start voice input','Start voice chat']){
    const button=page.getByRole('button',{name,exact:true})
    await expect(button).toBeVisible()
    const box=await button.boundingBox()
    await page.mouse.move(box!.x+10,box!.y+10)
    await page.mouse.down()
    expect(await button.boundingBox()).toEqual(box)
    await page.mouse.move(5,5)
    await page.mouse.up()
  }
  const mic=page.getByRole('button',{name:'Start voice input',exact:true})
  const call=page.getByRole('button',{name:'Start voice chat',exact:true})
  const original=[await mic.boundingBox(),await call.boundingBox(),await send.boundingBox()]
  await input.fill('Keep the controls in place')
  await expect(send).toBeEnabled()
  await expect(call).toBeDisabled()
  expect([await mic.boundingBox(),await call.boundingBox(),await send.boundingBox()]).toEqual(original)
})

test('A missing speech playback API does not remove or shift the composer buttons',async({page})=>{
  await page.setViewportSize({width:940,height:720})
  await prepare(page,false)
  await page.addInitScript(()=>{
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:undefined})
    navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream
  })
  await page.route('**/bot/*/speech/session',r=>r.fulfill({json:{ticket:'live',rate:24000,duplex:true}}))
  await page.routeWebSocket('**/bot/*/speech/stream',ws=>ws.onMessage(data=>{
    if(data==='live'){
      ws.send(JSON.stringify({type:'ready'}))
      ws.send(Buffer.alloc(48000,11))
    }
  }))
  await page.goto('/desktop?bot=1')
  await expect(page.getByRole('button',{name:'Start voice input',exact:true})).toBeVisible()
  const call=page.getByRole('button',{name:'Start voice chat',exact:true})
  await expect(call).toBeVisible()
  await expect(page.getByRole('button',{name:'Send',exact:true})).toBeDisabled()
  await call.click()
  await expect(page.locator('[data-phase=speaking]')).toBeVisible()
  await page.getByRole('button',{name:'Hang up'}).click()
  await expect(call).toBeEnabled()
})

for(const scale of [1,1.5,2]){
  test('Composer fits resized windows at device scale '+scale,async({browser})=>{
    const context=await browser.newContext({deviceScaleFactor:scale})
    try{
      const page=await context.newPage()
      await prepare(page,false)
      await page.goto('/bot')
      const shell=page.locator('[data-bot-composer]')
      const input=page.locator('[data-bot-input]')
      const controls=shell.locator('[data-composer-control], [data-bot-send]')
      await expect(controls).toHaveCount(3)
      for(const width of [370,520,760,761,940,1280,1600,1920]){
        await page.setViewportSize({width,height:720})
        const bounds=await shell.boundingBox()
        expect(bounds, 'visible at '+width).toBeTruthy()
        const actual=await controls.evaluateAll(elements=>elements.map(e=>{
          const {left,right,top,bottom}=e.getBoundingClientRect();return {left,right,top,bottom}
        }))
        for(const [i,b] of Array.from(actual.entries())){
          expect(b.left).toBeGreaterThanOrEqual(bounds!.x)
          expect(b.right).toBeLessThanOrEqual(bounds!.x+bounds!.width)
          expect(b.bottom).toBeLessThanOrEqual(bounds!.y+bounds!.height)
          if(i)expect(b.left).toBeGreaterThanOrEqual(actual[i-1].right)
        }
        const before=await controls.last().boundingBox()
        await input.focus()
        expect(await controls.last().boundingBox()).toEqual(before)
        await input.blur()
      }
    }finally{await context.close()}
  })
}

test('microphone settings distinguish no input, hot plug and denied permission without recording',async({page})=>{
  await page.setViewportSize({width:1100,height:740})
  await prepare(page,false)
  await page.addInitScript(()=>{
    const permission=Object.assign(new EventTarget(),{state:'granted'})
    const query=navigator.permissions.query.bind(navigator.permissions)
    navigator.permissions.query=p=>p.name===('microphone' as PermissionName)?
      Promise.resolve(permission as unknown as PermissionStatus):query(p)
    navigator.mediaDevices.getUserMedia=async()=>{document.body.dataset.recorded='yes';throw Error('unexpected capture')}
    navigator.mediaDevices.enumerateDevices=async()=>document.body.dataset.plugged?
      [{kind:'audioinput',deviceId:'test',label:'Test USB'} as MediaDeviceInfo]:[]
    window.addEventListener('test-revoke',()=>{
      permission.state='denied'
      permission.dispatchEvent(new Event('change'))
    })
  })
  await page.goto('/bot')
  await page.getByRole('button',{name:'Settings',exact:true}).click()
  const mic=page.getByRole('combobox',{name:'Microphone'})
  await expect(mic).toContainText('No input detected')
  await expect(mic).toBeDisabled()
  await page.evaluate(()=>{
    document.body.dataset.plugged='yes'
    navigator.mediaDevices.dispatchEvent(new Event('devicechange'))
  })
  await expect(mic).toBeEnabled()
  await expect(mic).toContainText('Test USB')
  await page.evaluate(()=>window.dispatchEvent(new Event('test-revoke')))
  await expect(mic).toContainText('Microphone access blocked')
  await expect(page.locator('body')).not.toHaveAttribute('data-recorded','yes')
})

test('voice reports a missing microphone and can be retried', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await prepare(page, false)
  await page.addInitScript(() => {
    let calls=0
    navigator.mediaDevices.getUserMedia = async () => {
      if(!calls++)throw new DOMException('Requested device not found', 'NotFoundError')
      const ctx=new AudioContext()
      await ctx.resume()
      const stream=ctx.createMediaStreamDestination().stream
      const track=stream.getAudioTracks()[0],stop=track.stop.bind(track)
      track.stop=()=>{stop();void ctx.close()}
      return stream
    }
  })
  await page.goto('/desktop?bot=1')
  const voice = page.getByRole('button', { name: 'Start voice chat', exact: true })
  await voice.click()
  await expect(page.getByText('No microphone found.', { exact: false })).toContainText('enable microphone sharing')
  await expect(voice).toBeEnabled()
  await voice.click()
  await expect(page.getByRole('status').filter({hasText:'Listening'})).toBeVisible()
  await expect(page.getByText('No microphone found.',{exact:false})).toHaveCount(0)
  await page.getByRole('button',{name:'Voice settings',exact:true}).click()
  const slider=page.locator('[data-voice-settings]').getByRole('slider')
  await expect(slider).toBeVisible()
  await expect(slider).toHaveCSS('appearance','none')
  await page.getByRole('button',{name:'Show transcript'}).click()
  await expect(slider).toHaveCount(0)
  await expect(page.getByRole('log',{name:'Show transcript'})).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('log',{name:'Show transcript'})).toHaveCount(0)
  await page.getByRole('button',{name:'Hang up',exact:true}).click()
})

test('voice falls back only before audio starts and releases the original mic',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{
      const stream=new AudioContext().createMediaStreamDestination().stream
      const track=stream.getAudioTracks()[0],stop=track.stop.bind(track)
      document.body.dataset.mics=String(1+Number(document.body.dataset.mics||0))
      track.stop=()=>{stop();document.body.dataset.micStopped='yes'}
      return stream
    }
  })
  const tickets:string[]=[],commands:string[]=[]
  await page.route('**/bot/*/speech/session',r=>{
    tickets.push('voice-'+tickets.length)
    return r.fulfill({json:{ticket:tickets.at(-1),rate:24000,duplex:true,webrtc:true}})
  })
  await page.routeWebSocket('**/bot/*/speech/stream?transport=webrtc',ws=>ws.onMessage(data=>{
    if(typeof data!=='string')throw Error('RTC control must not contain microphone samples')
    if(data==='voice-0')commands.push(data)
    else if(JSON.parse(data).sdp){commands.push('offer');ws.close({code:1011})}
  }))
  await page.routeWebSocket('**/bot/*/speech/stream',ws=>ws.onMessage(data=>{
    if(data==='voice-1'){commands.push(data);ws.send(JSON.stringify({type:'ready'}))}
    if(typeof data!=='string'&&commands.at(-1)!=='pcm')commands.push('pcm')
  }))
  await page.goto('/desktop?bot=1')
  await page.getByRole('button',{name:'Start voice chat',exact:true}).click()
  await expect.poll(()=>commands).toEqual(['voice-0','offer','voice-1','pcm'])
  await page.getByRole('button',{name:'Hang up'}).click()
  await expect(page.locator('body')).toHaveAttribute('data-mics','1')
  await expect(page.locator('body')).toHaveAttribute('data-mic-stopped','yes')
})

test('duplex voice keeps listening during playback and records casual turns without dispatch',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream
  })
  let frames=0,dispatches=0
  page.on('request',r=>{if(/\/(send|dispatch-computer)$/.test(r.url()))dispatches++})
  await page.route('**/bot/*/speech/session',r=>r.fulfill({json:{ticket:'live-test',rate:24000,duplex:true}}))
  await page.routeWebSocket('**/bot/*/speech/stream',ws=>ws.onMessage(data=>{
    if(data==='live-test')ws.send(JSON.stringify({type:'ready'}))
    if(typeof data==='string')return
    frames++
    if(frames===1)ws.send(JSON.stringify({type:'partial',text:'Hello',turn:1}))
    if(frames===4){
      ws.send(JSON.stringify({type:'spoken',text:'Hi there',new:true}))
      ws.send(Buffer.alloc(24000,12))
    }
    if(frames>4)ws.send(Buffer.alloc(4800))
  }))
  await page.goto('/desktop?bot=1')
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await button('Start voice chat').click()
  await expect(page.locator('[data-interim=false]')).toHaveText('Hi there')
  const field=page.locator('[data-bot-input]')
  await expect(field).toBeEditable()
  await field.fill('Typed during the call')
  await expect(page.getByRole('button',{name:'Send',exact:true})).toBeEnabled()
  await expect(button('Voice settings')).toHaveCount(0)
  await expect.poll(()=>frames).toBeGreaterThan(10)
  await expect(page.locator('[data-phase=listening]')).toBeVisible()
  await button('Show transcript').click()
  await expect(page.getByText('Hello',{exact:true})).toBeVisible()
  await button('Mute').click()
  const before=frames
  await expect.poll(()=>frames).toBeGreaterThan(before+2)
  await button('Hang up').click()
  await expect(field).toHaveValue('Typed during the call')
  expect(dispatches).toBe(0)
})

test('voice delivers a long agent report through the last character with one spoken completion',async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream
  })
  const answer='阶段完成。'.repeat(1600)+'Last marker 8364'
  const results:{text:string;done:boolean}[]=[]
  await page.route('**/bot/*/speech/session',r=>r.fulfill({json:{ticket:'live',rate:24000,duplex:true}}))
  await page.routeWebSocket('**/bot/*/speech/stream',ws=>ws.onMessage(data=>{
    if(data==='live'){
      ws.send(JSON.stringify({type:'ready'}))
      ws.send(JSON.stringify({type:'final',delegation:'report',text:'Summarize the report'}))
    }else if(typeof data==='string'&&JSON.parse(data).type==='result')results.push(JSON.parse(data))
  }))
  await page.route('**/bot/*/send',r=>r.fulfill({json:{id:'large'}}))
  await page.route('**/bot/*/runs/large',r=>r.fulfill({json:{id:'large',status:'done',answer,steps:[],action:{}}}))
  await page.goto('/desktop?bot=1')
  await page.getByRole('button',{name:'Start voice chat'}).click()
  await expect.poll(()=>results.at(-1)?.done).toBeTruthy()
  expect(results.filter(r=>r.done)).toHaveLength(1)
  expect(results.map(r=>r.text).join('')).toEqual(answer)
  await page.getByRole('button',{name:'Hang up'}).click()
})

for(const outcome of ['finished','unconfirmed'] as const)
test('voice follow-up while a task finishes: '+outcome,async({page})=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream
  })
  const sent:{prompt:string;voice_call:string;request_id:string}[]=[]
  const results:{delegation:string;text:string}[]=[]
  let updateId='',finished=false
  await page.route('**/bot/*/speech/session',r=>r.fulfill({json:{ticket:'live',rate:24000,duplex:true}}))
  let follow=()=>{}
  await page.routeWebSocket('**/bot/*/speech/stream',ws=>{
    follow=()=>ws.send(JSON.stringify({type:'final',delegation:'second',text:'And the total?'}))
    ws.onMessage(data=>{
      if(data==='live'){
        ws.send(JSON.stringify({type:'ready'}))
        ws.send(JSON.stringify({type:'final',delegation:'first',text:'Count these'}))
      }else if(typeof data==='string')results.push(JSON.parse(data))
    })
  })
  await page.route('**/bot/*/send',r=>{
    sent.push(r.request().postDataJSON())
    return r.fulfill({json:{id:'run-'+sent.length}})
  })
  await page.route('**/bot/*/runs/run-1/steer',r=>{
    updateId=r.request().postDataJSON().request_id
    finished=true
    return r.fulfill(outcome==='finished'?{status:409,json:{detail:'Turn no longer accepts updates'}}:{status:504,json:{}})
  })
  let checked=false
  await page.route('**/bot/*/runs/run-*',r=>{
    const id=r.request().url().split('/').pop()
    checked=true
    return r.fulfill({json:{id,status:finished?'done':'thinking',answer:id==='run-2'?'Total is 5':'Five',steps:[],action:{}}})
  })
  await page.goto('/desktop?bot=1')
  await page.getByRole('button',{name:'Start voice chat',exact:true}).click()
  await expect.poll(()=>checked).toBeTruthy()
  follow()
  await expect.poll(()=>updateId).not.toBe('')
  if(outcome==='finished'){
    await expect.poll(()=>sent.length).toBe(2)
    expect(sent[1]).toMatchObject({voice_call:sent[0].voice_call,request_id:updateId,prompt:'And the total?'})
    await expect.poll(()=>results.some(r=>r.delegation==='second'&&r.text==='Total is 5')).toBeTruthy()
    await page.getByRole('button',{name:'Hang up'}).click()
  }else{
    await expect(page.locator('[data-bot-input]')).toHaveValue('And the total?')
    expect(sent).toHaveLength(1)
  }
})

test('voice input streams PCM, shows partial words and only inserts the final dictation',async({page},info)=>{
  await prepare(page,false)
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async()=>{
      const audio=new AudioContext()
      const output=audio.createMediaStreamDestination()
      const tone=audio.createOscillator()
      tone.connect(output)
      tone.start()
      await audio.resume()
      return output.stream
    }
  })
  let bytes=0
  await page.route('**/bot/*/speech/session',r=>r.fulfill({json:{ticket:'speech-test',rate:16000,duplex:false}}))
  await page.routeWebSocket('**/bot/*/speech/stream',ws=>{
    ws.onMessage(data=>{
      if(data==='speech-test')ws.send(JSON.stringify({type:'ready'}))
      else if(typeof data!=='string'){
        if(!bytes)ws.send(JSON.stringify({type:'partial',text:'Half a sentence'}))
        bytes+=data.length
      }else if(JSON.parse(data).type==='commit')ws.send(JSON.stringify({type:'final',text:'Complete sentence'}))
    })
  })
  await page.goto('/desktop?bot=1')
  const input=page.locator('[data-bot-input]')
  await page.getByRole('button',{name:'Start voice input',exact:true}).click()
  await expect(page.locator('[data-interim=true]')).toHaveText('Half a sentence')
  await expect(input).toHaveValue('')
  await page.screenshot({path:info.outputPath('partial.png')})
  await page.getByRole('button',{name:'Finish voice input',exact:true}).click()
  await expect(input).toHaveValue('Complete sentence')
  expect(bytes).toBeGreaterThan(0)
})

test('voice switches to another Bot only on request and logs each call separately', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  const second = '55df4751-0588-40cc-bd8f-5482bfae3620'
  const calls: Array<{ bot: string, id: string }> = []
  await prepare(page, false, second)
  await page.addInitScript(() => {
    // An actual Web Audio stream, with no need for a physical test microphone.
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = new AudioContext()
      const stream = audio.createMediaStreamDestination().stream
      const track = stream.getAudioTracks()[0]
      const stop = track.stop.bind(track)
      track.stop = () => { stop(); void audio.close() }
      await audio.resume()
      return stream
    }
  })
  await page.route('**/api/wtt/bot/*/calls', async route => {
    const segments = new URL(route.request().url()).pathname.split('/')
    calls.push({ bot: segments[segments.length - 2], id: route.request().postDataJSON().id })
    await route.fulfill({ json: {} })
  })
  await page.goto('/desktop?bot=1&bot_id=' + bot)
  await page.getByRole('button', { name: 'Start voice chat', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Listening' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: /Whisper|Cloudflare/ })).toHaveCount(0)
  const talkingAvatar=page.locator('header [data-status="listening"] > i')
  await expect.poll(()=>talkingAvatar.evaluate(el=>el.getAnimations().some(a=>a.playState==='running'))).toBe(true)
  await page.getByRole('navigation').getByText('Nova', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Return to call' })).toContainText('Atlas')
  expect(calls).toHaveLength(0)
  await page.getByRole('button', { name: 'Switch call to this Bot' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Listening' })).toBeVisible()
  await page.getByRole('button', { name: 'Hang up' }).click()
  await expect.poll(() => calls.map(call => call.bot)).toEqual([bot, second])
  expect(new Set(calls.map(call => call.id)).size).toBe(2)
})
