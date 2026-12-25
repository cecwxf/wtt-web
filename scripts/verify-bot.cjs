// Run against scripts/verify_bot.py --serve and a local Next dev server.
const { chromium, expect } = require('@playwright/test')
const assert = require('node:assert/strict')
const url = 'http://127.0.0.1:18768'

async function verify() {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1320, height: 820 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 140)))
    const fixture = await page.request.get('http://127.0.0.1:18767/fixture-session')
    const session = await fixture.json()
    await page.route('**/api/auth/session*', (r) => r.fulfill({ json: session }))
    page.setDefaultTimeout(12000)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const send = async (text) => {
      await page.locator('footer textarea').fill(text)
      await button(/发送|Send/).click()
    }
    const shot = async (name) => {
      await page.screenshot({ path: '/tmp/wtt-bot-' + name + '.png' })
      assert(
        await page.evaluate(
          () =>
            document.body.scrollWidth <= window.innerWidth &&
            document.body.scrollHeight <= window.innerHeight,
        ),
      )
    }
    await page.addInitScript(() => localStorage.setItem('wtt-web.locale', 'zh'))
    await page.goto(url + '/desktop', { timeout: 60000, waitUntil: 'domcontentloaded' })
    await button('WTT Bot').first().click()
    await page.locator('footer textarea:enabled').waitFor()
    await shot('desktop')
    await button(/新建 Bot|New Bot/).click()
    await page.locator('form input[maxlength="60"]').fill('Nova')
    await page.locator('form textarea').first().fill('产品助理')
    await button(/创建 Bot|Create Bot/).click()
    await expect(page.locator('footer textarea')).toHaveAttribute('placeholder', /Nova/)
    await send('整理今日工作计划')
    await expect(page.getByText('收到，今天的计划已整理好。').last()).toBeVisible({ timeout: 18000 })
    await send('artifact')
    await page.getByText('brief.md').first().click()
    await expect(page.getByText('A short summary.', { exact: true })).toBeVisible()
    await shot('file')
    await button(/关闭|Close/)
      .last()
      .click()
    await send('memory')
    await button(/批准|Approve/).click()
    await expect(page.getByText(/已更新记忆|Memory saved/).last()).toBeVisible()
    await page.reload()
    await page.getByText('Prefer Chinese').first().waitFor()
    await page.evaluate(() => localStorage.setItem('theme', 'dark'))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(url + '/mobile/workspaces?bot=1', { timeout: 60000, waitUntil: 'domcontentloaded' })
    await page.getByText('Prefer Chinese').first().waitFor()
    await shot('mobile')
    const base = 'http://127.0.0.1:18767/bot'
    const headers = { Authorization: 'Bearer ' + session.accessToken }
    const list = await (await page.request.get(base, { headers })).json()
    const current = list.bots.find((b) => b.name === 'Nova')
    const reply = await page.request.post(base + '/' + current.id + '/send', {
      headers,
      data: {
        prompt: 'Desktop sync',
        request_id: require('node:crypto').randomUUID(),
      },
    })
    assert(reply.ok())
    await page.locator('article').last().getByText('Desktop sync').waitFor({ timeout: 40000 })
    await button(/Bot 名册|Bots/).click()
    await page.locator('nav button').filter({ hasText: 'WTT' }).first().click()
    await expect(page.locator('footer textarea')).toHaveAttribute('placeholder', /WTT/)
    await send('delegate')
    await button(/拒绝|Decline/).click()
    await expect(page.getByText(/已停止|Stopped/).last()).toBeVisible()
    await page.goto(url + '/mobile/feed?bot=1', { timeout: 60000, waitUntil: 'domcontentloaded' })
    await page.locator('footer textarea:enabled').waitFor()
    await button(/例行任务|Routines/)
      .first()
      .click()
    await button(/新建例行任务|New routine/)
      .last()
      .click()
    await page.locator('form textarea').fill('Morning report')
    await button(/创建例行任务|Create routine/).click()
    await page.getByText('Morning report').last().waitFor()
    await shot('timer')
    const lead = list.bots.find(b=>b.name==='WTT')
    const link = url + '/mobile/feed?bot=1&bot_id='+lead.id
    await page.goto(link,{waitUntil:'domcontentloaded'})
    const mode=page.getByLabel(/执行方式|Run with/)
    await button(/Bot 设置|Bot settings/).click()
    const control=page.locator('fieldset').getByLabel(/微信|WeChat/)
    await expect(control).toBeChecked()
    await control.click()
    await expect(control).not.toBeChecked()
    await page.reload({waitUntil:'domcontentloaded'})
    await page.locator('footer textarea:enabled').waitFor()
    await button(/Bot 设置|Bot settings/).click()
    await expect(control).not.toBeChecked()
    await button(/关闭|Close/).last().click()
    await mode.selectOption('team')
    await page.locator('footer input[type=file]').setInputFiles(['first','second'].map(name=>({
      name:name+'.txt',mimeType:'text/plain',buffer:Buffer.from(name+' sheet')
    })))
    await expect(page.locator('footer').getByText('second.txt')).toBeVisible()
    await page.getByLabel('Alpha',{exact:true}).check()
    await page.getByLabel('Beta',{exact:true}).check()
    await shot('crew')
    await send('Review costs')
    await page.locator('article').last().getByText('report.md',{exact:true}).waitFor({timeout:80000})
    await page.locator('article').last().locator('summary').filter({hasText:'3/3'}).click()
    await shot('report')
    await mode.selectOption('cloud')
    await page.getByLabel(/检查频率|Frequency/).selectOption('60:25')
    await expect(page.getByLabel(/检查频率|Frequency/)).toHaveValue('60:25')
    await shot('watch')
    const pending = await page.request.post(base+'/'+lead.id+'/send',{headers,data:{
      request_id:require('node:crypto').randomUUID(),prompt:'Confirm test',mode:'agent'}})
    assert(pending.ok())
    await page.goto(link+'&run_id='+(await pending.json()).id,{waitUntil:'domcontentloaded'})
    await page.getByRole('complementary').getByRole('button',{name:/拒绝|Decline/}).click()
    await expect(page.getByText(/已停止|Stopped/).last()).toBeVisible()
    console.log('PASS mobile team, monitoring controls, task deep link and manual rejection')
    console.log(
      'PASS desktop, mobile workspaces and feed, creation, messages, artifact, memory, reload, switching, refusal, routine',
    )
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
verify().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
