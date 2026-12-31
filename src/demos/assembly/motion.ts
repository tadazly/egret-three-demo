import { MathUtils } from 'three'
import type { Tile } from './console'

export const cues = { burst: 2.4, hold: 3.55, return: 5.7, lock: 9.82, end: 10 }
export const phaseAt = (time: number) =>
  time < cues.burst
    ? 'flat'
    : time < cues.hold
      ? 'burst'
      : time < cues.return
        ? 'spread'
        : time < cues.lock
          ? 'return'
          : 'flat'
const range = (v: number, start: number, duration: number) =>
  MathUtils.clamp((v - start) / duration, 0, 1)
// 在毫秒刻度上共用落位时间，避免累加秒数后进度和计数相差一帧。
const returnTimeMs = (time: number, order: number) => time * 1000 - cues.return * 1000 - order * 230
const travelMs = 640
export function dockedCount(time: number, total: number) {
  let docked = 0
  while (docked < total && returnTimeMs(time, docked) >= travelMs) docked++
  return docked
}

const smooth = (v: number) => v * v * (3 - 2 * v)

/** 时间轴上的每个位置对应唯一一组变换，暂停和拖动不依赖上一帧。 */
export function separation(time: number, order: number) {
  const delay = ((order * 7) % 5) * 0.014
  const t = range(time, cues.burst + delay, 0.98)
  // 快速释放，末段制动。轻微回弹，角速度随时间衰减。
  const recoil = Math.sin(t * Math.PI * 2.15) * t * (1 - t) * 0.18
  const opening = 1 - (1 - t) ** 5 + recoil
  // #region 按顺序将面板送回原位
  const elapsed = returnTimeMs(time, order)
  const u = range(elapsed, 0, travelMs)
  const returning = smooth(smooth(u))
  const amount = opening * (1 - returning)
  const seat = u === 1 ? 0 : Math.sin(Math.PI * range(u, 0.66, 0.34)) * 0.018
  return {
    amount,
    offset: amount - seat,
    spin: Math.sin(Math.PI * t) * (1 - t) ** 2,
    impact: seat,
    dock: range(elapsed, 470, 210),
  }
  // #endregion
}

export function transform(tile: Tile, time: number, distance: number) {
  const { root, order, kind, spread } = tile
  const { amount, offset, spin, impact, dock } = separation(time, order)
  const [x, y, z, rx, ry, rz] = spread
  const sign = order % 2 ? 1 : -1
  const scale = kind === 'rotor' ? 0.91 : kind === 'dial' ? 0.86 : 0.85
  const restX = root.x + root.width / 2 - 720,
    restY = 371 - root.y - root.height / 2
  const drift = time - cues.hold
  const turn = drift * 1.03 + order * 2.41
  const float = kind === 'rotor' ? 0 : amount
  const kick = kind === 'title' ? 0 : spin * sign
  const depth = z * offset + 9 * Math.sin(turn) * float + kick * 210
  // 把设计图上的投影中心反算到不同深度，保留透视缩短和前后遮挡。
  const k = 1 - depth / distance
  return {
    x: (MathUtils.lerp(restX, x - 720, offset) + Math.sin(turn * 0.7) * 7 * float) * k,
    y: (MathUtils.lerp(restY, 371 - y, offset) + Math.cos(turn) * 6 * float) * k,
    z: depth,
    rx: MathUtils.degToRad(rx * amount + kick * 76 + Math.sin(turn) * float * 3),
    ry: MathUtils.degToRad(ry * amount - kick * 89 + Math.cos(turn) * float * 5),
    rz: MathUtils.degToRad(rz * amount + kick * 88 + Math.sin(turn) * float * 2),
    scale: MathUtils.lerp(1, scale, amount) - impact,
    amount,
    dock,
  }
}
