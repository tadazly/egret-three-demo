import { group, box, label, polygon, stroke } from '../../lib/ui'
import { t, type Phrase } from '../../lib/language'

export const orange = 0xff722e
export const cyan = 0x79ebee
export const white = 0xeff5fa
export const muted = 0xa5bbca
export const dark = 0x0c151f
const ink = 0x162532
const steel = 0x455d70

export function text(
  into: eui.Group,
  value: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  color = white,
  bold = true,
  align: 'left' | 'right' | 'center' = 'left',
  mono = false,
) {
  const field = label(into, value, x, y, w, h, size, color, bold, align)
  if (mono) field.fontFamily = 'Consolas, "SFMono-Regular", monospace'
  return field
}

function bevel(root: eui.Group, x: number, y: number, w: number, h: number, cut: number, color: number) {
  return polygon(
    root,
    [x + cut, y, x + w, y, x + w, y + h - cut, x + w - cut, y + h, x, y + h, x, y + cut],
    color,
  )
}

/** 斜切外壳与内凹表盘。面板的坐标和尺寸不随状态改变。 */
export function casing(root: eui.Group, rim = steel, face = ink) {
  const { width: w, height: h } = root
  bevel(root, 0, 0, w, h, 12, rim)
  bevel(root, 1, 1, w - 2, h - 2, 11, face)
  stroke(root, [13, 2, w - 2, 2], 0x304354, 1)
  stroke(root, [1, h - 2, w - 13, h - 2, w - 2, h - 13], 0x0a131c, 2)
  box(root, 2, 17, 2, h - 32, 0x3c5061)
  box(root, w - 15, 8, 6, 2, 0x708698)
}

export function stripes(parent: eui.Group, x: number, y: number, n: number, color: number, height = 12) {
  for (let i = 0; i < n; i++, x += 9)
    polygon(parent, [x + 5, y, x + 10, y, x + 5, y + height, x, y + height], color)
}

export function heading(root: eui.Group, title: Phrase) {
  casing(root, 0x566977, 0x253746)
  stripes(root, 17, 13, 3, orange, 16)
  stripes(root, root.width - 78, 15, 6, 0x4b6172)
  const field = text(root, t(title), 60, 0, 200, root.height, 18)
  return () => {
    field.text = t(title)
  }
}

export function arc(
  g: egret.Graphics,
  x: number,
  y: number,
  r: number,
  a: number,
  b: number,
  color: number,
  thickness = 1,
  opacity = 1,
) {
  g.lineStyle(thickness, color, opacity, false, 'normal', 'none')
  g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
  g.drawArc(x, y, r, a, b)
}

export function shape(root: eui.Group, x = 0, y = 0) {
  const item = new egret.Shape()
  item.x = x
  item.y = y
  root.addChild(item)
  return item.graphics
}

function outline(g: egret.Graphics, points: number[], color: number, width = 1.5) {
  g.lineStyle(width, color, 1, false, 'normal', 'round', 'round')
  g.moveTo(points[0], points[1])
  for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
}

const tau = Math.PI * 2
export function partIcon(root: eui.Group, i: number, color: number) {
  const g = shape(root, 43, 37)
  const ring = (r: number, weight = 1.5) => arc(g, 0, 0, r, 0, tau, color, weight)
  if (i === 0) {
    ring(5, 2)
    ring(22, 1)
    for (let j = 0; j < 10; j++) {
      const a = (j * tau) / 10
      const p = (r: number, d: number) => [Math.cos(a + d) * r, Math.sin(a + d) * r]
      outline(g, [...p(7, 0), ...p(14, 0.08), ...p(19, 0.35)], color, 3)
    }
  } else if (i === 1) {
    ring(20)
    ring(13, 2)
    for (let j = 0; j < 12; j++) {
      const a = (j * tau) / 12
      outline(g, [18 * Math.cos(a), 18 * Math.sin(a), 24 * Math.cos(a), 24 * Math.sin(a)], color, 3)
    }
  } else {
    ring(22, 2)
    ring(9, 2)
    ring(5, 1)
    for (let j = 0; j < 8; j++) {
      const a = (j * tau) / 8
      arc(g, 15.5 * Math.cos(a), 15.5 * Math.sin(a), 3.1, 0, tau, color, 2)
    }
  }
}

