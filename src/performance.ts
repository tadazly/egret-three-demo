import type { Adapter } from 'egret-three-adapter'
import type { Demo } from './lib/demo'
import type { Route } from './lib/nav'
import { FrameTimes } from './lib/frame-times'
import template from './performance.html?raw'
import './performance.css'

/** 与拆解面板共用一个开关。切换面板和语言时保留采样窗口。 */
export function performanceOverlay(toggle: HTMLButtonElement) {
  const el = document.querySelector<HTMLElement>('#performance')!
  el.innerHTML = template
  const fields = new Map(
    Array.from(el.querySelectorAll<HTMLElement>('[data-value]'), (node) => [node.dataset.value!, node]),
  )
  const trend = el.querySelector<SVGPathElement>('.trend path')!
  const guide = el.querySelector<SVGLineElement>('.trend line')!
  const times = new FrameTimes()
  let enabled = true
  let mounted = false
  let starting = false

  function clear() {
    times.reset()
    fields.forEach((node, key) => {
      node.textContent = key === 'count' ? '0' : '—'
    })
    trend.removeAttribute('d')
  }
  document.addEventListener('visibilitychange', clear)

  function show(value: boolean) {
    enabled = value
    toggle.setAttribute('aria-checked', String(enabled))
    el.hidden = !enabled || !mounted
    clear()
  }
  toggle.onclick = () => show(!enabled)
  el.querySelector('button')!.onclick = () => show(false)

  function plot(values: Float64Array) {
    // 虚线对应 60 FPS 的帧间隔。纵轴随最大值扩展，保留长帧的峰值。
    const target = 1000 / 60
    const scale = 26 / Math.max(target * 2, ...values)
    const y = (ms: number) => (27 - ms * scale).toFixed(1)
    guide.setAttribute('y1', y(target))
    guide.setAttribute('y2', y(target))
    let path = ''
    const step = 150 / Math.max(1, values.length - 1)
    values.forEach((value, i) => {
      path += (i ? 'L' : 'M') + (i * step).toFixed(1) + ' ' + y(value)
    })
    trend.setAttribute('d', path)
  }

  return {
    el,
    reset(route: Route, ready: boolean) {
      mounted = ready
      starting = ready
      el.dataset.route = route
      show(enabled)
    },
    sample(now: number, adapter: Adapter, demo: Demo) {
      // 第一帧包含着色器编译和纹理上传，从第一帧绘制完成后开始测量。
      if (starting) {
        starting = false
        return
      }
      if (el.hidden || document.hidden) return
      const frame = times.sample(now)
      if (!frame) return
      // onFrame 在本帧渲染之前触发，此时读到的是上一帧所有渲染步骤的累计值。
      const { calls, triangles } = adapter.renderer.info.render
      const data = {
        fps: frame.fps.toFixed(1),
        count: frame.intervals.length,
        mean: frame.mean.toFixed(1),
        p95: frame.p95?.toFixed(1) ?? '—',
        p99: frame.p99?.toFixed(1) ?? '—',
        calls,
        triangles: triangles.toLocaleString('en-US'),
        views: adapter.getActiveViews().length,
        instances: demo.instances(),
      }
      for (const [key, value] of Object.entries(data)) {
        const node = fields.get(key)!
        if (node.textContent !== String(value)) node.textContent = String(value)
      }
      plot(frame.intervals)
    },
  }
}
