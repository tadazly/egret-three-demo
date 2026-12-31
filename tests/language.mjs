import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { timeout, viewport } from './display.mjs'

const choose = (page, value) => page.locator('.language-picker select').selectOption(value)
const waitFor = (page, lang) => page.waitForFunction((v) => document.documentElement.lang === v, lang)
const state = (page) => page.evaluate(() => window.e3aState())
const ready = (page, route) =>
  page.waitForFunction((route) => {
    const s = window.e3aState?.()
    return s?.ready && s.route === route && s.views > 0
  }, route)

async function checkDefaults(browser, address) {
  for (const [locale, expected] of [
    ['zh-TW', 'zh-CN'],
    ['zh-HK', 'zh-CN'],
    ['fr-FR', 'en'],
  ]) {
    const page = await browser.newPage({ locale, viewport })
    try {
      // 存储不可用时，语言菜单仍应生效，刷新后回到自动模式。
      await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new DOMException('Storage blocked', 'SecurityError')
          },
        })
      })
      await page.goto(new URL('credits.html', address).href)
      await waitFor(page, expected)
      assert.equal(await page.locator('article:visible').count(), 1)
      assert.equal(
        await page.locator('h1:visible').textContent(),
        expected === 'en' ? 'Credits and licenses' : '素材与许可',
      )
      await choose(page, expected === 'en' ? 'zh' : 'en')
      await waitFor(page, expected === 'en' ? 'zh-CN' : 'en')
      await page.reload()
      await waitFor(page, expected)
      assert.equal(await page.locator('.language-picker select').inputValue(), 'auto')
    } finally {
      await page.close()
    }
  }
}

export async function checkLanguage(browser, address) {
  const page = await browser.newPage({ locale: 'en-US', viewport })
  page.setDefaultTimeout(timeout)
  const errors = []
  const loads = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
    if (r.url().endsWith('.glb')) loads.push(r.url())
  })
  const url = new URL(address)
  url.searchParams.set('qa', '1')
  url.hash = 'robot'
  try {
    await page.goto(url.href)
    await ready(page, 'robot')
    await waitFor(page, 'en')
    assert.equal(await page.title(), 'Robot Stage · E3A')
    assert.equal(await page.getByLabel('Language', { exact: true }).inputValue(), 'auto')
    const monitor = page.locator('#performance')
    assert.ok(await monitor.getByRole('button', { name: 'Close performance overlay' }).isVisible())
    assert.doesNotMatch(await monitor.innerText(), /[\p{Script=Han}]/u)
    const canvas = await page.locator('canvas').elementHandle()
    const first = await state(page)
    await page.mouse.click(
      (first.pause.x * viewport.width) / first.width,
      ((first.pause.y + first.navHeight) * viewport.width) / first.width,
    )
    const paused = await state(page)
    assert.equal(paused.paused, true)
    await page.keyboard.press('d')
    await page.getByRole('switch', { name: 'Depth test' }).click()
    await page.locator('.open-source').nth(1).click()
    await page.waitForFunction(() =>
      document.querySelector('code').textContent.includes('adapter.createCanvas'),
    )
    const snippet = page.locator('.source .sections')
    const selection = await snippet.inputValue()
    const code = await page.locator('code').textContent()
    assert.match(await snippet.locator(':checked').textContent(), /EUI.*Three.js/)
    assert.doesNotMatch(await snippet.locator(':checked').textContent(), /[\p{Script=Han}]/u)
    await choose(page, 'zh')
    assert.equal(await page.title(), '机器人剧场 · E3A')
    assert.ok(await monitor.getByRole('button', { name: '关闭性能浮窗' }).isVisible())
    assert.match(await monitor.innerText(), /可见视图/)
    assert.equal(await page.getByLabel('代码片段').inputValue(), selection)
    assert.match(await snippet.locator(':checked').textContent(), /控制台/)
    assert.equal(await page.locator('code').textContent(), code)
    assert.equal((await state(page)).layers.depth, false)
    assert.equal((await state(page)).stageTime, paused.stageTime)
    assert.equal(await canvas.evaluate((node) => node === document.querySelector('canvas')), true)
    assert.equal(loads.length, 1)

    // 新标签页读取同一偏好，跨标签页切回自动模式时同步更新。
    const [credits] = await Promise.all([
      page.context().waitForEvent('page'),
      page.locator('#inspector footer a').click(),
    ])
    await credits.waitForLoadState('domcontentloaded')
    await waitFor(credits, 'zh-CN')
    assert.equal(await credits.title(), '素材与许可 · E3A')
    await credits.getByText('查看 MIT 许可证全文', { exact: true }).click()
    const license = credits.locator('#license pre')
    assert.ok(await license.isVisible())
    assert.equal(await license.textContent(), readFileSync(new URL('../LICENSE', import.meta.url), 'utf8'))
    await choose(credits, 'auto')
    await waitFor(page, 'en')
    assert.equal(await credits.title(), 'Credits and licenses · E3A')
    assert.ok(await credits.getByText('Read the MIT License', { exact: true }).isVisible())
    assert.ok(await license.isVisible())
    await credits.close()
    await page.bringToFront()
    await page.keyboard.press('Escape')
    for (const [i, [route, title]] of [
      ['tokyo', 'Mini Tokyo'],
      ['fox', 'Fox Gallery'],
      ['shoe', 'Shoe Colors'],
      ['assembly', 'Assembly Bench'],
    ].entries()) {
      await page.keyboard.press(String(i + 2))
      await ready(page, route)
      assert.equal(await page.title(), title + ' · E3A')
      const before = await state(page)
      if (route === 'shoe') assert.equal(before.lighting, 'Soft')
      await page.keyboard.press('d')
      const panel = page.locator('#inspector')
      await panel.waitFor({ state: 'visible' })
      assert.doesNotMatch(await panel.innerText(), /[\p{Script=Han}]/u)
      assert.ok(await panel.getByRole('switch', { name: 'Performance overlay' }).isChecked())
      await choose(page, 'zh')
      assert.equal(await panel.locator('h1').textContent(), '场景拆解')
      assert.equal((await state(page)).bindings, before.bindings)
      await choose(page, 'auto')
      assert.equal(await panel.locator('h1').textContent(), 'Scene Inspector')
      await page.keyboard.press('Escape')
    }
    assert.equal(loads.length, 4, '切换语言时不应重新加载模型')
    await page.keyboard.press('4')
    await ready(page, 'shoe')
    await choose(page, 'zh')
    await page.reload()
    await ready(page, 'shoe')
    assert.equal(await page.title(), '球鞋配色 · E3A')
    await choose(page, 'auto')
    await page.reload()
    await ready(page, 'shoe')
    assert.equal(await page.title(), 'Shoe Colors · E3A')
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
  await checkDefaults(browser, address)
  console.log('通过  浏览器语言、手动切换、跨页同步、片段和场景状态保留、无存储回退')
}
