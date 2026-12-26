import { expect, test } from '@playwright/test'

const ticket = 'fixture-signed-request-ticket'
test.beforeEach(async ({ page }) => {
  await page.route('**/api/auth/providers', route => route.fulfill({ json: { github: { id: 'github' }, google: { id: 'google' }, twitter: { id: 'twitter' } } }))
  await page.route('**/api/native-login/inspect', route => route.fulfill({ json: { provider: 'github', expiresAt: Date.now() + 600_000 } }))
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

test('Bot automatically approves once after OAuth login in the same tab', async ({ page }) => {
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
    await route.fulfill({ json: { approved: true } })
  })
  await page.goto(request)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page.getByRole('status')).toContainText('WTT Bot is opening your chat')
  await expect(page.getByRole('button', { name: 'Open WTT Bot' })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Sign in with this account' })).toBeVisible()
  expect(approvals).toBe(1)
})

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
