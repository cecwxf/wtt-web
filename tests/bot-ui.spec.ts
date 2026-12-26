import { expect, test, type Page } from '@playwright/test'

const bot = '31abf8a5-862e-42a6-8cd8-8f20754f2b03'
const stamp = '2026-12-20T12:00:00Z'

async function prepare(page: Page, dark: boolean) {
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
    const json = path.endsWith('/bot') ? { paid: true, bots: [profile] }
      : path.endsWith('/bot/' + bot) ? {
          profile, more: false, routines: [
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
    await composer.fill('Check the build')
    await expect(page.locator('[data-bot-send]')).toBeEnabled()
    await composer.clear()
    if (width === 360) await page.getByRole('button', { name: 'Bots', exact: true }).click()
    const search = page.getByRole('searchbox')
    await expect(search).toBeVisible()
    await search.fill('no match')
    await expect(page.getByRole('navigation').getByText('Atlas', { exact: true })).toHaveCount(0)
    await search.fill('')
    await expect(page.getByRole('navigation').getByText('Atlas', { exact: true })).toBeVisible()
    if (width === 360) await page.keyboard.press('Escape')
    await page.screenshot({ path: info.outputPath('chat.png'), animations: 'disabled' })
    await page.getByRole('button', { name: 'Routines', exact: true }).click()
    await expect(page.getByText('Summarize release issues')).toBeVisible()
    await page.locator('summary').getByText('GitHub', { exact: true }).click()
    await expect(page.getByRole('link', { name: 'Add webhook on GitHub' })).toBeVisible()
    await page.screenshot({ path: info.outputPath('routines.png'), animations: 'disabled' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  })
}
