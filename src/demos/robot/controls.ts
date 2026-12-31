import { msg } from '../../lib/messages'
import { t } from '../../lib/language'
import { blue, box, group, ink, label, polygon, stroke } from '../../lib/ui'
import type { Point } from '../../lib/demo'
import { moves } from './stage'

export type Action =
  | 'pin'
  | 'pause'
  | 'speed0'
  | 'speed1'
  | 'speed2'
  | 'next'
  | 'prev'
  | 'show'
  | 'close'
  | 'play'
  | 'reset'

export const speeds = [0.5, 1, 1.5]
const yellow = 0xffcf32

function play(parent: eui.Group, x: number, y: number, size: number, color: number) {
  polygon(parent, [x, y - size, x + size * 1.55, y, x, y + size], color)
}

function chevron(parent: eui.Group, x: number, y: number, d: number) {
  stroke(parent, [x - d * 4, y - 8, x + d * 4, y, x - d * 4, y + 8], ink, 3)
}

/** 作为空间画布或直接作为 HUD 显示的同一棵 EUI 子树。 */
export function makeConsole(parent: eui.Group) {
  const root = group(parent, 0, 0, 320, 204)
  box(root, 0, 0, 320, 204, 0x102448, 15)
  const heading = label(root, t(msg.stageControls), 20, 4, 212, 54, 24, 0xffffff, true, 'left')
  const pin = group(root, 278, 30, 24, 24)
  const pinHalo = box(pin, -18, -18, 36, 36, 0x3767ac, 18)
  polygon(
    pin,
    [-8, -10, 8, -10, 8, -7, 6, -7, 6, 1, 10, 4, 10, 6, -10, 6, -10, 4, -6, 1, -6, -7, -8, -7],
    0xffffff,
  )
  stroke(pin, [0, 4, 0, 13], 0xffffff, 2.6)
  box(root, 19, 57, 282, 1, 0x3b4b72)
  const options = speeds.map((speed, i) => {
    const tab = group(root, 18 + i * 98, 71, 88, 49)
    box(tab, 0, 0, 88, 49, 0x1b3258, 11, 1, 0x6481a2, 1.5)
    const active = box(tab, 0, 0, 88, 49, yellow, 11)
    const text = label(tab, speed + '×', 0, 0, 88, 49, 22, ink, true)
    return { active, text }
  })
  const button = box(root, 18, 136, 284, 51, 0x216cff, 12)
  const bars = group(root)
  for (const x of [150, 164]) box(bars, x, 150, 6, 23, 0xffffff, 2)
  const triangle = group(root)
  play(triangle, 153, 161, 12, 0xffffff)
  return {
    root,
    update(pinned: boolean, speed: number, paused: boolean, hover?: Action) {
      heading.text = t(msg.stageControls)
      pin.rotation = pinned ? 0 : 32
      pinHalo.visible = pinned || hover === 'pin'
      bars.visible = !paused
      triangle.visible = paused
      button.alpha = hover === 'pause' ? 0.72 : 1
      options.forEach(({ active, text }, i) => {
        active.visible = speed === i || hover === 'speed' + i
        active.alpha = speed === i ? 1 : 0.29
        text.textColor = speed === i ? ink : 0xffffff
      })
    },
    hit({ x, y }: Point): Action | undefined {
      if (x < 0 || x > 320 || y < 0 || y > 204) return
      if (y < 58 && x >= 244) return 'pin'
      if (y > 128 && x >= 12 && x <= 308) return 'pause'
      if (y >= 62 && y <= 127 && x >= 10 && x < 310)
        return (['speed0', 'speed1', 'speed2'] as const)[Math.floor((x - 10) / 100)]
    },
  }
}

