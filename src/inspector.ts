import { language, t } from './lib/language'
import { msg } from './lib/messages'
import type { Adapter } from 'egret-three-adapter'
import type { Demo, Layers, Part } from './lib/demo'
import { navHeight, type Route } from './lib/nav'
import { sourceView } from './lib/source'
import template from './inspector.html?raw'
import './inspector.css'

interface PanelEvents {
  change(key: keyof Layers, value: boolean): void
  resized(open: boolean): void
}

const icons = {
  three: 'M12 2 22 7v10l-10 5-10-5V7z M2 7l10 5 10-5 M12 12v10',
  hud: 'M2 4h20v16H2z M2 9h20',
  space: 'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
  depth: 'M3 9V4h5 M16 4h5v5 M3 15v5h5 M16 20h5v-5 M8 12h8',
  borders: 'M3 4h3 M10 4h4 M18 4h3 M3 8v2 M3 14v2 M21 8v2 M21 14v2 M3 20h3 M10 20h4 M18 20h3',
  code: 'M7 7l-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16',
}
const switches = ['three', 'hud', 'space', 'depth', 'borders'] as const
const colors = { Three: 0x1677ff, EUI: 0xf36416, '3D UI': 0x7133ff }

function icon(key: keyof typeof icons) {
  return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" aria-hidden="true"><path d="${icons[key]}"/></svg>`
}

