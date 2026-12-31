import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { checkInspector, checkObjectSources } from './inspector.mjs'
import { checkRecovery } from './recovery.mjs'
import { checkLanguage } from './language.mjs'
import { timeout, viewport } from './display.mjs'

// 通过只读快照取数。所有动作走浏览器真实输入，不借助内部对象改变状态。
const snapshot = (page) => page.evaluate(() => window.e3aState?.())

async function ready(page, route, title, views, instances) {
  await page.waitForFunction(
    ({ route, views }) => {
      const s = window.e3aState?.()
      return s?.route === route && s.ready && s.views === views
    },
    { route, views },
  )
  const state = await snapshot(page)
  assert.equal(await page.title(), title + ' · E3A')
  assert.equal(await page.locator('canvas').count(), 1, '整页应始终只有一张主画布')
  assert.equal(await page.locator('#status').isVisible(), false, '加载提示未消失')
  assert.equal(await page.locator('vite-error-overlay').count(), 0)
  assert.equal(state.instances, instances, title + '模型实例数')
  assert.equal(state.bindings, instances, title + '视图绑定未正确重置')
  assert.deepEqual(state.unsupported, [])
  return state
}

/** 场景坐标从导航栏下方算起。Playwright 使用 CSS 像素，不能直接使用绘图缓冲区尺寸。 */
async function input(page) {
  const { width, height, navHeight } = await snapshot(page)
  const rect = await page.locator('canvas').boundingBox()
  const point = (x, y) => [
    rect.x + (x * rect.width) / width,
    rect.y + ((navHeight + y) * rect.height) / (navHeight + height),
  ]
  return {
    point,
    click: (x, y) => page.mouse.click(...point(x, y)),
    nav: (x) => page.mouse.click(...point(x, -navHeight / 2)),
    async drag(x, y, toX, toY) {
      await page.mouse.move(...point(x, y))
      await page.mouse.down()
      try {
        await page.mouse.move(...point(toX, toY), { steps: 8 })
      } finally {
        await page.mouse.up()
      }
    },
  }
}

async function checkRobot(page) {
  const initial = await ready(page, 'robot', '机器人剧场', 2, 2)
  const { click, drag } = await input(page)
  const { card, pause, pin } = initial
  const panel = (x, y) => click(card.x + x * card.scale, card.y + y * card.scale)

  await click(pause.x, pause.y)
  const stopped = await snapshot(page)
  assert.ok(stopped.paused, '空间控制台应能暂停主舞台')
  await page.waitForFunction((t) => e3aState().previewTime > t + 0.08, stopped.previewTime)
  assert.equal((await snapshot(page)).stageTime, stopped.stageTime, '预览应在舞台暂停时独立播放')

  await click(pin.x, pin.y)
  const fixed = await snapshot(page)
  assert.ok(fixed.pinned && fixed.paused, '固定到屏幕后应保留状态')
  await drag(fixed.pin.x - 188, fixed.pin.y, fixed.pin.x - 88, fixed.pin.y + 6)
  assert.equal((await snapshot(page)).yaw, fixed.yaw, '拖动控制台标题不能旋转镜头')
  await click(fixed.faster.x, fixed.faster.y)
  await click(fixed.pin.x, fixed.pin.y)
  const restored = await snapshot(page)
  assert.ok(!restored.pinned && restored.paused && restored.speed === 1.5)

  await panel(297, 344) // 预览下一个动作
  const changed = await snapshot(page)
  assert.notEqual(changed.sample, initial.sample)
  assert.equal(changed.action, initial.action)
  await panel(171, 408) // 在舞台播放
  await page.waitForFunction((t) => e3aState().stageTime > t, stopped.stageTime)
  assert.equal((await snapshot(page)).action, changed.sample)
  await panel(299, 34)
  await page.waitForFunction(() => !e3aState().open && e3aState().views === 1)
  await click(initial.width - 106, 52)
  await page.waitForFunction(() => e3aState().open && e3aState().views === 2)
  await drag(685, 328, 806, 350)
  assert.notEqual((await snapshot(page)).yaw, initial.yaw)
  await page.keyboard.press('Escape')
  assert.equal((await snapshot(page)).yaw, initial.yaw)
  console.log('通过  机器人双视图、独立动画、控制台固定与恢复')
}

