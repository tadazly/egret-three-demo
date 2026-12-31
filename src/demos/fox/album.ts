import { msg } from '../../lib/messages'
import { t } from '../../lib/language'
import { box, group, label } from '../../lib/ui'
import { motions } from './preview'

export const card = { w: 360, h: 406, gap: 30 }
export const panel = { w: 736, h: 568 }
export const bar = { w: 618, h: 54, track: 54, length: 276, options: 466, step: 48 }
export const counts = [6, 12, 36]

const paper = 0xfff5de
const text = 0x442a18
const lightInk = 0x805f40
const orange = 0xef6a17

function symbol(parent: eui.Group, x: number, y: number) {
  const mark = new egret.Shape()
  mark.x = x
  mark.y = y
  parent.addChild(mark)
  return mark.graphics
}

function serial(index: number) {
  return (index + 1).toString().padStart(2, '0')
}

function number(parent: eui.Group, index = 0) {
  const field = label(parent, serial(index), 23, 18, 45, 36, 25, text, true)
  const leaf = symbol(parent, 74, 24)
  leaf.beginFill(0x677d21)
  leaf.moveTo(2, 20)
  leaf.cubicCurveTo(-1, 5, 16, 5, 25, 0)
  leaf.cubicCurveTo(23, 16, 16, 24, 2, 20)
  leaf.endFill()
  leaf.lineStyle(1.7, 0xa5b95a)
  leaf.moveTo(-2, 24)
  leaf.lineTo(18, 8)
  return field
}

function paw(parent: eui.Group, x: number, y: number, angle: number) {
  const stamp = group(parent, x, y)
  stamp.rotation = angle
  const g = symbol(stamp, 0, 0)
  g.beginFill(0xab7134, 0.7)
  g.drawEllipse(-8, -1, 16, 12)
  g.drawEllipse(-12, -7, 5, 7)
  g.drawEllipse(-6, -12, 5, 8)
  g.drawEllipse(1, -12, 5, 8)
  g.drawEllipse(7, -7, 5, 7)
  g.endFill()
}

function ground(parent: eui.Group, texture: egret.Texture, x: number, y: number, w: number) {
  const patch = new egret.Bitmap(texture)
  patch.width = w
  patch.height = w * 0.24
  patch.x = x
  patch.y = y - patch.height * 0.62
  parent.addChild(patch)
  const shade = symbol(parent, x + w / 2, y)
  for (let i = 0; i < 4; i++) {
    const r = w * (0.33 - i * 0.04)
    shade.beginFill(0x61420d, 0.085)
    shade.drawEllipse(-r, -r * 0.08, r * 2, r * 0.16)
    shade.endFill()
  }
}

export function cardSlot() {
  const slot = new eui.Group()
  slot.x = 8
  slot.y = 57
  slot.width = 344
  slot.height = 253
  return slot
}

export function drawCard(parent: eui.ItemRenderer, meadow: egret.Texture) {
  const { w, h } = card
  const root = group(parent, 0, 0, w, h)
  root.includeInLayout = false
  const skin = group(root, 0, 0, w, h)
  box(skin, 0, 8, w, h, 0x361b03, 26, 0.15)
  box(skin, 0, 0, w, h, paper, 26)
  box(skin, 8, 8, w - 16, h - 16, paper, 19, 1, 0xefdcb8, 1.4)
  const id = number(skin)
  ground(skin, meadow, 16, 268, 328)
  paw(skin, 48, 361, 22)
  paw(skin, w - 48, 361, -22)
  box(skin, 91, 324, 178, 56, 0xf9e5c1, 21)
  const caption = label(skin, '', 91, 324, 178, 56, 30, text, true)

  const active = group(skin, 0, 0, w, h)
  const ring = symbol(active, 0, 0)
  ring.lineStyle(4, orange)
  ring.drawRoundRect(2, 2, w - 4, h - 4, 47)
  const check = symbol(active, w - 39, 39)
  check.beginFill(orange)
  check.drawCircle(0, 0, 19)
  check.endFill()
  check.lineStyle(3.8, 0xffffff)
  check.moveTo(-8, 0)
  check.lineTo(-2, 6)
  check.lineTo(9, -6)
  const preview = group(root, 0, 0, w, h)
  return {
    root,
    skin,
    active,
    preview,
    setLabel(index: number) {
      id.text = serial(index)
      caption.text = t(motions[index % motions.length].name)
    },
  }
}

