import { expect, test, type Page } from '@playwright/test'

const bot = '31abf8a5-862e-42a6-8cd8-8f20754f2b03'
const stamp = '2026-12-20T12:00:00Z'

async function prepare(page: Page, dark: boolean, extraBot?: string) {
  await page.addInitScript(({ dark }) => {
    localStorage.setItem('wtt-web.locale', 'en')
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }, { dark })
  await page.routeWebSocket('**', socket => socket.close())
  await page.route('**/api/auth/session', route => route.fulfill({ json: {
    user: { name: 'Bot UI fixture' }, accessToken: 'bot-fixture-token', expires: '2099-01-01T00:00:00Z',
  } }))
  await page.route('**/api/wtt/**', route => {
    const path = new URL(route.request().url()).pathname
    const profile = { id: bot, name: 'Atlas', avatar: 0, model: 'flash', updated: stamp }
    const second = extraBot ? { ...profile, id: extraBot, name: 'Nova' } : null
    const json = path.endsWith('/bot/directory') ? { agents: [], projects: [] }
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
      const input = document.querySelector('[data-bot-input]')!
      return faces.some(face => face.status === 'loaded') && getComputedStyle(input).fontFamily.includes('Inter Variable')
    })).toBe(true)
    await expect(page.locator('html')).toHaveClass(dark ? /\bdark\b/ : /\blight\b/)
    const composer = page.locator('[data-bot-input]')
    const shell = page.locator('div[data-compact]')
    await expect(shell).toHaveCSS('height', '44px')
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
    await panel.getByRole('button', { name: 'Library', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Skills', exact: true })).toBeVisible()
    await page.getByRole('complementary', { name: 'Workspace' }).getByRole('button',{ name:'Close', exact:true }).click()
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
})

test('voice reports a missing microphone and can be retried', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await prepare(page, false)
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Requested device not found', 'NotFoundError')
    }
  })
  await page.goto('/desktop?bot=1')
  const voice = page.getByRole('button', { name: 'Start voice chat', exact: true })
  await voice.click()
  await expect(page.getByText('No microphone found.', { exact: false })).toContainText('enable microphone sharing')
  await expect(voice).toBeEnabled()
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
  await page.getByRole('navigation').getByText('Nova', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Return to call' })).toContainText('Atlas')
  expect(calls).toHaveLength(0)
  await page.getByRole('button', { name: 'Switch call to this Bot' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Listening' })).toBeVisible()
  await page.getByRole('button', { name: 'Hang up' }).click()
  await expect.poll(() => calls.map(call => call.bot)).toEqual([bot, second])
  expect(new Set(calls.map(call => call.id)).size).toBe(2)
})
