import { expect, test } from '@playwright/test'

const ticket = 'fixture-signed-request-ticket'
test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/providers', route => route.fulfill({ json: { github: { id: 'github' }, google: { id: 'google' }, twitter: { id: 'twitter' } } }))
  await page.route('**/api/native-login/inspect', route => route.fulfill({ json: { provider: 'github', expiresAt: Date.now() + 600_000 } }))
})

test('first login restores an approved native account after a lost session response',async({page})=>{
  await page.route('**/api/auth/session',r=>r.fulfill({json:{}}))
  await page.addInitScript(()=>{
    let saved=false
    Object.assign(window,{wttDesktop:{isDesktop:true,auth:{
      status:async()=>({hasSavedAccount:saved,pending:false}),
      reopen:async()=>{},
      login:async()=>{
        document.body.dataset.opens=String(Number(document.body.dataset.opens||0)+1)
        saved=true
        return {ok:false,errorCode:'network'}
      },
      restore:async()=>{
        document.body.dataset.restores=String(Number(document.body.dataset.restores||0)+1)
        return new Promise(()=>{})
      },
    }}})
  })
  await page.goto('/bot')
  await page.getByRole('button',{name:/^(sign in|登录)$/i}).click()
  await expect(page.getByRole('button',{name:/restore session|恢复会话/i})).toBeVisible()
  await page.evaluate(()=>window.dispatchEvent(new Event('online')))
  await expect(page.locator('body')).toHaveAttribute('data-restores','1',{timeout:2500})
  await expect(page.locator('body')).toHaveAttribute('data-opens','1')
})

test('interrupted account switch never auto-restores the previous account',async({page})=>{
  await page.route('**/api/auth/session',r=>r.fulfill({json:{}}))
  await page.addInitScript(()=>{
    let first=true
    Object.assign(window,{wttDesktop:{isDesktop:true,auth:{
      status:async()=>({hasSavedAccount:true,pending:false}),reopen:async()=>{},
      login:async()=>({ok:false,errorCode:'network'}),
      restore:async()=>{
        if(!first)document.body.dataset.unexpected='true'
        first=false
        return {ok:false,errorCode:'failed'}
      },
    }}})
  })
  await page.goto('/bot')
  await expect(page.locator('main [role=alert]')).toBeVisible()
  await page.getByRole('button',{name:/^(sign in|登录)$/i}).click()
  await expect(page.locator('main [role=alert]')).toContainText(/connection interrupted|连接中断/i)
  await page.evaluate(()=>window.dispatchEvent(new Event('online')))
  await expect(page.locator('body')).not.toHaveAttribute('data-unexpected','true')
})

test('first login does not wait indefinitely for the initial cookie check',async({page})=>{
  await page.route('**/api/auth/session',()=>new Promise(()=>{}))
  await page.addInitScript(()=>{
    Object.assign(window,{wttDesktop:{isDesktop:true,auth:{
      status:async()=>({hasSavedAccount:false,pending:false}),reopen:async()=>{},
    }}})
  })
  await page.goto('/bot',{waitUntil:'domcontentloaded'})
  await expect(page.getByRole('button',{name:/^(sign in|登录)$/i})).toBeEnabled({timeout:6500})
})

test('first login still offers phone and Google if browser session lookup hangs',async({page})=>{
  await page.route('**/api/auth/session',()=>new Promise(()=>{}))
  await page.route('**/api/native-login/inspect',r=>r.fulfill({json:{
    provider:'wtt',bot:true,deviceHandoff:true,expiresAt:Date.now()+600000,
  }}))
  await page.goto('/native-login?request='+ticket,{waitUntil:'domcontentloaded'})
  await expect(page.getByRole('button',{name:'Continue with Google'})).toBeEnabled({timeout:5500})
  await expect(page.getByRole('button',{name:'Use Another Phone Account'})).toBeEnabled()
})