async function checkTokyo(page) {
  const { click, drag, nav } = await input(page)
  await nav(562)
  const { timeline: t, height } = await ready(page, 'tokyo', '迷你东京', 1, 1)
  const seek = (fraction) => t.start + fraction * (t.end - t.start)
  const train = (state) => state.markers.find((m) => m.id === 'tram')
  await click(t.play, t.y)
  assert.equal((await snapshot(page)).playing, false)
  await click(t.speed, t.y)
  assert.equal((await snapshot(page)).speed, 1.5)
  await click(seek(0.15), t.y)
  await page.waitForFunction(() => e3aState().markers.find((m) => m.id === 'tram').x < 600)
  const before = train(await snapshot(page))
  await drag(seek(0.15), t.y, seek(0.35), t.y)
  await page.waitForFunction((x) => e3aState().markers.find((m) => m.id === 'tram').x > x + 300, before.x)
  const after = await snapshot(page)
  assert.ok(!after.scrubbing && Math.abs(after.time / after.duration - 0.35) < 0.01)
  const marker = train(after)
  assert.ok(marker.hit)
  await click(marker.x, marker.y)
  assert.equal((await snapshot(page)).selected, 'tram')
  await page.keyboard.press('Escape')

  // 保持同一时刻，转到街区背面。标牌仍投影在画面中，但被建筑遮挡。
  await drag(1050, 412, 525, 412)
  await page.waitForFunction(() => {
    const m = e3aState().markers.find((item) => item.id === 'tram')
    return !m.hit && m.x > 500 && m.x < 650 && m.y > 0
  })
  const behind = train(await snapshot(page))
  await click(behind.x, behind.y)
  assert.equal((await snapshot(page)).selected, null)

  // 关闭深度测试后，刚才的标牌应当可点。拆解面板会改变画布尺寸，要重新取坐标。
  await page.keyboard.press('d')
  await page.waitForFunction((h) => e3aState().height !== h, height)
  assert.equal(train(await snapshot(page)).hit, false, '展开面板后电车仍应被遮挡')
  const depth = page.locator('#inspector [data-key="depth"]')
  await depth.click()
  await page.waitForFunction(
    () => !e3aState().layers.depth && e3aState().markers.find((m) => m.id === 'tram').hit,
  )
  const overlay = train(await snapshot(page))
  const narrow = await input(page)
  await narrow.click(overlay.x, overlay.y)
  assert.equal((await snapshot(page)).selected, 'tram')
  await page.keyboard.press('Escape')
  await page.waitForFunction((h) => e3aState().layers.depth && e3aState().height === h, height)
  await page.keyboard.press('Escape')
  await click(t.play, t.y)
  await page.waitForFunction((time) => e3aState().time > time, after.time)
  console.log('通过  东京播放、拖动时间轴、电车跟随与建筑遮挡')
}

async function checkFox(page) {
  await page.keyboard.press('3')
  const first = await ready(page, 'fox', '狐狸图鉴', 4, 6)
  const { height } = first
  assert.equal(first.virtual, true)
  assert.deepEqual(first.visibleIndices, [0, 1, 2, 3])
  const { click, drag } = await input(page)
  await click(218, 350)
  await page.waitForFunction(() => e3aState().views === 5)
  const detail = await snapshot(page)
  assert.equal(detail.detail, 'Survey')
  assert.equal(detail.instances, 7)
  await click(870, height - 110)
  await drag(620, 330, 738, 330)
  const turned = await snapshot(page)
  assert.equal(turned.detail, 'Run')
  assert.ok(Math.abs(turned.yaw) > 0.5)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => e3aState().bindings === 6 && !e3aState().detail)

  await click(997, height - 108) // 36 个实例
  await page.mouse.wheel(0, 84)
  await page.waitForFunction(() => e3aState().scroll > 220)
  const scrolled = await snapshot(page)
  assert.equal(scrolled.instances, 36)
  assert.ok(scrolled.views > 1 && scrolled.views < 6, '离屏视图不应提交')
  await drag(458, 350, 222, 350)
  const dragged = await snapshot(page)
  assert.ok(dragged.scroll > scrolled.scroll + 150)
  assert.equal(dragged.detail, null, '拖动卡片不应触发点选')

  // 拖到列表末尾，确认复用的卡面、动画和详情都已切换到最后一项。
  await click(737, height - 108)
  await page.waitForFunction(() => e3aState().scroll === e3aState().maxScroll)
  const end = await snapshot(page)
  assert.deepEqual(end.visibleIndices, [32, 33, 34, 35])
  assert.ok(end.renderers <= 6, '滚动不应为全部 36 张卡片创建渲染器')
  await click(1150, 350)
  await page.waitForFunction(() => e3aState().selected === 35 && e3aState().detail === 'Run')
  await page.keyboard.press('Escape')
  await click(950, height - 108)
  const reduced = await snapshot(page)
  assert.deepEqual(reduced.visibleIndices, [8, 9, 10, 11])
  assert.equal(reduced.bindings, 12)
  assert.ok(reduced.renderers <= 6)
  await click(901, height - 108)
  assert.equal((await snapshot(page)).bindings, 6, '减少实例数量时应解除多余绑定')
  console.log('通过  图鉴虚拟滚动、卡片复用、实例增减、详情动作与旋转')
}

