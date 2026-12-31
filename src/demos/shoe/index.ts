import { msg } from '../../lib/messages'
import { t } from '../../lib/language'
import { MathUtils } from 'three'
import type { Mount, Point } from '../../lib/demo'
import { blue, box, group, ink, label } from '../../lib/ui'
import { finishes, initialView, lighting, loadShoe, studio } from './studio'

type Control = Point & { w: number; h: number; hint: string; run(): void }
const white = 0xffffff
const sides = ['A', 'B']

/** 操作图标用 Egret 路径绘制，保持对齐，不依赖图标字体。 */
function icon(
  parent: eui.Group,
  x: number,
  y: number,
  type: 'link' | 'unlink' | 'full' | 'dual' | 'reset',
  color: number,
) {
  const shape = new egret.Shape()
  shape.x = x
  shape.y = y
  parent.addChild(shape)
  const g = shape.graphics
  g.lineStyle(2.3, color)
  if (type === 'link' || type === 'unlink') {
    shape.rotation = -43
    for (const s of [-1, 1]) {
      g.moveTo(s * 2, -5)
      g.lineTo(s * 7, -5)
      g.curveTo(s * 12, -5, s * 12, 0)
      g.curveTo(s * 12, 5, s * 7, 5)
      g.lineTo(s * 2, 5)
    }
    if (type === 'link') {
      g.moveTo(-5, 0)
      g.lineTo(5, 0)
    } else {
      g.moveTo(0, -11)
      g.lineTo(0, 11)
    }
  } else if (type === 'reset') {
    g.moveTo(-8, -8)
    g.lineTo(-8, -2)
    g.lineTo(-2, -2)
    g.moveTo(-8, -2)
    g.curveTo(-6, -8, 0, -8)
    g.curveTo(8, -8, 8, 0)
    g.curveTo(8, 8, 0, 8)
    g.curveTo(-5, 8, -7, 4)
  } else {
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        const outer = type === 'full' ? 8 : 3
        const inner = 11 - outer
        g.moveTo(a * outer, b * inner)
        g.lineTo(a * outer, b * outer)
        g.lineTo(a * inner, b * outer)
      }
  }
}