test('first login recovers provider discovery after a cold 503',async({page})=>{
  let requests=0
  await page.route('**/api/auth/session',r=>r.fulfill({json:{}}))
  await page.route('**/api/auth/providers',r=>++requests===1?r.fulfill({status:503,json:{}}):r.fallback())
  await page.goto('/native-login?request='+ticket)
  await expect(page.getByRole('button',{name:'Continue with GitHub'})).toBeVisible({timeout:4000})
  expect(requests).toBe(2)
})

test('first login resumes matching OAuth return after a transient session read failure',async({page})=>{
  let reads=0,approvals=0
  await page.addInitScript(ticket=>sessionStorage.setItem('wtt-bot-browser-login',ticket),ticket)
  await page.route('**/api/native-login/inspect',r=>r.fulfill({json:{
    provider:'google',bot:true,deviceHandoff:true,expiresAt:Date.now()+600000,
  }}))
  await page.route('**/api/auth/session',r=>++reads===1?r.fulfill({status:503,json:{}}):
    r.fulfill({json:{userId:'alice',user:{name:'Alice'},expires:'2099-01-01'}}))
  await page.route('**/api/native-login/approve',r=>{approvals++;return r.fulfill({json:{approved:true}})})
  await page.goto('/native-login?request='+ticket+'&signedIn=1')
  await expect(page.getByRole('status')).toContainText('WTT Bot is opening your chat',{timeout:4800})
  expect(approvals).toBe(1)
})

test('first login uses server lifetime even if the local clock runs fast',async({page})=>{
  await page.route('**/api/auth/session',r=>r.fulfill({json:{}}))
  await page.route('**/api/native-login/inspect',r=>r.fulfill({json:{
    provider:'wtt',bot:true,deviceHandoff:true,expiresAt:Date.now()-300000,remainingMs:120000,
  }}))
  await page.goto('/native-login?request='+ticket)
  await expect(page.getByRole('button',{name:'Continue with Google'})).toBeEnabled()
  await expect(page.locator('main [role=alert]')).toHaveCount(0)
})

test('Bot restores the saved desktop session without opening the browser', async ({ page }) => {
  await page.route('**/api/auth/session', route => route.fulfill({ json: {} }))
  await page.addInitScript(() => {
    const bridge = { isDesktop: true, auth: {
      status: async () => ({ hasSavedAccount: true, pending: false }),
      restore: async () => new Promise(() => {}),
      login: async () => { throw Error('Unexpected browser launch') },
      cancel: async () => {},
      reopen: async () => {},
    } }
    Object.defineProperty(window, 'wttDesktop', { value: bridge })
  })
  await page.goto('/bot')
  await expect(page.getByRole('button', { name: /restoring your session|正在恢复会话/i })).toBeDisabled()
})

for (const errorCode of ['network','session_expired']) {
  test('saved desktop session on reconnect: '+errorCode, async ({page})=>{
    await page.route('**/api/auth/session',route=>route.fulfill({json:{}}))
    await page.addInitScript(code=>{
      let restores=0
      Object.defineProperty(window,'wttDesktop',{value:{isDesktop:true,auth:{
        status:async()=>({hasSavedAccount:true,pending:false}),
        reopen:async()=>{},
        login:async()=>{ document.body.dataset.browser='opened' },
        restore:async()=>{
          document.body.dataset.restores=String(++restores)
          if(restores===1)return {ok:false,errorCode:code}
          return new Promise(()=>{})
        },
      }}})
    },errorCode)
    await page.goto('/bot')
    await expect(page.locator('main [role=alert]')).toBeVisible()
    await page.evaluate(()=>{for(let i=0;i<2;i++)window.dispatchEvent(new Event('online'))})
    await expect(page.locator('body')).toHaveAttribute('data-restores',errorCode==='network'?'2':'1')
    await expect(page.locator('body')).not.toHaveAttribute('data-browser','opened')
  })
}