export function previewPanel(parent: eui.Group) {
  // #region 在 EUI 面板内裁剪预览视图
  const root = group(parent, 0, 0, 342, 460)
  const back = group(root)
  box(back, 0, 9, 342, 460, 0x0c2158, 23, 0.12)
  box(back, 0, 4, 342, 460, 0x0c2158, 23, 0.09)
  box(back, 0, 0, 342, 460, 0xfffefb, 23, 0.985)
  const title = label(back, t(msg.preview), 24, 0, 221, 68, 23, ink, true, 'left')
  const close = box(back, 280, 15, 38, 38, 0xe4ebf6, 19)
  stroke(back, [292, 27, 306, 41], ink, 2.3)
  stroke(back, [306, 27, 292, 41], ink, 2.3)

  const slot = group(root, 20, 68, 302, 240)
  const mask = box(root, 20, 68, 302, 240, 0xffffff, 14)
  slot.mask = mask
  // #endregion
  const front = group(root)
  const left = box(front, 24, 323, 42, 42, 0xe5edfd, 21)
  const right = box(front, 276, 323, 42, 42, 0xe5edfd, 21)
  chevron(front, 44, 344, -1)
  chevron(front, 297, 344, 1)
  const name = label(front, '', 65, 310, 212, 68, 22, ink, true)
  const button = box(front, 20, 378, 302, 60, yellow, 14)
  const triangle = group(front)
  play(triangle, 0, 408, 10, ink)
  const playLabel = label(front, t(msg.playOnStage), 0, 378, 204, 60, 20, ink, true, 'left')

  const reopen = group(parent, 0, 0, 144, 48)
  box(reopen, 0, 3, 144, 48, 0x0c2158, 15, 0.15)
  box(reopen, 0, 0, 144, 48, 0xffffff, 15)
  const previewLabel = label(reopen, t(msg.showPreview), 0, 0, 114, 48, 17, ink, true)
  chevron(reopen, 118, 24, -1)
  const hint = group(parent, 0, 0, 202, 44)
  box(hint, 0, 0, 202, 44, 0x101f41, 22, 0.82)
  stroke(hint, [30, 17, 25, 22, 30, 27], 0xffffff)
  stroke(hint, [25, 22, 51, 22], 0xffffff)
  stroke(hint, [46, 17, 51, 22, 46, 27], 0xffffff)
  const hintText = label(hint, t(msg.rotate), 55, 0, 132, 44, 17, 0xffffff, true)
  let reset = false
  return {
    root,
    slot,
    layout(w: number, h: number) {
      const s = Math.min(1.08, Math.max(0.4, (h - 66) / 460))
      root.scaleX = root.scaleY = s
      root.x = w - 40 - 342 * s
      root.y = (h - 460 * s) / 2
      // 超宽屏底部空间较少，提示移到舞台上方，避开左上角的性能浮窗。
      hint.x = h < 680 ? 390 : w / 2 - 101
      hint.y = h < 680 ? 20 : h - 64
      reopen.x = w - 178
      reopen.y = 28
    },
    update(index: number, open: boolean, hud: boolean, three: boolean, moved: boolean, hover?: Action) {
      root.visible = open && (hud || three)
      slot.visible = three
      back.visible = front.visible = hud
      reopen.visible = !open && hud
      hint.visible = hud && three
      reset = moved
      title.text = t(msg.preview)
      previewLabel.text = t(msg.showPreview)
      playLabel.text = t(msg.playOnStage)
      triangle.x = Math.round((342 - playLabel.textWidth - 26) / 2)
      playLabel.x = triangle.x + 26
      hintText.text = t(moved ? msg.reset : msg.rotate)
      name.text = t(moves[index][1])
      left.visible = hover === 'prev'
      right.visible = hover === 'next'
      close.visible = hover === 'close'
      button.alpha = hover === 'play' ? 0.8 : 1
    },
    hit({ x, y }: Point): Action | 'card' | undefined {
      if (hint.visible && reset && x >= hint.x && x < hint.x + 202 && y >= hint.y && y < hint.y + 44)
        return 'reset'
      if (reopen.visible && x >= reopen.x && x <= reopen.x + 144 && y >= reopen.y && y <= reopen.y + 48)
        return 'show'
      if (!root.visible) return
      x = (x - root.x) / root.scaleX
      y = (y - root.y) / root.scaleY
      // 关闭屏幕 UI 后，仍在显示的预览视图应阻止点击穿透到舞台。
      if (!front.visible) {
        if (
          slot.visible &&
          x >= slot.x &&
          x < slot.x + slot.width &&
          y >= slot.y &&
          y < slot.y + slot.height
        )
          return 'card'
        return
      }
      if (x < 0 || y < 0 || x > 342 || y > 460) return
      if (x >= 268 && y <= 64) return 'close'
      if (y >= 310 && y <= 375) {
        if (x <= 80) return 'prev'
        if (x >= 262) return 'next'
      }
      if (x >= 18 && x <= 324 && y >= 377 && y <= 444) return 'play'
      return 'card'
    },
  }
}