async function checkShoe(page) {
  await page.keyboard.press('4')
  const initial = await ready(page, 'shoe', '球鞋配色', 2, 2)
  const { width, height, poses } = initial
  const { click, drag, point } = await input(page)
  assert.deepEqual(initial.colors, ['Beach', 'Midnight'])
  await click(width / 4 + 124, height - 54)
  await click(width / 2 - 23, 44)
  const styled = await snapshot(page)
  assert.deepEqual(styled.colors, ['Street', 'Midnight'])
  assert.equal(styled.lighting, '日光')

  await drag(300, 300, 480, 330)
  await page.waitForFunction((yaw) => e3aState().poses[0].yaw > yaw + 0.5, poses[0].yaw)
  const linked = await snapshot(page)
  assert.deepEqual(linked.poses[0], linked.poses[1])
  await click(width / 2, height / 2)
  await drag(1060, 320, 920, 320)
  await page.waitForFunction(() => {
    const {
      poses: [a, b],
      linked,
    } = e3aState()
    return !linked && a.yaw - b.yaw > 0.5
  })
  // 分离视角后按住 A 跨到 B 滚动，只允许滚轮调整 B 的缩放。
  await page.mouse.move(...point(490, 240))
  await page.mouse.down()
  await page.mouse.move(...point(890, 280))
  await page.mouse.wheel(0, -50)
  await page.waitForFunction(() => e3aState().poses[1].zoom > 1.01)
  const yawB = (await snapshot(page)).poses[1].yaw
  await page.mouse.move(...point(910, 285))
  await page.mouse.up()
  await page.waitForFunction(() => e3aState().poses[1].zoom > 1.05)
  assert.ok(Math.abs((await snapshot(page)).poses[1].yaw - yawB) < 0.08, '拖动不应跨窗口改变旋转目标')
  await click(96, 44)
  await page.waitForFunction(() => e3aState().focus === 'A' && e3aState().views === 1)
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => e3aState().focus === null && e3aState().views === 2)
  console.log('通过  球鞋独立配色、灯光、视角同步与单窗切换')
}

async function checkAssembly(page) {
  const { nav } = await input(page)
  await nav(1036)
  const first = await ready(page, 'assembly', '机械装配台', 1, 1)
  assert.equal(first.panels, 79)
  assert.equal(first.labels, 32)
  assert.equal(first.components, 5)
  await page.waitForFunction((speed) => e3aState().values.speed !== speed, first.values.speed)
  assert.equal(first.playing, true)
  await page.keyboard.press('Escape')
  const { click, drag } = await input(page)
  const { timeline, duration } = first
  const seek = (time) =>
    click(timeline.start + ((timeline.end - timeline.start) * time) / duration, timeline.y)
  await click(342, 545)
  await click(1190, 418)
  const selected = await snapshot(page)
  assert.equal(selected.preset, 2)
  assert.equal(selected.selected, 2)

  await seek(2.68)
  const burst = await snapshot(page)
  assert.equal(burst.phase, 'burst')
  assert.ok(burst.spatial && burst.spread > 0 && !burst.playing)
  await seek(4.3)
  const spread = await snapshot(page)
  assert.equal(spread.phase, 'spread')
  assert.equal(spread.spread, 1)
  assert.ok(spread.componentBounds.width > 0)
  assert.notDeepEqual(spread.values, burst.values)
  // 停留期间所有可点击的图层应保持静止，文字和按钮底板可独立点选。
  await seek(5.2)
  const later = await snapshot(page)
  assert.deepEqual(later.targets, spread.targets)
  assert.deepEqual(later.instruments, spread.instruments, '读数变化不能改变文字与图表的位置')
  assert.deepEqual(later.componentBounds, spread.componentBounds)
  assert.notDeepEqual(later.values, spread.values)
  await seek(4.3)
  assert.deepEqual((await snapshot(page)).values, spread.values)
  const pick = async (key) => {
    const target = (await snapshot(page)).targets[key]
    assert.ok(target, key)
    const { x, y, width, height } = target
    await (await input(page)).click(x + width / 2, y + height / 2)
  }
  await pick('part1.title')
  await pick('mode.label0')
  const changed = await snapshot(page)
  assert.equal(changed.selected, 1)
  assert.equal(changed.preset, 0)
  await page.keyboard.press('d')
  const elements = page.locator('#inspector .elements')
  assert.equal(await elements.locator('details').count(), 12)
  assert.equal(await elements.locator('button').count(), first.panels)
  await elements.locator('summary').filter({ hasText: '转子转速' }).click()
  const active = elements.locator('details[open]')
  const rpm = active.getByRole('button', { name: 'RPM', exact: true })
  await rpm.click()
  assert.equal(await rpm.getAttribute('aria-pressed'), 'true')
  const readSpeed = async () => {
    const { values } = await snapshot(page)
    const name = values.speed.toLocaleString('en-US')
    await active.getByRole('button', { name, exact: true }).waitFor()
    return values.speed
  }
  assert.equal(await readSpeed(), changed.values.speed)
  await pick('mode.button2')
  assert.equal(await readSpeed(), spread.values.speed)
  await page.locator('#inspector [data-key="space"]').click()
  await page.waitForFunction(() => e3aState().targets['part2.icon'] === null)
  await page.keyboard.press('Escape')
  await page.waitForFunction((h) => e3aState().height === h && e3aState().layers.space, first.height)
  await pick('part2.icon')
  await drag(645, 326, 571, 335)
  assert.ok((await snapshot(page)).yaw < -0.1)
  await seek(7.1)
  assert.equal((await snapshot(page)).phase, 'return')

  // 跳到归位阶段末尾后恢复播放，等待界面真正切回 EUI。
  await seek(9.6)
  await click(timeline.play, timeline.y)
  await page.waitForFunction(() => e3aState().time === e3aState().duration)
  const final = await snapshot(page)
  assert.ok(!final.spatial && !final.playing && final.yaw === 0)
  assert.ok(final.live)
  await page.waitForFunction((v) => e3aState().values.speed !== v, final.values.speed)
  assert.equal(final.preset, selected.preset)
  assert.equal(final.selected, selected.selected)
  assert.deepEqual(final.unsupported, [])
  await click(timeline.play, timeline.y)
  await page.waitForFunction(() => e3aState().playing && e3aState().time > 0)
  await click(timeline.reset, timeline.y)
  const reset = await snapshot(page)
  assert.ok(!reset.playing && reset.time === 0 && !reset.spatial)
  assert.deepEqual(reset.values, selected.values)
  console.log('通过  机芯分解、EUI 纸片、动态仪表、组件清单、空间拾取、归位与重播')
}

