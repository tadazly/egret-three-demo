import { MathUtils } from 'three'
import type { Layers, Mount, Point } from '../../lib/demo'
import { msg } from '../../lib/messages'
import { drawConsole, drawing } from './console'
import { createView, spatial } from './stage'
import { cues, phaseAt } from './motion'
import { timeline, track } from './timeline'
import { group } from '../../lib/ui'

export const mount: Mount = async (ctx) => {
  const view = createView(ctx)
  const board = await drawConsole(ctx)
  ctx.signal.throwIfAborted()
  const rig = spatial(ctx, view, board)
  const controls = group(ctx.root, 0, 0, drawing.w, drawing.h)
  const rail = timeline(controls, board.tiles.length)
  let layers: Layers = { three: true, depth: true, space: true, hud: true }
  let time = 0,
    yaw = 0,
    pitch = 0,
    scale = 1
  let playing = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let scrubbing = false

  function render() {
    rig.render(time, layers, yaw, pitch)
    rail.root.visible = layers.hud
    rail.update(time, playing)
  }
  const local = (p: Point) => ({ x: (p.x - controls.x) / scale, y: (p.y - controls.y) / scale })
  const rect = (x: number, y: number, width: number, height: number) => ({
    x: controls.x + x * scale,
    y: controls.y + y * scale,
    width: width * scale,
    height: height * scale,
  })
  function choice(p: Point) {
    if (phaseAt(time) !== 'flat') return rig.hit(p)
    if (!layers.hud) return
    const q = local(p)
    for (const { id, root } of board.tiles) {
      const x = q.x - root.x,
        y = q.y - root.y
      if (x >= 0 && x <= root.width && y >= 0 && y <= root.height) {
        const value = board.action(id, { x, y })
        if (value) return value
      }
    }
  }

  // #region 用时间轴控制分解动画
  function seek(value: number) {
    time = MathUtils.clamp(value, 0, cues.end)
    if (time >= cues.end) playing = false
    if (phaseAt(time) === 'flat') yaw = pitch = 0
    render()
  }
  function reset() {
    playing = false
    seek(0)
  }
  function play() {
    if (time >= cues.end) seek(0)
    playing = !playing
    render()
  }
  function scrub(start: Point) {
    playing = false
    scrubbing = true
    const move = (p: Point) => seek(rail.seek(local(p)))
    move(start)
    return {
      move,
      end(p: Point, cancelled: boolean) {
        if (!cancelled) move(p)
        scrubbing = false
      },
    }
  }
  // #endregion

  return {
    description: msg.assemblyInfo,
    layout(w, h) {
      scale = Math.min(w / drawing.w, h / drawing.h)
      for (const root of [board.root, controls]) {
        root.x = (w - drawing.w * scale) / 2
        root.y = (h - drawing.h * scale) / 2
        root.scaleX = root.scaleY = scale
      }
      view.layout(w, h, scale)
      render()
    },
    layers(next) {
      layers = next
      render()
    },
    frame(dt) {
      if (playing && !document.hidden) seek(time + dt)
    },
    hover(p) {
      const q = local(p)
      rail.hover(q)
      rail.update(time, playing)
      const action = rail.locate(q)
      if (action) return action === 'rail' ? 'default' : action === 'seek' ? 'ew-resize' : 'pointer'
      if (choice(p)) return 'pointer'
      if (phaseAt(time) === 'spread' && layers.three) return 'grab'
    },
    pointer(p) {
      const action = rail.locate(local(p))
      if (action === 'seek') return scrub(p)
      if (action) {
        return {
          end(q, cancelled) {
            if (cancelled || rail.locate(local(q)) !== action) return
            if (action === 'play') play()
            if (action === 'reset') reset()
          },
        }
      }
      const value = choice(p)
      if (value) {
        return {
          end(q, cancelled) {
            if (cancelled || Math.hypot(q.x - p.x, q.y - p.y) > 8) return
            board.choose(value)
            render()
          },
        }
      }
      if (phaseAt(time) !== 'spread' || !layers.three) return
      const fromYaw = yaw,
        fromPitch = pitch
      return {
        move(q) {
          playing = false
          yaw = MathUtils.clamp(fromYaw + (q.x - p.x) * 0.004, -0.55, 0.55)
          pitch = MathUtils.clamp(fromPitch + (q.y - p.y) * 0.004, -0.35, 0.35)
          render()
        },
      }
    },
    escape: reset,
    translate() {
      board.update()
      render()
    },
    instances: () => 1,
    state: () => ({
      ...board.state(),
      ...rig.state(),
      phase: phaseAt(time),
      time,
      playing,
      scrubbing,
      yaw,
      pitch,
      duration: cues.end,
      timeline: {
        y: controls.y + (track.y + track.h / 2) * scale,
        play: controls.x + (track.x + 82) * scale,
        reset: controls.x + (track.x + 945) * scale,
        start: controls.x + (track.x + track.start) * scale,
        end: controls.x + (track.x + track.start + track.length) * scale,
      },
    }),
    parts: [
      {
        name: msg.instruments,
        kind: 'EUI',
        api: 'eui.Group',
        source: { file: 'console.ts', section: '组合 EUI 仪表与控件' },
        bounds: () => rig.bounds('speed'),
      },
      {
        name: msg.plane,
        kind: '3D UI',
        api: 'createCanvas()',
        source: { file: 'stage.ts', section: '将屏幕组件映射到 3D 空间' },
        bounds: () => rig.bounds('part0'),
      },
      {
        name: msg.shaft,
        kind: 'Three',
        api: 'BufferGeometry',
        source: { file: 'hardware.ts', section: '沿轴向分离涡轮组件' },
        bounds: () => rig.bounds('rotor'),
      },
      {
        name: msg.blast,
        kind: 'Three',
        api: 'ShaderMaterial',
        source: { file: 'burst.ts', section: '绘制爆开瞬间的冲击波与火花' },
        bounds: () => (layers.three ? rect(458, 79, 524, 524) : null),
      },
      {
        name: msg.reassemble,
        kind: '3D UI',
        api: 'Object3D',
        source: { file: 'motion.ts', section: '按顺序将面板送回原位' },
        bounds: () => rig.bounds('mode'),
      },
      {
        name: msg.timeline,
        kind: 'EUI',
        api: 'pointer()',
        source: { file: 'index.ts', section: '用时间轴控制分解动画' },
        bounds: () => (layers.hud ? rect(track.x, track.y, track.w, track.h) : null),
      },
    ],
  }
}