test('Bot can reopen the browser without replacing an in-flight request', async ({ page }) => {
  await page.route('**/api/auth/session', route => route.fulfill({ json: {} }))
  await page.addInitScript(() => {
    let pending = false
    let complete: (value: {ok: boolean; errorCode: string}) => void
    const bridge = { isDesktop: true, auth: {
      status: async () => ({ hasSavedAccount: false, pending, phase: pending ? 'browser' : 'idle' }),
      login: () => { pending = true; return new Promise(resolve => { complete = resolve }) },
      reopen: async () => { document.body.dataset.reopened = String(pending) },
      cancel: async () => { pending = false; complete({ ok: false, errorCode: 'cancelled' }) },
    } }
    Object.defineProperty(window, 'wttDesktop', { value: bridge })
  })
  await page.goto('/bot')
  await page.getByRole('button', { name: /^(sign in|登录)$/i }).click()
  await page.getByRole('button', { name: /open browser again|重新打开浏览器/i }).click()
  await expect(page.locator('body')).toHaveAttribute('data-reopened', 'true')
  await page.getByRole('button', { name: /^(cancel|取消)$/i }).click()
  await expect(page.getByRole('button', { name: /^(sign in|登录)$/i })).toBeEnabled()
  await expect(page.locator('main [role=alert]')).toHaveCount(0)
})

test('native approval focuses a draft before fetching the roster or history', async ({page})=>{
  const session={userId:'alice',user:{name:'Alice'},accessToken:'child',mobileWebSessionId:'scoped',expires:'2099-01-01'}
  let signedIn=false
  await page.route('**/api/auth/session',route=>route.fulfill({json:signedIn?session:{}}))
  await page.addInitScript(()=>{
    let phase:(phase:string)=>void
    let handoff:(session:unknown)=>void
    let complete:(result:{ok:boolean})=>void
    Object.defineProperty(window,'wttDesktop',{value:{isDesktop:true,auth:{
      status:async()=>({pending:false,phase:'browser'}),
      reopen:async()=>{},
      login:()=>new Promise(resolve=>{complete=resolve}),
      onPhase:(callback:typeof phase)=>{phase=callback;return()=>{}},
      onSessionReady:(callback:typeof handoff)=>{handoff=callback;return()=>{}},
    }}})
    window.addEventListener('fixture-approved',()=>phase('connecting'))
    window.addEventListener('fixture-session',()=>{
      handoff({userId:'alice',user:{name:'Alice'},accessToken:'child',mobileWebSessionId:'scoped',expires:'2099-01-01'})
      complete({ok:true})
    })
  })
  const bot='31abf8a5-862e-42a6-8cd8-8f20754f2b03'
  const profile={id:bot,name:'Atlas',avatar:0,model:'flash'}
  let rosterReady!:()=>void
  let historyReady!:()=>void
  const rosterGate=new Promise<void>(resolve=>{rosterReady=resolve})
  const historyGate=new Promise<void>(resolve=>{historyReady=resolve})
  await page.route('**/api/wtt/bot**',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path.endsWith('/bot')){
      await rosterGate
      return route.fulfill({json:{paid:true,bots:[profile]}})
    }
    if(path.endsWith('/'+bot)){
      await historyGate
      return route.fulfill({json:{profile,runs:[],calls:[],routines:[],more:false}})
    }
    return route.fulfill({json:[]})
  })
  await page.goto('/bot')
  await page.getByRole('button',{name:/^(sign in|登录)$/i}).click()
  await expect(page.getByRole('button',{name:/open browser again|重新打开浏览器/i})).toBeVisible()
  await page.evaluate(()=>window.dispatchEvent(new Event('fixture-approved')))
  const draft=page.locator('textarea[data-bot-input]')
  await expect(draft).toBeFocused()
  await page.keyboard.type('Draft during sign-in')
  signedIn=true
  await page.evaluate(()=>window.dispatchEvent(new Event('fixture-session')))
  await expect(page.locator('textarea[data-bot-input]:not([data-login-input])')).toBeFocused()
  await expect(draft).toHaveValue('Draft during sign-in')
  await expect(page.locator('[data-bot-send]')).toBeDisabled()
  rosterReady()
  await page.keyboard.type(' and while loading history')
  await expect(page.locator('[data-bot-send]')).toBeDisabled()
  historyReady()
  await expect(page.locator('[data-bot-send]')).toBeEnabled()
  await expect(draft).toHaveValue('Draft during sign-in and while loading history')
  await expect(draft).toBeFocused()
})