export function ringQuarter(root: eui.Group, q: number) {
  const x = q === 0 || q === 3 ? 0 : root.width
  const y = q < 2 ? 0 : root.height
  const g = shape(root, x, y)
  const a = (q * Math.PI) / 2
  const track = (r: number, start: number, end: number, color: number, width: number) => {
    arc(g, 0, 0, r, a + start, a + end, color, width)
  }
  track(194, 0.022, 1.55, 0x415567, 19)
  track(194, 0.026, 1.545, 0x11202d, 15)
  track(186, 0.06, 1.48, 0xa6c4d0, 1)
  track(194, 0.07, 0.64, q % 2 ? orange : cyan, 6)
  track(194, 0.68, 1.5, 0x31495b, 6)
  track(222, 0.046, 1.525, 0x668091, 1)
  for (let i = 1; i < 30; i++) {
    const angle = a + (i * Math.PI) / 60
    const large = i % 5 === 0
    const r = large ? 205 : 211
    const c = Math.cos(angle),
      s = Math.sin(angle)
    outline(g, [r * c, r * s, 218 * c, 218 * s], large ? white : 0x7993a4, large ? 2 : 1)
  }
  track(232, 0.08, 0.33, 0x5b7785, 3)
  track(232, 1.25, 1.49, 0x5b7785, 3)
  const angle = a + Math.PI / 4
  const p = (r: number, d: number) => [x + Math.cos(angle + d) * r, y + Math.sin(angle + d) * r]
  polygon(root, [...p(226, 0), ...p(237, -0.03), ...p(237, 0.03)], orange)
}

const rpm: Phrase = { en: 'Rotor speed', zh: '转子转速' }
const power: Phrase = { en: 'Power', zh: '功率' }
const temp: Phrase = { en: 'Temperature', zh: '温度' }
const vibration: Phrase = { en: 'Vibration velocity', zh: '振动速度' }
const mode: Phrase = { en: 'Operating mode', zh: '运行模式' }
export const presets = [
  {
    label: { en: 'Idle', zh: '怠速' },
    speed: '3,200',
    load: 20,
    power: 86,
    temp: 38,
    rms: [0.12, 0.08, 0.15],
  },
  {
    label: { en: 'Cruise', zh: '巡航' },
    speed: '12,480',
    load: 78,
    power: 624,
    temp: 72,
    rms: [0.42, 0.24, 0.38],
  },
  {
    label: { en: 'Boost', zh: '增压' },
    speed: '15,200',
    load: 95,
    power: 920,
    temp: 91,
    rms: [0.78, 0.59, 0.74],
  },
]

export function tachometer(root: eui.Group) {
  casing(root)
  const title = text(root, t(rpm), 20, 10, 180, 24, 15, muted)
  const speed = text(root, '', 18, 31, 182, 54, 46, white, true, 'left', true)
  text(root, 'RPM', 194, 47, 54, 32, 17, muted, true, 'left', true)
  const percent = text(root, '', 244, 36, 68, 40, 20, orange, true, 'right', true)
  const bars = Array.from({ length: 40 }, (_, i) => {
    const x = 20 + i * 7.37
    box(root, x, 90, 5.1, 17, 0x344958)
    return box(root, x, 90, 5.1, 17, i < 32 ? cyan : orange)
  })
  for (let j = 0; j <= 4; j++) {
    const x = 20 + j * 73.2
    box(root, x, 111, 1, 5, 0x8196a6)
    text(
      root,
      j ? j * 4 + 'k' : '0',
      x - (j === 4 ? 28 : j === 0 ? 1 : 14),
      116,
      30,
      18,
      12,
      muted,
      false,
      j === 4 ? 'right' : j === 0 ? 'left' : 'center',
      true,
    )
  }
  return (preset: number) => {
    title.text = t(rpm)
    const state = presets[preset]
    speed.text = state.speed
    percent.text = state.load + '%'
    bars.forEach((item, i) => {
      item.visible = i < Math.round(state.load * 0.4)
    })
  }
}