/** 调试面板使用独立的 HTML 区域，便于选择和复制代码，不占用场景的视口。 */
export function inspector(events: PanelEvents) {
  const el = document.querySelector<HTMLElement>('#inspector')!
  el.innerHTML = template
  const list = el.querySelector('.parts')!
  const description = el.querySelector('.description')!
  const toggles = el.querySelector('.switches')!
  const fields = el.querySelectorAll('dd')
  const tabs = el.querySelectorAll<HTMLButtonElement>('nav button')
  const structure = el.querySelector<HTMLElement>('.structure')!
  const source = el.querySelector<HTMLElement>('.source')!
  const sourcePanel = sourceView(source)
  let current: Route, demo: Demo | undefined
  let borders = false,
    hovered: Part | undefined,
    selected: Part | undefined
  let last = 0,
    samples = 0
  let lastDraw = ''
  const rows = new Map<Part, HTMLButtonElement>()

  function translate() {
    el.setAttribute('aria-label', t(msg.inspector))
    for (const node of el.querySelectorAll<HTMLElement>('[data-msg]')) {
      const key = node.dataset.msg as keyof typeof msg
      node.textContent = t(msg[key]) + (key === 'credits' ? ' ↗' : '')
    }
    for (const node of el.querySelectorAll<HTMLElement>('[data-aria]')) {
      node.setAttribute('aria-label', t(msg[node.dataset.aria as keyof typeof msg]))
    }
    el.querySelector<HTMLButtonElement>('.close')!.title = t(msg.closeInspector) + ' (Esc)'
    description.textContent = demo ? t(demo.description) : ''
    rows.forEach((button, part) => {
      const name = t(part.name)
      button.querySelector('span')!.textContent = name
      button.title = language === 'zh' ? '高亮' + name : 'Highlight ' + name
      const jump = button.nextElementSibling as HTMLButtonElement
      jump.title = language === 'zh' ? '查看' + name + '源码' : 'View source for ' + name
      jump.setAttribute('aria-label', jump.title)
    })
    sourcePanel.translate()
  }

  function clearSample() {
    last = samples = 0
    fields[0].textContent = fields[1].textContent = '—'
  }
  document.addEventListener('visibilitychange', clearSample)

  function tab(code: boolean, part = selected) {
    clearSample()
    structure.hidden = code
    source.hidden = !code
    tabs[0].setAttribute('aria-pressed', String(!code))
    tabs[1].setAttribute('aria-pressed', String(code))
    hovered = undefined
    if (code) sourcePanel.load(current, part?.source)
    events.resized(!el.hidden)
  }
  tabs[0].onclick = () => {
    if (structure.hidden) tab(false)
  }
  tabs[1].onclick = () => {
    if (source.hidden) tab(true)
  }

  function toggle() {
    el.hidden = !el.hidden
    if (el.hidden) {
      // 关闭检查器时复原显示，保留各场景内的动作和视角。
      selected = hovered = undefined
      borders = false
      for (const button of toggles.querySelectorAll('button')) {
        const show = button.dataset.key !== 'borders'
        if (button.getAttribute('aria-checked') !== String(show)) button.click()
      }
      rows.forEach((button) => button.setAttribute('aria-pressed', 'false'))
      tabs.forEach((button) => button.blur())
    }
    tab(false)
  }
  el.querySelector<HTMLButtonElement>('.close')!.onclick = toggle

  function reset(route: Route, next: Demo | undefined, layers: Layers) {
    // 源码不依赖 GLB。切换路由时立即更新，避免加载过程中显示上一页的文件。
    if (!source.hidden && current !== route) sourcePanel.load(route)
    current = route
    selected = hovered = undefined
    demo = next
    last = samples = 0
    fields.forEach((field) => {
      field.textContent = '—'
    })
    list.replaceChildren()
    description.textContent = ''
    structure.scrollTop = 0
    rows.clear()
    toggles.replaceChildren()
    if (!demo) return
    const space = demo.parts.some((part) => part.kind === '3D UI')
    for (const key of switches) {
      if (!space && (key === 'space' || key === 'depth')) continue
      const button = document.createElement('button')
      button.setAttribute('role', 'switch')
      button.dataset.key = key
      button.setAttribute('aria-checked', String(key === 'borders' ? borders : layers[key]))
      button.innerHTML = icon(key) + `<span data-msg="${key}"></span><i></i>`
      button.onclick = () => {
        const value = button.getAttribute('aria-checked') !== 'true'
        button.setAttribute('aria-checked', String(value))
        if (key === 'borders') borders = value
        else events.change(key, value)
      }
      toggles.append(button)
    }
    for (const part of demo.parts) {
      const button = document.createElement('button')
      button.innerHTML = icon(part.kind === 'Three' ? 'three' : part.kind === 'EUI' ? 'hud' : 'space')
      const api = document.createElement('small')
      api.textContent = part.api
      button.append(document.createElement('span'), api)
      button.setAttribute('aria-pressed', 'false')
      button.onmouseenter = () => {
        hovered = part
      }
      button.onmouseleave = () => {
        hovered = undefined
      }
      button.onclick = () => {
        selected = selected === part ? undefined : part
        hovered = undefined
        rows.forEach((item, node) => item.setAttribute('aria-pressed', String(selected === node)))
      }
      rows.set(part, button)
      const jump = document.createElement('button')
      jump.className = 'open-source'
      jump.innerHTML = icon('code')
      jump.onclick = () => tab(true, part)
      const row = document.createElement('div')
      row.append(button, jump)
      list.append(row)
    }
    translate()
  }

  function sample(now: number, adapter: Adapter, shape: egret.Shape, width: number, height: number) {
    if (!demo || el.hidden || structure.hidden) {
      if (lastDraw) shape.graphics.clear()
      lastDraw = ''
      return
    }
    // onFrame 位于本帧视图遍历之前，读取的是上一帧所有 pass 的累计值。
    const views = adapter.getActiveViews()
    const { calls, triangles } = adapter.renderer.info.render
    if (!last || now - last >= 0.5) {
      const elapsed = now - last
      const values = [
        last ? (samples / elapsed).toFixed(1) : '—',
        last ? ((elapsed * 1000) / samples).toFixed(1) + ' ms' : '—',
        calls,
        triangles.toLocaleString('en-US'),
        views.length,
        demo.instances(),
      ]
      values.forEach((v, i) => {
        fields[i].textContent = String(v)
      })
      last = now
      samples = 0
    }
    samples++
    rows.forEach((button, part) => {
      const hidden = !part.bounds()
      if (button.disabled !== hidden) button.disabled = hidden
    })

    const rects: number[][] = []
    if (borders) {
      const canvas = adapter.renderer.domElement
      const xScale = width / canvas.width
      const yScale = (height + navHeight) / canvas.height
      for (const { viewport: v } of views)
        rects.push([v.x * xScale, v.y * yScale, v.width * xScale, v.height * yScale, 0x02e3c0])
    }
    const part = hovered ?? selected
    const bounds = part?.bounds()
    if (part && bounds)
      rects.push([bounds.x, bounds.y + navHeight, bounds.width, bounds.height, colors[part.kind]])
    const key = rects.join()
    if (lastDraw === key) return
    lastDraw = key
    const g = shape.graphics
    g.clear()
    for (const [x, y, w, h, color] of rects) {
      const x0 = Math.max(x, 0),
        y0 = Math.max(y, navHeight)
      const bw = Math.min(width, x + w) - x0,
        bh = Math.min(height + navHeight, y + h) - y0
      if (bw <= 4 || bh <= 4) continue
      g.lineStyle(3, color)
      g.beginFill(color, 0.08)
      g.drawRect(x0 + 2, y0 + 2, bw - 4, bh - 4)
      g.endFill()
    }
  }
  return {
    get open() {
      return !el.hidden
    },
    toggle,
    translate,
    reset,
    sample,
  }
}
