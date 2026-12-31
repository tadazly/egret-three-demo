import { group, box, stroke, polygon } from '../../lib/ui'
import { t } from '../../lib/language'
import type { DemoContext, Point } from '../../lib/demo'
import {
  cyan,
  orange,
  white,
  muted,
  text,
  stripes,
  heading,
  meter,
  modes,
  ringQuarter,
  selector,
  tachometer,
  trace,
} from './instruments'
import rotorUrl from './rotor.webp'

export const drawing = { w: 1440, h: 742, cx: 720, cy: 341 }
export type TileKind = 'case' | 'dial' | 'rotor' | 'title'

export interface Tile {
  id: string
  root: eui.Group
  kind: TileKind
  // 分解位置为投影中心的坐标、空间深度和三个欧拉角（度）。
  spread: [number, number, number, number, number, number]
  order: number
}
export type Choice = { type: 'mode' | 'component'; index: number }

function masthead(root: eui.Group) {
  const title = { en: 'Turbine assembly', zh: '涡轮总成' }
  const emblem = group(root, 0, 7)
  stripes(emblem, 0, 0, 3, orange, 28)
  const code = text(root, 'AX-07', 40, 0, 134, 42, 35, white, true, 'left', true)
  const name = text(root, t(title), 0, 0, 250, 42, 23, white, true)
  const line = box(root, 0, 7, 1.5, 28, 0x678193)
  const left = group(root)
  const right = group(root)
  for (const [i, wing] of [left, right].entries()) {
    const s = i ? 1 : -1
    stroke(wing, [s * 10, 21, s * 58, 21, s * 65, 15, s * 94, 15], 0x597886, 1.5)
    box(wing, i ? 2 : -8, 19, 6, 4, orange)
  }
  return () => {
    name.text = t(title)
    const w = 40 + code.textWidth + 42 + name.textWidth
    const start = Math.round((root.width - w) / 2)
    emblem.x = start
    code.x = start + 40
    line.x = code.x + code.textWidth + 21
    name.x = line.x + 21
    left.x = start - 24
    right.x = start + w + 24
  }
}

export async function drawConsole(ctx: DemoContext) {
  const image = new Image()
  image.src = rotorUrl
  await image.decode()
  ctx.signal.throwIfAborted()
  const texture = new egret.Texture()
  texture.bitmapData = new egret.BitmapData(image)
  ctx.defer(() => texture.dispose())
  const root = group(ctx.root, 0, 0, drawing.w, drawing.h)
  const tiles: Tile[] = []
  function tile(
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    spread: Tile['spread'],
    order: number,
    kind: TileKind = 'case',
  ) {
    const node = group(root, x, y, w, h)
    tiles.push({ root: node, id, kind, spread, order })
    return node
  }
  // #region 组合 EUI 仪表与控件
  const title = masthead(tile('title', 390, 35, 660, 44, [692, 55, -150, 16, -5, -4], 15, 'title'))
  const left = 72,
    right = 1034,
    w = 334
  const output = heading(tile('output', left, 156, w, 42, [234, 168, -158, 18, 19, -4], 5), {
    en: 'Simulated readings',
    zh: '模拟读数',
  })
  const rpm = tachometer(tile('speed', left, 210, w, 139, [221, 277, 65, 14, 32, -4], 7))
  const power = meter(tile('power', left, 361, 161, 105, [112, 420, 161, -15, 18, 6], 11), true)
  const temp = meter(tile('temp', left + 173, 361, 161, 105, [303, 405, -136, 15, -26, -12], 9), false)
  const mode = modes(tile('mode', left, 478, w, 108, [239, 546, 4, -23, 18, 8], 13))
  const parts = heading(tile('parts', right, 156, w, 42, [1217, 100, -90, 16, -19, -8], 6), {
    en: 'Components',
    zh: '部件选择',
  })
  const items = [
    selector(tile('part0', right, 210, w, 74, [1240, 204, 65, 21, -33, 8], 0), 0),
    selector(tile('part1', right, 296, w, 74, [1197, 307, -142, 10, -25, -10], 2), 1),
    selector(tile('part2', right, 382, w, 74, [1224, 420, 78, -12, -31, 4], 4), 2),
  ]
  const waveform = trace(tile('trace', right, 468, w, 118, [1160, 561, 16, -25, -26, -10], 8))
  // #endregion

  const { cx, cy } = drawing
  const radius = 245
  const arcs: Tile['spread'][] = [
    [971, 501, -108, -14, -35, -11],
    [468, 483, -210, -22, 22, 13],
    [442, 156, -125, 28, 35, 6],
    [978, 164, -205, 14, -23, -15],
  ]
  arcs.forEach((target, i) => {
    const x = cx - (i === 1 || i === 2 ? radius : 0),
      y = cy - (i < 2 ? 0 : radius)
    ringQuarter(tile('ring' + i, x, y, radius, radius, target, [1, 3, 12, 14][i], 'dial'), i)
  })
  const face = tile('rotor', cx - 175, cy - 175, 350, 350, [518, 421, 147, 23, -58, 0], 10, 'rotor')
  const rotor = new egret.Bitmap(texture)
  rotor.width = rotor.height = 350
  face.addChild(rotor)
  const north = group(root, cx - 8, cy - 240, 16, 18)
  polygon(north, [0, 0, 16, 0, 8, 11], orange)
  const south = group(root, cx - 8, cy + 227, 16, 18)
  polygon(south, [0, 12, 16, 12, 8, 0], cyan)
  // 刻度基准与转子处在同一装配坐标系中。
  for (const direction of [-1, 1]) {
    const x = direction < 0 ? cx - 274 : cx + 226
    const mark = group(root, x, cy - 7, 48, 14)
    for (let i = 0; i < 5; i++)
      box(mark, i * 10, Math.abs(i - 2) * 1.7, 2, 13 - Math.abs(i - 2) * 3.4, i === 2 ? orange : muted)
  }

  let preset = 1,
    selected = 0
  function update() {
    title()
    output()
    parts()
    rpm(preset)
    power(preset)
    temp(preset)
    mode(preset)
    items.forEach((draw) => draw(selected))
    waveform(preset, selected)
  }
  function choose(value: Choice) {
    if (value.type === 'mode') preset = value.index
    else selected = value.index
    update()
  }
  update()
  return {
    root,
    tiles,
    update,
    choose,
    action(id: string, p: Point): Choice | undefined {
      if (id === 'mode' && p.y >= 39 && p.y <= 96 && p.x >= 16 && p.x < 318) {
        return { type: 'mode', index: Math.floor((p.x - 16) / 102) }
      }
      if (id.startsWith('part') && id !== 'parts')
        return { type: 'component', index: Number(id.slice(-1)) }
    },
    state: () => ({ preset, selected }),
  }
}
