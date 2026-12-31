import assert from 'node:assert/strict'
import { recoveryViewport, timeout } from './display.mjs'

/** 隔离预期中的网络失败，常规流程仍将任何 4xx 和控制台错误视为失败。 */
export async function checkRecovery(browser, address) {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: recoveryViewport })
  page.setDefaultTimeout(timeout)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const url = new URL(address)
  url.searchParams.set('qa', '1')
  url.hash = 'robot'
  const waitFor = (route) =>
    page.waitForFunction((r) => {
      const s = window.e3aState?.()
      return s?.route === r && s.ready && s.views > 0
    }, route)
  try {
    await page.route('**/vendor/eui.min.js', (route) => route.fulfill({ status: 503 }), { times: 1 })
    await page.goto(url.href)
    const retry = page.getByRole('button', { name: '重新加载' })
    await retry.waitFor()
    assert.match(await page.locator('#status').textContent(), /EUI 加载失败/)
    await retry.click()
    await waitFor('robot')

    // 非主键不能触发 Egret 导航。
    const canvas = page.locator('canvas')
    const { width } = await canvas.boundingBox()
    for (const button of ['right', 'middle']) {
      await page.mouse.click((958 * width) / 1440, (34 * width) / 1440, { button })
    }
    assert.equal(new URL(page.url()).hash, '#robot')
    await page.keyboard.press('d')
    await page.getByRole('button', { name: '源码', exact: true }).click()
    await page.route('**/Fox.glb', (route) => route.fulfill({ status: 503 }), { times: 1 })
    await page.keyboard.press('3')
    await retry.waitFor()
    assert.equal(await page.evaluate(() => e3aState().bindings), 0)
    assert.match(await page.getByLabel('源码文件').inputValue(), /fox\/index\.ts$/)
    await retry.click()
    await waitFor('fox')
    await page.keyboard.press('Escape')

    // 加载球鞋期间切回机器人。旧请求晚到时不得替换新场景。
    let release
    const paused = new Promise((resolve) => {
      release = resolve
    })
    const modelRequest = page.waitForRequest('**/MaterialsVariantsShoe.glb')
    await page.route(
      '**/MaterialsVariantsShoe.glb',
      async (route) => {
        await paused
        await route.continue()
      },
      { times: 1 },
    )
    await page.keyboard.press('4')
    await modelRequest
    await page.keyboard.press('1')
    release()
    await waitFor('robot')
    assert.equal(await page.evaluate(() => e3aState().bindings), 2)

    // 模拟浏览器主动回收 WebGL 上下文。恢复后应用从原 hash 重启。
    const lost = await canvas.evaluate((c) => {
      const ext = c.getContext('webgl2').getExtension('WEBGL_lose_context')
      if (!ext) return false
      ext.loseContext()
      return true
    })
    if (lost) {
      await retry.waitFor()
      await page.keyboard.press('3')
      assert.equal(await page.evaluate(() => e3aState().ready), false)
      assert.match(await page.locator('#status').textContent(), /上下文已丢失/)
      await retry.click()
      await waitFor('robot')
    }
    assert.deepEqual(errors, [])
    console.log(
      '通过  EUI 和模型加载重试、异步切页取消' +
        (lost ? '、WebGL 上下文丢失后重载' : '（当前浏览器不支持模拟上下文丢失）'),
    )
  } finally {
    await page.close()
  }
}