async function run(page, url) {
  const failures = []
  page.on('pageerror', (error) => failures.push(error.stack || error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') failures.push(message.text())
  })
  page.on('response', (response) => {
    if (response.status() >= 400) failures.push(response.status() + ' ' + response.url())
  })
  page.on('requestfailed', (request) => {
    failures.push(request.failure()?.errorText + ' ' + request.url())
  })
  url.searchParams.set('qa', '1')
  url.hash = ''
  try {
    await page.goto(url.href)
    const canvas = await page.waitForSelector('.egret-player canvas')
    await checkRobot(page)
    await checkTokyo(page)
    await checkFox(page)
    await checkShoe(page)
    await checkAssembly(page)
    await page.keyboard.press('1')
    const reset = await ready(page, 'robot', '机器人剧场', 2, 2)
    assert.ok(!reset.paused && !reset.pinned && reset.speed === 1)
    assert.ok(
      await canvas.evaluate((node) => node === document.querySelector('canvas')),
      '切换示例应复用主画布',
    )
    await checkInspector(page)
    console.log('通过  拆解面板、图层、性能读数与源码展示')
    await checkObjectSources(page)
    console.log('通过  五个场景中全部对象的源码定位')
    assert.deepEqual(failures, [])
  } catch (error) {
    console.error('失败时的场景状态', await snapshot(page).catch(() => null), failures)
    throw error
  }
}

// 默认使用与 GitHub Pages 相同的项目子路径，开发时可用 E3A_URL 指向已有服务。
let server, browser
try {
  let address = process.env.E3A_URL
  if (!address) {
    assert.ok(existsSync(new URL('../dist/index.html', import.meta.url)), '请先运行 npm run build')
    server = await preview({
      root: fileURLToPath(new URL('../', import.meta.url)),
      base: '/egret-three-demo/',
      appType: 'mpa', // 缺失的静态资源必须产生 HTTP 404，不能回退到首页。
      preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false },
    })
    address = server.resolvedUrls.local[0]
  }
  browser = await chromium.launch({
    channel: process.env.BROWSER ?? 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  })
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport,
    deviceScaleFactor: 1.25,
  })
  page.setDefaultTimeout(timeout)
  await run(page, new URL(address))
  console.log('通过  切换回收、画布复用、页面与网络错误检查')
  await page.close()
  await checkRecovery(browser, address)
  await checkLanguage(browser, address)
} finally {
  try {
    await browser?.close()
  } finally {
    await server?.close()
  }
}