export function meter(root: eui.Group, isPower: boolean) {
  casing(root)
  const color = isPower ? cyan : orange
  const title = text(root, '', 15, 10, 130, 25, 15, muted)
  const value = text(root, '', 14, 35, 65, 39, 32, white, true, 'left', true)
  const unit = text(root, isPower ? 'kW' : '°C', 73, 43, 32, 25, 16, muted)
  const dial = shape(root, 124, 51)
  const paint = (v: number) => {
    dial.clear()
    arc(dial, 0, 0, 23, 2.4, 7.02, 0x354d5b, 4)
    arc(dial, 0, 0, 23, 2.4, 2.4 + 4.62 * v, color, 4)
    if (!isPower) {
      outline(dial, [-3, 5, -3, -9, 0, -12, 3, -9, 3, 5], color, 2)
      arc(dial, 0, 8, 5, 0, tau, color, 2)
    }
  }
  if (isPower) polygon(root, [127, 38, 115, 53, 123, 53, 120, 65, 133, 48, 125, 48], color)
  return (preset: number) => {
    title.text = t(isPower ? power : temp)
    const state = presets[preset]
    value.text = String(isPower ? state.power : state.temp)
    unit.x = 17 + value.textWidth
    paint(isPower ? state.power / 1000 : state.temp / 110)
  }
}

export const names: Phrase[] = [
  { en: 'Rotor', zh: '转子' },
  { en: 'Stator', zh: '定子' },
  { en: 'Bearing', zh: '轴承' },
]
export function selector(root: eui.Group, i: number) {
  casing(root)
  const active = group(root, 0, 0, root.width, root.height)
  casing(active, orange, 0x302b27)
  const idleIcon = group(root)
  partIcon(idleIcon, i, muted)
  partIcon(active, i, orange)
  box(active, root.width - 6, 16, 5, 38, orange)
  const title = text(root, t(names[i]), 87, 11, 160, 27, 20)
  text(root, ['R–01', 'S–02', 'B–03'][i], 88, 40, 140, 21, 14, muted, false, 'left', true)
  stroke(root, [292, 31, 299, 37, 292, 43], muted, 2)
  return (selected: number) => {
    active.visible = i === selected
    idleIcon.visible = !active.visible
    title.text = t(names[i])
    title.textColor = active.visible ? 0xff995f : white
  }
}

export function modes(root: eui.Group) {
  casing(root)
  const caption = text(root, t(mode), 18, 9, 260, 24, 15, muted)
  const items = presets.map((preset, i) => {
    const plate = group(root, 16 + i * 102, 43, 98, 48)
    bevel(plate, 0, 0, 98, 48, 7, 0x273c4c)
    const active = bevel(plate, 0, 0, 98, 48, 7, orange)
    const field = text(plate, t(preset.label), 1, 0, 96, 48, 17, white, true, 'center')
    return { field, active }
  })
  return (current: number) => {
    caption.text = t(mode)
    items.forEach(({ field, active }, i) => {
      field.text = t(presets[i].label)
      field.textColor = current === i ? dark : white
      active.visible = i === current
    })
  }
}

export function trace(root: eui.Group) {
  casing(root)
  const caption = text(root, t(vibration), 20, 11, 143, 25, 15, muted)
  const reading = text(root, '', 163, 9, 151, 28, 18, cyan, true, 'right', true)
  box(root, 19, 46, 296, 57, 0x0d1923)
  for (let i = 1; i < 12; i++) box(root, 19 + i * 24.65, 46, 1, 57, 0x1c3342)
  for (let i = 0; i < 3; i++) box(root, 19, 60 + i * 14, 296, 1, 0x263c47)
  const plot = shape(root, 20, 74)
  return (current: number, selected: number) => {
    caption.text = t(vibration)
    const rms = presets[current].rms[selected]
    reading.text = rms.toFixed(2) + ' mm/s'
    const path = []
    for (let i = 0; i <= 148; i++) {
      const a = i * (0.28 + current * 0.06 + selected * 0.09)
      const v = Math.sin(a) + 0.4 * Math.cos(4 * a) + 0.26 * Math.sin(6.5 * a)
      path.push(i * 1.98, v * (3.8 + 12 * rms))
    }
    plot.clear()
    outline(plot, path, cyan, 1.7)
  }
}