export const mount: Mount = async (ctx) => {
  const shoe = await loadShoe(ctx)
  const paper = group(ctx.root)
  const views = [studio(ctx, shoe, 0), studio(ctx, shoe, 1)]
  const hud = group(ctx.root)
  const controls: Control[] = []
  const hint = group(ctx.root)
  let width = 0,
    height = 0,
    light = 0
  let focus: number | null = null
  let linked = true,
    show3D = true,
    active = 0
  let over: Control | undefined
  const sideAt = (p: Point) => focus ?? (p.x < width / 2 ? 0 : 1)
  const toolbarX = () => (focus === null ? width / 2 - 145 : width - 318)
  const hit = (p: Point) =>
    hud.visible
      ? controls.find((c) => Math.abs(p.x - c.x) <= c.w / 2 && Math.abs(p.y - c.y) <= c.h / 2)
      : undefined

  function displayHint(button?: Control) {
    if (button === over) return
    over = button
    hint.removeChildren()
    if (!button) return
    if (!button.hint) {
      hint.x = button.x - button.w / 2
      hint.y = button.y - 18
      box(hint, 0, 0, button.w, 36, blue, 18, 0.11)
      return
    }
    const w = Math.max(button.hint.length * (/[a-z]/i.test(button.hint) ? 8 : 15) + 24, 90)
    hint.x = MathUtils.clamp(button.x - w / 2, 8, width - w - 8)
    hint.y = button.y > height - 100 ? button.y - 66 : button.y + 36
    box(hint, 0, 0, w, 32, ink, 9, 0.93)
    label(hint, button.hint, 0, 0, w, 32, 14, white)
  }

  function sideControls(i: number) {
    const { x, width: w } = views[i].anchor
    const index = views[i].finish
    const edge = focus === null && i === 1 ? -1 : 1
    const badgeX = edge === 1 ? x + 46 : x + w - 46
    const expandX = badgeX + edge * 50
    box(hud, badgeX - 18, 26, 36, 36, white, 18, 0.9)
    label(hud, sides[i], badgeX - 18, 26, 36, 36, 19, ink, true)
    icon(hud, expandX, 44, focus === null ? 'full' : 'dual', white)
    controls.push({
      x: expandX,
      y: 44,
      w: 46,
      h: 46,
      hint: t(focus === null ? msg.single : msg.compare),
      run() {
        focus = focus === null ? i : null
        draw()
      },
    })

    const y = height - 54
    const start = focus === null ? x + w / 2 - 146 : toolbarX()
    box(hud, start, y - 20, 122, 40, white, 20, 0.94)
    label(hud, finishes[index].name, start, y - 20, 122, 40, 20, ink, true)
    finishes.forEach((finish, j) => {
      const cx = start + 162 + j * 54
      if (j === index) box(hud, cx - 21, y - 21, 42, 42, ink, 21)
      box(hud, cx - 18.5, y - 18.5, 37, 37, white, 18.5, j === index ? 1 : 0.8)
      box(hud, cx - 16, y - 16, 32, 32, finish.swatch, 16)
      controls.push({
        x: cx,
        y,
        w: 48,
        h: 48,
        hint: finish.name,
        run() {
          views[i].recolor(j)
          draw()
        },
      })
    })
  }

  function toolbar() {
    const center = width / 2
    if (focus === null) {
      const y = height / 2
      box(hud, center - 1, 0, 2, height, white, 0, 0.6)
      box(hud, center - 26, y - 23, 52, 52, ink, 26, 0.13)
      box(hud, center - 26, y - 26, 52, 52, linked ? white : ink, 26, 0.98)
      icon(hud, center, y, linked ? 'link' : 'unlink', linked ? ink : white)
      controls.push({
        x: center,
        y,
        w: 58,
        h: 58,
        hint: t(linked ? msg.unlink : msg.link),
        run() {
          linked = !linked
          if (linked) Object.assign(views[1 - active].target, views[active].target)
          draw()
        },
      })
    }
    const start = toolbarX()
    box(hud, start, 21, 290, 46, white, 23, 0.94)
    lighting.forEach(({ name }, j) => {
      const x = start + 5 + j * 78
      if (light === j) box(hud, x, 26, 78, 36, ink, 18)
      label(hud, t(name), x, 26, 78, 36, 16, j === light ? white : ink, true)
      controls.push({
        x: x + 39,
        y: 44,
        w: 78,
        h: 42,
        hint: '',
        run() {
          light = j
          views.forEach((view) => view.illuminate(j))
          draw()
        },
      })
    })
    box(hud, start + 242, 35, 1, 18, ink, 0, 0.23)
    icon(hud, start + 265, 44, 'reset', ink)
    controls.push({
      x: start + 265,
      y: 44,
      w: 44,
      h: 44,
      hint: t(msg.resetView),
      run() {
        views.forEach((view, i) => {
          if (linked || focus === null || focus === i) Object.assign(view.target, initialView)
        })
      },
    })
  }

  // #region 单窗与双窗布局
  function draw() {
    if (!width || !height) return
    controls.length = 0
    displayHint()
    hud.removeChildren()
    paper.removeChildren()
    views.forEach((view, i) => {
      const { anchor } = view
      const visible = focus === null || focus === i
      anchor.visible = visible && show3D
      if (!visible) return
      anchor.x = focus === null ? (width * i) / 2 : 0
      anchor.width = focus === null ? width / 2 : width
      anchor.height = height
      if (!show3D && hud.visible)
        box(paper, anchor.x, 0, anchor.width, height, finishes[view.finish].sky)
      sideControls(i)
    })
    toolbar()
  }
  // #endregion

  for (const view of views) {
    view.recolor(view.finish)
    view.illuminate(light)
  }
  return {
    description: msg.shoeInfo,
    translate: draw,
    layout(w, h) {
      width = w
      height = h
      draw()
    },
    frame(dt) {
      views.forEach((view) => view.frame(dt))
    },
    layers(value) {
      show3D = value.three
      hud.visible = value.hud
      draw()
    },
    hover(p) {
      const button = hit(p)
      displayHint(button)
      if (button) return 'pointer'
      if (show3D) return 'grab'
    },
    // #region 同步旋转和缩放
    pointer(p) {
      displayHint()
      const button = hit(p)
      if (button)
        return {
          end(q, cancelled) {
            if (!cancelled && hit(q) === button) button.run()
          },
        }
      if (!show3D) return
      // 视角独立时，跨窗口拖动仍操作按下时的窗口，滚轮操作指针所在的窗口。
      const side = sideAt(p)
      active = side
      const { yaw, pitch } = views[side].target
      return {
        move(q) {
          active = side
          const target = views[side].target
          target.yaw = yaw + (q.x - p.x) * 0.008
          target.pitch = MathUtils.clamp(pitch + (q.y - p.y) * 0.007, -1.24, 1.24)
          if (linked) Object.assign(views[1 - side].target, target)
        },
      }
    },
    wheel(p, dy) {
      if (hit(p) || !show3D) return
      active = sideAt(p)
      const target = views[active].target
      target.zoom = MathUtils.clamp(target.zoom * Math.exp(-dy * 0.0013), 0.65, 1.8)
      if (linked) Object.assign(views[1 - active].target, target)
    },
    // #endregion
    escape() {
      focus = null
      draw()
    },
    parts: [
      ...views.map(({ anchor }, i) => ({
        name: i === 0 ? msg.shoeA : msg.shoeB,
        kind: 'Three' as const,
        api: 'bind()',
        source: { file: 'studio.ts', section: '视图绑定与相机适配' as const },
        bounds: () => (anchor.visible ? { x: anchor.x, y: 0, width: anchor.width, height } : null),
      })),
      {
        name: msg.variants,
        kind: 'EUI',
        api: 'KHR_materials_variants',
        source: { file: 'studio.ts', section: '读取 KHR_materials_variants 材质映射' },
        bounds: () =>
          hud.visible
            ? {
                x: focus === null ? 0 : toolbarX(),
                y: height - 87,
                width: focus === null ? width : 290,
                height: 66,
              }
            : null,
      },
      {
        name: msg.lights,
        kind: 'EUI',
        api: 'illuminate()',
        source: { file: 'studio.ts', section: '切换灯光预设' },
        bounds: () => (hud.visible ? { x: toolbarX(), y: 21, width: 290, height: 46 } : null),
      },
      {
        name: msg.linked,
        kind: 'EUI',
        api: 'Object.assign()',
        source: { file: 'index.ts', section: '同步旋转和缩放' },
        bounds: () =>
          hud.visible && focus === null
            ? { x: width / 2 - 30, y: height / 2 - 30, width: 60, height: 60 }
            : null,
      },
    ],
    instances: () => views.length,
    state: () => ({
      colors: views.map((view) => finishes[view.finish].name),
      lighting: t(lighting[light].name),
      linked,
      focus: focus === null ? null : sides[focus],
      poses: views.map(({ pose }) => ({ ...pose })),
    }),
  }
}