test('existing account requires explicit confirmation, with no automatic approval', async ({ page }) => {
  let approvals = 0
  await page.route('**/api/auth/session', route => route.fulfill({ json: { userId: 'alice', user: { name: 'Native login fixture' }, expires: '2099-01-01' } }))
  await page.route('**/api/native-login/approve', route => { approvals++; return route.fulfill({ status: 503, json: {} }) })
  await page.goto('/native-login?request=' + ticket)
  await expect(page.getByText('Native login fixture', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm and Return to WTT' })).toBeVisible()
  expect(approvals).toBe(0)
  await page.getByRole('button', { name: 'Confirm and Return to WTT' }).click()
  await expect(page.locator('main [role=alert]')).toBeVisible()
  expect(approvals).toBe(1)
  await expect(page).toHaveURL(/\/native-login/)
  expect(await page.locator('meta[name=referrer]').getAttribute('content')).toBe('no-referrer')
  await page.screenshot({ path: 'test-results/native-login-confirm.png', fullPage: true })
})

test('anonymous browser offers supported login without auto-starting OAuth', async ({ page }) => {
  await page.route('**/api/auth/session', route => route.fulfill({ json: {} }))
  await page.goto('/native-login?request=' + ticket)
  await expect(page.getByRole('button', { name: 'Continue with GitHub' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm and Return to WTT' })).toHaveCount(0)
  const target = await page.getByRole('link', { name: 'Use Phone or Another Account' }).getAttribute('href')
  expect(new URL(target!, 'http://localhost').searchParams.get('callbackUrl')).toBe('/native-login?request=' + ticket)
})

test('expired request cannot authorize the account', async ({ page }) => {
  await page.route('**/api/auth/session', route => route.fulfill({ json: { userId: 'alice', user: { name: 'Alice' } } }))
  await page.route('**/api/native-login/inspect', route => route.fulfill({ status: 401, json: {} }))
  await page.goto('/native-login?request=' + ticket)
  await expect(page.locator('main [role=alert]')).toContainText('expired')
  await expect(page.getByRole('button', { name: 'Confirm and Return to WTT' })).toHaveCount(0)
})

test('Bot automatically retries a transient approval failure after OAuth in the same tab', async ({ page }) => {
  let authenticated = false
  let approvals = 0
  const request = '/native-login?request=' + ticket
  const completion = request + '&signedIn=1'
  await page.route('**/api/native-login/inspect', route => route.fulfill({
    json: { provider: 'wtt', bot: true, deviceHandoff: true, expiresAt: Date.now() + 600_000 },
  }))
  await page.route('**/api/auth/session', route => route.fulfill({
    json: authenticated ? { userId: 'alice', user: { name: 'Alice' } } : {},
  }))
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { csrfToken: 'fixture-csrf' } }))
  await page.route('**/api/auth/signin/google', async route => {
    expect(new URLSearchParams(route.request().postData()!).get('callbackUrl')).toBe(completion)
    authenticated = true
    await route.fulfill({ json: { url: completion } })
  })
  await page.route('**/api/native-login/approve', async route => {
    approvals++
    expect(route.request().postDataJSON()).toEqual({ request_ticket: ticket })
    if (approvals === 1) return route.fulfill({ status: 503, json: {} })
    await route.fulfill({ json: { approved: true } })
  })
  await page.goto(request)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page.getByRole('status')).toContainText('WTT Bot is opening your chat')
  await expect(page.getByRole('button', { name: 'Open WTT Bot' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Sign in with this account' })).toBeVisible()
  expect(approvals).toBe(2)
})

for (const mode of ['password', 'code'] as const) {
  test('Bot phone ' + mode + ' stays on the Bot page and approves the new account', async ({page}) => {
    let signedIn=false
    let approvals=0
    await page.route('**/api/native-login/inspect', route => route.fulfill({json:{
      provider:'wtt',bot:true,deviceHandoff:true,expiresAt:Date.now()+600_000,
    }}))
    await page.route('**/api/auth/providers', route => route.fulfill({json:{
      credentials:{id:'credentials',type:'credentials'},github:{id:'github',type:'oauth'},
    }}))
    await page.route('**/api/auth/csrf',route=>route.fulfill({json:{csrfToken:'fixture'}}))
    await page.route('**/api/auth/session',route=>route.fulfill({json:{
      userId:signedIn?'new-account':'existing-account',user:{name:signedIn?'New account':'Existing account'},
      ...(mode==='code'&&signedIn?{botPasswordSetupAvailable:true}:{}),
    }}))
    await page.route('**/api/native-login/phone-code',route=>{
      expect(route.request().postDataJSON()).toEqual({phone:'13800138000',request_ticket:ticket})
      return route.fulfill({json:{ok:true}})
    })
    await page.route('**/api/auth/callback/credentials',route=>{
      const body=new URLSearchParams(route.request().postData()||'')
      expect(body.get('authType')).toBe(mode==='password'?'phone_password':'bot_phone_code')
      expect(body.get('phone')).toBe('13800138000')
      expect(body.get(mode==='password'?'password':'code')).toBe(mode==='password'?'fixture-password':'123456')
      signedIn=true
      return route.fulfill({json:{url:route.request().url()}})
    })
    await page.route('**/api/native-login/approve',route=>{
      expect(signedIn).toBe(true)
      expect(route.request().postDataJSON()).toEqual({request_ticket:ticket})
      approvals++
      return route.fulfill({json:{approved:true}})
    })
    let passwords=0
    await page.route('**/api/native-login/phone-password',route=>{
      expect(signedIn).toBe(true)
      expect(route.request().postDataJSON()).toEqual({request_ticket:ticket,password:'fixture-new-password'})
      passwords++
      return route.fulfill({json:{ok:true}})
    })
    await page.goto('/native-login?request='+ticket)
    await expect(page.getByText('Existing account')).toBeVisible()
    await page.getByRole('button',{name:'Use Another Phone Account'}).click()
    await expect(page).toHaveURL(/\/native-login\?/)
    await expect(page.getByRole('button',{name:'Continue with GitHub'})).toHaveCount(0)
    await page.getByLabel('Phone number').fill('13800138000')
    if(mode==='code'){
      await page.getByRole('button',{name:'Send code'}).click()
      await expect(page.getByText('Verification code sent.')).toBeVisible()
      await page.getByLabel('Verification code').fill('123456')
    }else {
      await page.getByRole('button',{name:'Use password'}).click()
      await page.getByLabel('Password',{exact:true}).fill('fixture-password')
    }
    await page.getByRole('button',{name:'Sign in to WTT Bot',exact:true}).click()
    if(mode==='code'){
      await expect(page.getByRole('heading',{name:'Set a password'})).toBeVisible()
      expect(approvals).toBe(0)
      await page.getByLabel('New password',{exact:true}).fill('fixture-new-password')
      await page.getByLabel('Confirm password',{exact:true}).fill('fixture-new-password')
      await page.getByRole('button',{name:'Save and continue'}).click()
    }
    await expect(page.getByRole('status')).toContainText('WTT Bot is opening your chat')
    await expect(page).toHaveURL(/\/native-login\?/)
    expect(approvals).toBe(1)
    expect(passwords).toBe(mode==='code'?1:0)
  })
}

test('forwarded Bot link cannot silently authorize an existing browser session', async ({ page }) => {
  let approvals = 0
  await page.route('**/api/native-login/inspect', route => route.fulfill({
    json: { provider: 'wtt', bot: true, deviceHandoff: true, expiresAt: Date.now() + 600_000 },
  }))
  await page.route('**/api/auth/session', route => route.fulfill({ json: { userId: 'alice', user: { name: 'Alice' } } }))
  await page.route('**/api/native-login/approve', route => {
    approvals++
    return route.fulfill({ json: { approved: true } })
  })
  await page.goto('/native-login?request=' + ticket + '&signedIn=1')
  await expect(page.getByRole('button', { name: 'Sign in with this account' })).toBeVisible()
  expect(approvals).toBe(0)
})
