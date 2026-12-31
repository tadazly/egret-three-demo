import { box, polygon, stroke } from '../../lib/ui'
import { cyan, orange, white } from './pieces'

const ink = 0x162532
const steel = 0x455d70

export function bevel(
  root: eui.Group,
  x: number,
  y: number,
  w: number,
  h: number,
  cut: number,
  color: number,
) {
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

export function outline(g: egret.Graphics, points: number[], color: number, width = 1.5) {
  g.lineStyle(width, color, 1, false, 'normal', 'round', 'round')
  g.moveTo(points[0], points[1])
  for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
}

const tau = Math.PI * 2
export function partIcon(root: eui.Group, i: number, color: number) {
  const g = shape(root, 27, 27)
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

export function ringQuarter(root: eui.Group, q: number, ticks: boolean) {
  const x = q === 0 || q === 3 ? 0 : root.width
  const y = q < 2 ? 0 : root.height
  const g = shape(root, x, y)
  const a = (q * Math.PI) / 2
  const track = (r: number, start: number, end: number, color: number, width: number) => {
    arc(g, 0, 0, r, a + start, a + end, color, width)
  }
  if (!ticks) {
    track(194, 0.022, 1.55, 0x415567, 19)
    track(194, 0.026, 1.545, 0x11202d, 15)
    track(186, 0.06, 1.48, 0xa6c4d0, 1)
    track(194, 0.07, 0.64, q % 2 ? orange : cyan, 6)
    track(194, 0.68, 1.5, 0x31495b, 6)
    return
  }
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
