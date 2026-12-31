import { MathUtils } from 'three'
import type { Tile } from './pieces'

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

const smooth = (v: number) => v * v * (3 - 2 * v)

// #region 按顺序将组件送回原位
const travelMs = 600
function returnProgress(time: number, order: number, total: number, leadMs = 0) {
  const windowMs = Math.round((cues.lock - cues.return) * 1000) - travelMs
  const delay = Math.round((order * windowMs) / Math.max(1, total - 1))
  return range(Math.round(time * 1000) - cues.return * 1000, delay - leadMs, travelMs + leadMs)
}

export function dockedCount(time: number, total: number) {
  let docked = 0
  while (docked < total && returnProgress(time, docked, total) === 1) docked++
  return docked
}

export function separation(time: number, order: number, total: number, leadMs = 0) {
  const delay = ((order * 7) % 5) * 0.017
  const t = range(time, cues.burst + delay, 1.02)
  const opening = 1 - (1 - t) ** 4
  const returning = smooth(returnProgress(time, order, total, leadMs))
  const amount = opening * (1 - returning)
  // 冲量只作用于爆开过程，分解视图中固定每一片的投影。
  const kick = t * (1 - t) ** 3 * 9
  return { amount, kick }
}
// #endregion

/** 设计坐标以屏幕中心为原点。按深度补偿投影，使文字在不同景深下仍可读。 */
export function transform(tile: Tile, time: number, distance: number, order: number, total: number) {
  const { root, target } = tile
  // 机芯沿轴向收拢需要更大的行程，提前起步，与对应的正面插图同时到位。
  const motor = tile.id === 'dial.rotor'
  const { amount, kick } = separation(time, order, total, motor ? 1050 : 0)
  const [x, y, z, roll, size = 1, pitch = (y - 330) * 0.055, yaw = (720 - x) * 0.035] = target
  const restX = root.x + root.width / 2 - 720
  const restY = 371 - root.y - root.height / 2
  // 顶部标题与底部按钮留出旋转空间，避免扫过导航栏或播放控件。
  const edge = motor ? 0 : MathUtils.smoothstep(Math.abs(y - 320) + root.height / 2, 205, 285)
  const turn = (order % 2 ? 1 : -1) * kick * (1 - edge * 0.74)
  const depth = z * amount + kick * (order % 3 === 0 ? -150 : 180)
  const k = 1 - depth / distance
  const impulse = 0.046 + (order % 5) * 0.013
  const pushX = 1 + kick * impulse * (1 - MathUtils.smoothstep(Math.abs(x - 720), 434, 655))
  const pushY = 1 + kick * MathUtils.lerp(impulse, -0.069, edge)
  return {
    x: MathUtils.lerp(restX, x - 720, amount) * k * pushX,
    y: MathUtils.lerp(restY, 371 - y, amount) * k * pushY,
    z: depth,
    rx: MathUtils.degToRad(pitch * amount + turn * 28),
    ry: MathUtils.degToRad(yaw * amount - turn * 32),
    rz: MathUtils.degToRad(roll * amount + turn * 31),
    scale: MathUtils.lerp(1, size, amount) * k,
    amount,
  }
}
