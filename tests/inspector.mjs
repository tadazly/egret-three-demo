import assert from 'node:assert/strict'

/** 在机器人剧场的默认状态进入检查器。只通过界面改变状态。 */
export async function checkInspector(page) {
  const inspector = page.locator('#inspector')
  const canvas = page.locator('.egret-player canvas')
  const monitor = page.locator('#performance')
  const fps = () =>
    page.waitForFunction(
      () => Number(document.querySelector('#performance [data-value="fps"]').textContent) > 0,
    )
  assert.ok(await inspector.isHidden())
  assert.ok(await monitor.isVisible(), '默认应显示性能浮窗')
  await fps()
  assert.equal(await monitor.locator('[data-value="views"]').textContent(), '2')
  assert.equal(await monitor.locator('[data-value="instances"]').textContent(), '2')
  assert.ok(await monitor.locator('.trend path').getAttribute('d'))
  await monitor.getByRole('button', { name: '关闭性能浮窗' }).click()
  assert.ok(await monitor.isHidden())
  const rect = await canvas.boundingBox()
  await page.mouse.click(rect.x + (1348 * rect.width) / 1440, rect.y + (34 * rect.width) / 1440)
  await inspector.waitFor({ state: 'visible' })

  const toggle = (key) => inspector.locator('[data-key="' + key + '"]').click()
  const layer = async (key, value) => {
    await toggle(key)
    await page.waitForFunction(([key, v]) => window.e3aState().layers[key] === v, [key, value])
  }
  const performance = inspector.getByRole('switch', { name: '性能浮窗' })
  assert.equal(await performance.getAttribute('aria-checked'), 'false')
  await performance.click()
  assert.ok(await monitor.isVisible())
  await fps()
  await performance.click()
  assert.ok(await monitor.isHidden())
  await page.keyboard.press('Escape')
  assert.ok(await monitor.isHidden(), '关闭拆解面板不能恢复已隐藏的浮窗')
  await page.keyboard.press('d')
  await performance.click()
  await fps()
  await layer('three', false)
  await page.waitForFunction(() => window.e3aState().views === 0)
  await layer('three', true)
  await page.waitForFunction(() => window.e3aState().views === 2)
  await layer('space', false)
  await layer('space', true)
  await layer('depth', false)
  await layer('hud', false)
  await toggle('borders')
  const row = inspector.getByTitle('高亮模型预览')
  await row.click()
  assert.equal(await row.getAttribute('aria-pressed'), 'true')
  await inspector.getByRole('button', { name: '源码', exact: true }).click()
  await page.waitForFunction(() =>
    document.querySelector('#inspector code').textContent.includes('ctx.bind(panel.slot,'),
  )
  const sections = inspector.getByLabel('代码片段')
  assert.equal(await sections.locator(':checked').textContent(), '在 EUI 面板内预览动作')
  const slice = await inspector.locator('code').textContent()
  assert.ok(!slice.includes('createCanvas'))
  const copy = inspector.locator('.files button')
  // 在当前测试页面模拟剪贴板，避免覆盖用户的系统剪贴板。
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        async writeText(text) {
          if (this.text) throw new DOMException('Permission denied', 'NotAllowedError')
          this.text = text
        },
      },
    })
  })
  await copy.click()
  assert.equal(await page.evaluate(() => navigator.clipboard.text), slice)
  assert.equal(await copy.textContent(), '已复制')
  await copy.click()
  assert.equal(await copy.textContent(), '请手动复制')
  assert.equal(await page.evaluate(() => getSelection().toString()), slice)
  await page.evaluate(() => {
    delete navigator.clipboard
    getSelection().removeAllRanges()
  })
  await sections.selectOption({ label: '完整文件' })
  assert.ok((await inspector.locator('code').textContent()).includes('adapter.createCanvas'))
  const select = inspector.getByLabel('源码文件')
  await select.selectOption({ label: 'robot/stage.ts' })
  await page.waitForFunction(() =>
    document.querySelector('#inspector code').textContent.includes('new ModelAsset'),
  )
  assert.ok(await inspector.getByRole('button', { name: '复制' }).isEnabled())
  await inspector.getByRole('button', { name: '结构', exact: true }).click()
  await fps()
  assert.equal(await performance.getAttribute('aria-checked'), 'true')
  const link = await inspector.getByText('素材与许可', { exact: false }).getAttribute('href')
  const pageUrl = new URL(link, page.url())
  const credits = await page.request.get(pageUrl.href)
  assert.equal(credits.status(), 200)
  assert.ok((await credits.text()).includes('Shopify'))
  await page.keyboard.press('Escape')
  await inspector.waitFor({ state: 'hidden' })
  await page.waitForFunction(
    () => window.e3aState().views === 2 && Object.values(window.e3aState().layers).every(Boolean),
  )
}

/** 所有对象都必须定位到有效的代码片段，不能静默回退到完整文件。 */
export async function checkObjectSources(page) {
  const panel = page.locator('#inspector')
  const jump = panel.locator('.open-source')
  const code = panel.locator('code')
  await page.keyboard.press('d')
  await panel.locator('[data-key="performance"]').click()
  const cases = [
    ['robot', ['ctx.bind(world', 'ctx.adapter.createCanvas', 'slot.mask = mask', 'ctx.bind(panel.slot']],
    ['tokyo', ['camera.lookAt', 'panel.hitTest', 'panel.quaternion.copy', 'mixer.setTime']],
    ['fox', ['scroller.viewport = viewport', 'extends eui.ItemRenderer', 'fox.mixer.update', 'bindFox(']],
    [
      'shoe',
      ['ctx.bind(anchor', 'ctx.bind(anchor', 'KHR_materials_variants', 'key.color', 'target.zoom'],
    ],
    [
      'assembly',
      [
        "section('output'",
        'ctx.adapter.createCanvas',
        'driveHardware',
        'function readings(',
        'function caption(',
        'canvas.hitTest',
        'const returning',
        'function seek',
      ],
    ],
  ]
  for (const [i, [route, fragments]] of cases.entries()) {
    if (i) await page.keyboard.press(String(i + 1))
    await page.waitForFunction((r) => e3aState().route === r && e3aState().ready, route)
    assert.ok(await page.locator('#performance').isHidden(), '切换场景时应保留浮窗开关')
    assert.equal(await panel.locator('[data-key="performance"]').getAttribute('aria-checked'), 'false')
    assert.equal(await jump.count(), fragments.length)
    for (const [j, fragment] of fragments.entries()) {
      await jump.nth(j).click()
      await page.waitForFunction(() => !document.querySelector('#inspector .files button').disabled)
      const file = await panel.getByLabel('源码文件').inputValue()
      assert.ok(file.startsWith('../demos/' + route + '/'), file)
      assert.notEqual(await panel.getByLabel('代码片段').inputValue(), '0', file)
      assert.ok((await code.textContent()).includes(fragment), file + ' 缺少 ' + fragment)
      await panel.getByRole('button', { name: '结构', exact: true }).click()
    }
  }
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
}