export function drawDetail(parent: eui.Group, meadow: egret.Texture, index: number) {
  const { w, h } = panel
  const root = group(parent, 0, 0, w, h)
  const skin = group(root, 0, 0, w, h)
  box(skin, 0, 0, w, h, paper, 26)
  number(skin, index)
  ground(skin, meadow, 60, 384, 616)
  const close = symbol(skin, w - 38, 38)
  close.lineStyle(3, text)
  close.moveTo(-8, -8)
  close.lineTo(8, 8)
  close.moveTo(-8, 8)
  close.lineTo(8, -8)
  const hint = label(skin, t(msg.turnFox), w / 2 - 84, 422, 168, 36, 17, lightInk)
  box(skin, 172, 473, 392, 64, 0xf8e4bf, 25)
  const accent = box(skin, 178, 479, 124, 52, orange, 20)
  const names = motions.map((m, i) =>
    label(skin, t(m.name), 176 + i * 128, 479, 128, 52, 22, text, true),
  )
  const slot = group(root, 56, 37, 624, 380)
  return {
    root,
    skin,
    slot,
    translate() {
      hint.text = t(msg.turnFox)
      names.forEach((name, i) => {
        name.text = t(motions[i].name)
      })
    },
    select(i: number) {
      accent.x = 178 + i * 128
      names.forEach((name, j) => {
        name.textColor = i === j ? 0xffffff : text
      })
    },
  }
}

export function drawBar(parent: eui.Group) {
  const { w, h, track, length, options, step } = bar
  const root = group(parent, 0, 0, w, h)
  box(root, 0, 4, w, h, 0x2b210a, 27, 0.13)
  box(root, 0, 0, w, h, 0xfffcf1, 27, 0.98)
  const arrows = [-1, 1].map((sign, i) => {
    const arrow = group(root, i ? track + length + 26 : 28, 27)
    const g = symbol(arrow, 0, 0)
    g.lineStyle(3, text)
    g.moveTo(-3 * sign, -7)
    g.lineTo(4 * sign, 0)
    g.lineTo(-3 * sign, 7)
    return arrow
  })
  box(root, track, 23, length, 8, 0xead9ba, 4)
  const thumb = new egret.Shape()
  thumb.y = 22
  root.addChild(thumb)
  box(root, 383, 13, 1.5, 28, 0xe2d3b5)
  const countLabel = label(root, t(msg.count), 394, 0, 66, h, 18, lightInk)
  const active = box(root, options + 2, 10, step - 4, 34, 0xfae1c3, 14)
  const labels = counts.map((n, i) =>
    label(root, String(n), options + i * step, 0, step, h, 18, text, true),
  )
  return {
    root,
    translate() {
      countLabel.text = t(msg.count)
    },
    setCount(count: number, size: number) {
      active.x = options + counts.indexOf(count) * step + 2
      labels.forEach((item, i) => {
        item.textColor = counts[i] === count ? 0xb64700 : text
      })
      thumb.graphics.clear()
      thumb.graphics.beginFill(0x916638)
      thumb.graphics.drawRoundRect(0, 0, size, 10, 10)
      thumb.graphics.endFill()
    },
    move(ratio: number, size: number) {
      thumb.x = track + (length - size) * ratio
      arrows[0].alpha = ratio > 0 ? 1 : 0.3
      arrows[1].alpha = size < length && ratio < 1 ? 1 : 0.3
    },
  }
}
