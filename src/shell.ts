import type { Adapter } from 'egret-three-adapter'
import type { Demo, Gesture, Layers, Mount, Point } from './lib/demo'
import { navigation, navHeight, routes, titles, type Route } from './lib/nav'
import { group } from './lib/ui'
import { createSession } from './lib/session'
import { inspector } from './inspector'
import { onLanguageChange, t } from './lib/language'
import { msg } from './lib/messages'
import { sceneStatus, showStatus } from './lib/status'

const demos = import.meta.glob<{ mount: Mount }>('./demos/*/index.ts')
const defaults = (): Layers => ({ three: true, hud: true, space: true, depth: true })

export function start(adapter: Adapter, host: egret.DisplayObjectContainer) {
  const stage = host.stage
  const canvas = adapter.renderer.domElement
  adapter.renderer.setClearColor(0xf1f5fd)
  const info = adapter.renderer.info
  info.autoReset = false
  const content = group(host, 0, navHeight)
  const outlines = new egret.Shape()
  host.addChild(outlines)
  let active: Route
  let session: ReturnType<typeof createSession> | undefined
  let demo: Demo | undefined
  let layers = defaults()
  let gesture: Gesture | undefined
  let pointerId = -1
  let lastPoint: Point = { x: 0, y: 0 }
  let lastTime = 0
  let width = stage.stageWidth,
    height = stage.stageHeight - navHeight
  const nav = navigation(host, () => panel.toggle())
  const panel = inspector({
    change(key, value) {
      layers[key] = value
      demo?.layers(layers)
    },
    resized(open) {
      nav.update(active, open)
      egret.updateAllScreens()
    },
  })
  function layout() {
    if (width !== stage.stageWidth || height !== stage.stageHeight - navHeight) cancelGesture()
    width = stage.stageWidth
    height = stage.stageHeight - navHeight
    content.width = width
    content.height = height
    if (session) {
      session.ctx.root.width = width
      session.ctx.root.height = height
    }
    demo?.layout(width, height)
  }
  stage.addEventListener(egret.Event.RESIZE, layout, stage)
  new ResizeObserver(() => egret.updateAllScreens()).observe(document.querySelector('#app')!)

  function cancelGesture() {
    gesture?.end?.(lastPoint, true)
    gesture = undefined
    if (pointerId !== -1 && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
    pointerId = -1
  }
  const toPoint = (e: MouseEvent): Point => {
    const rect = canvas.getBoundingClientRect()
    return {
      x: ((e.clientX - rect.left) * width) / rect.width,
      y: ((e.clientY - rect.top) * stage.stageHeight) / rect.height - navHeight,
    }
  }
  // Egret WebPlayer 会把任意鼠标键转换为 TOUCH_TAP。只将主键传给舞台。
  const primaryOnly = (e: MouseEvent) => {
    if (e.button !== 0) e.stopImmediatePropagation()
  }
  canvas.addEventListener('mousedown', primaryOnly, true)
  canvas.addEventListener('mouseup', primaryOnly, true)
  window.addEventListener('blur', cancelGesture)
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary || !demo) return
    const p = toPoint(e)
    if (p.y < 0) return
    lastPoint = p
    gesture = demo.pointer?.(p) || undefined
    if (gesture) {
      canvas.setPointerCapture(e.pointerId)
      pointerId = e.pointerId
    }
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!e.isPrimary) return
    const p = (lastPoint = toPoint(e))
    if (gesture) {
      gesture.move?.(p)
      return
    }
    const cursor = nav.hover({ x: p.x, y: p.y + navHeight })
    const local = demo?.hover?.(p)
    canvas.style.cursor = p.y < 0 ? cursor : local || 'default'
  })
  canvas.addEventListener('pointerleave', () => {
    nav.hover()
    demo?.hover?.({ x: -1, y: -1 })
  })
  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerId !== pointerId) return
    gesture?.end?.(toPoint(e), false)
    gesture = undefined
    pointerId = -1
  })
  canvas.addEventListener('lostpointercapture', (e) => {
    if (e.pointerId === pointerId) cancelGesture()
  })
  canvas.addEventListener('pointercancel', (e) => {
    if (e.pointerId === pointerId) cancelGesture()
  })
  canvas.addEventListener(
    'wheel',
    (e) => {
      const p = toPoint(e)
      if (p.y < 0 || !demo?.wheel) return
      e.preventDefault()
      const delta = active === 'fox' && Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      demo.wheel(p, delta * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? height : 1))
    },
    { passive: false },
  )

  async function load() {
    if (adapter.stats.suspended) return
    cancelGesture()
    const key = location.hash.substring(1) as Route
    active = routes.includes(key) ? key : 'robot'
    document.title = t(titles[active]) + ' · E3A'
    session?.dispose()
    demo = undefined
    layers = defaults()
    nav.update(active, panel.open)
    panel.reset(active, undefined, layers)
    const current = (session = createSession(content, adapter))
    layout()
    sceneStatus(active)
    try {
      const module = await demos['./demos/' + active + '/index.ts']()
      if (current.ctx.signal.aborted) return
      const result = await module.mount(current.ctx)
      if (current.ctx.signal.aborted) return
      demo = result
      layout()
      demo.layers(layers)
      panel.reset(active, demo, layers)
      showStatus(null)
    } catch (error) {
      if (current.ctx.signal.aborted) return
      current.dispose()
      demo = undefined
      console.error(error)
      sceneStatus(active, load)
    }
  }
  canvas.addEventListener('webglcontextlost', () => {
    // 中止尚未完成的加载，避免它覆盖丢失上下文的提示与重试按钮。
    cancelGesture()
    demo = undefined
    session?.dispose()
    session = undefined
    panel.reset(active, undefined, layers)
  })
  window.addEventListener('hashchange', load)
  window.addEventListener('keydown', (e) => {
    if (adapter.stats.suspended || e.altKey || e.metaKey || e.ctrlKey || e.repeat) return
    if (e.target instanceof HTMLSelectElement && e.key !== 'Escape') return
    if (e.key === 'Escape') {
      if (panel.open) panel.toggle()
      else demo?.escape?.()
    } else if (e.code === 'KeyD') panel.toggle()
    else if (/^[1-9]$/.test(e.key) && Number(e.key) <= routes.length)
      location.hash = routes[Number(e.key) - 1]
  })

  // 只在显式请求时提供只读快照。验收使用真实指针操作。
  if (new URLSearchParams(location.search).has('qa')) {
    Object.assign(window, {
      e3aState: () => ({
        route: active,
        ready: !!demo,
        width,
        height,
        navHeight,
        layers: { ...layers },
        views: adapter.getActiveViews().length,
        bindings: adapter.stats.views,
        instances: demo?.instances(),
        unsupported: adapter.stats.unsupported,
        memory: { ...info.memory, programs: info.programs?.length },
        ...demo?.state(),
      }),
    })
  }

  adapter.onFrame((_stage, now) => {
    const dt = lastTime ? Math.min(0.1, now - lastTime) : 0
    lastTime = now
    panel.sample(now, adapter, outlines, width, height)
    info.reset()
    demo?.frame?.(dt, now)
  })
  void load()
  onLanguageChange(() => {
    canvas.setAttribute('aria-label', t(msg.canvasLabel))
    document.title = t(titles[active]) + ' · E3A'
    nav.update(active, panel.open)
    demo?.translate()
    panel.translate()
  })
}
