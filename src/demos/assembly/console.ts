import { group, box, stroke, polygon } from '../../lib/ui'
import type { DemoContext } from '../../lib/demo'
import {
  cyan,
  orange,
  white,
  muted,
  drawing,
  sheets,
  type Section,
  type Choice,
  type Target,
} from './pieces'
import { stripes, ringQuarter } from './graphics'
import {
  heading,
  meter,
  modes,
  selector,
  tachometer,
  trace,
  rpm,
  power,
  temp,
  mode,
  names,
  vibration,
} from './instruments'
import { plotRate, readings } from './telemetry'
import rotorUrl from './rotor.webp'

function masthead({ piece, caption }: Section) {
  const emblem = piece('mark', { en: 'Emblem', zh: '标志' }, [0, 7, 28, 28], [513, 68, 82, 14, 1.15])
  stripes(emblem.root, 0, 0, 3, orange, 28)
  const code = caption('code', 'AX-07', [40, 0, 134, 42], 35, [618, 44, 140, 6, 1.07], {
    color: white,
    mono: true,
  })
  const line = piece('divider', { en: 'Divider', zh: '分隔线' }, [0, 7, 2, 28], [721, 65, -75, -14, 1.2])
  box(line.root, 0, 0, 1.5, 28, 0x678193)
  const name = caption(
    'title',
    { en: 'Turbine assembly', zh: '涡轮总成' },
    [0, 0, 250, 42],
    23,
    [853, 49, 44, -5, 1.06],
  )
  const wings = [-1, 1].map((s) => {
    const label = s < 0 ? { en: 'Left rule', zh: '左装饰线' } : { en: 'Right rule', zh: '右装饰线' }
    const wing = piece(
      s < 0 ? 'left' : 'right',
      label,
      [0, 13, 96, 13],
      [720 + s * 306, 78, -124, -s * 13, 1.1],
    )
    const x = s < 0 ? 96 : 0
    stroke(wing.root, [x + s * 10, 8, x + s * 58, 8, x + s * 65, 2, x + s * 94, 2], 0x597886, 1.5)
    box(wing.root, x + (s < 0 ? -8 : 2), 6, 6, 4, orange)
    return wing.root
  })
  return () => {
    name.set()
    const w = 40 + code.field.textWidth + 42 + name.field.textWidth
    const x = Math.round(drawing.cx - w / 2)
    emblem.root.x = x
    code.root.x = x + 40 - 10
    line.root.x = x + 40 + code.field.textWidth + 21
    name.root.x = line.root.x + 21 - 10
    wings[0].x = x - 120
    wings[1].x = x + w + 24
  }
}

function dial({ piece }: Section, texture: egret.Texture) {
  const { cx, cy } = drawing
  const radius = 245
  const arcs: Target[] = [
    [881, 489, -398, -12, 0.89, 13, -22],
    [570, 483, -356, 14, 0.85, -20, 24],
    [565, 222, -345, 8, 0.85, 19, 18],
    [844, 213, -452, -9, 0.9, 14, -25],
  ]
  const ticks: Target[] = [
    [894, 495, -312, -6, 0.97, 17, -10],
    [550, 494, -268, 6, 0.95, -17, 18],
    [539, 205, -250, 13, 0.92, 24, 16],
    [902, 222, -368, -10, 0.95, 21, -21],
  ]
  const labels = ['Lower right', 'Lower left', 'Upper left', 'Upper right']
  const directions = ['右下', '左下', '左上', '右上']
  arcs.forEach((target, i) => {
    const x = cx - (i === 1 || i === 2 ? radius : 0)
    const y = cy - (i < 2 ? 0 : radius)
    const arc = piece(
      'arc' + i,
      { en: labels[i] + ' arc', zh: directions[i] + '弧线' },
      [x, y, radius, radius],
      target,
    )
    const tick = piece(
      'tick' + i,
      { en: labels[i] + ' ticks', zh: directions[i] + '刻度' },
      [x, y, radius, radius],
      ticks[i],
    )
    ringQuarter(arc.root, i, false)
    ringQuarter(tick.root, i, true)
  })
  const north = piece(
    'north',
    { en: 'Top marker', zh: '上标记' },
    [cx - 8, cy - 240, 16, 12],
    [694, 113, 127, -8, 1.3],
  )
  polygon(north.root, [0, 0, 16, 0, 8, 11], orange)
  const south = piece(
    'south',
    { en: 'Bottom marker', zh: '下标记' },
    [cx - 8, cy + 227, 16, 12],
    [752, 604, 64, 10, 1.4],
  )
  polygon(south.root, [0, 12, 16, 12, 8, 0], cyan)
  for (const sign of [-1, 1]) {
    const name = sign < 0 ? { en: 'Left marker', zh: '左标记' } : { en: 'Right marker', zh: '右标记' }
    const mark = piece(
      sign < 0 ? 'left' : 'right',
      name,
      [cx + sign * 250 - 24, cy - 7, 48, 14],
      [cx + sign * 263, cy + sign * 27, 115, -sign * 14, 1.24],
    )
    for (let i = 0; i < 5; i++)
      box(
        mark.root,
        i * 10,
        Math.abs(i - 2) * 1.7,
        2,
        13 - Math.abs(i - 2) * 3.4,
        i === 2 ? orange : muted,
      )
  }
  const face = piece(
    'rotor',
    { en: 'Rotor illustration', zh: '转子插图' },
    [cx - 175, cy - 175, 350, 350],
    [516, 397, 147, 0, 0.9, 23, -58],
  )
  const rotor = new egret.Bitmap(texture)
  rotor.width = rotor.height = 350
  face.root.addChild(rotor)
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
  const { tiles, section } = sheets(root)
  // #region 组合 EUI 仪表与控件
  const left = 72,
    right = 1034
  const headingText = { en: 'Simulated readings', zh: '模拟读数' }
  const parts = { en: 'Components', zh: '部件选择' }
  const output = heading(section('output', headingText, left, 156), headingText, false)
  const speed = tachometer(section('speed', rpm, left, 210))
  const watts = meter(section('power', power, left, 361), true)
  const temperature = meter(section('temp', temp, left + 173, 361), false)
  const operating = modes(section('mode', mode, left, 478))
  dial(section('dial', { en: 'Rotor dial', zh: '转子表盘' }, 0, 0), texture)
  const components = heading(section('parts', parts, right, 156), parts, true)
  const items = names.map((name, i) => selector(section('part' + i, name, right, 210 + i * 86), i))
  const waveform = trace(section('trace', vibration, right, 468))
  const title = masthead(section('title', { en: 'Header', zh: '标题栏' }, 0, 35))
  // #endregion

  let preset = 1,
    selected = 0
  let frame = -1
  let values = readings(0, preset, selected)
  function sample(time: number, force = false) {
    const tick = Math.floor(time * plotRate + 1e-6)
    if (!force && tick === frame) return
    frame = tick
    const next = readings(frame / plotRate, preset, selected)
    if (force || next.speed !== values.speed) speed(next)
    if (force || next.power !== values.power) watts(next)
    if (force || next.temp !== values.temp) temperature(next)
    waveform(frame / plotRate, preset, selected, next.rms)
    values = next
  }
  function update() {
    title()
    output()
    components()
    operating(preset)
    items.forEach((draw) => draw(selected))
    sample(Math.max(0, frame) / plotRate, true)
  }
  function choose(value: Choice) {
    if (value.type === 'mode') preset = value.index
    else selected = value.index
    update()
  }
  update()
  return { root, tiles, update, sample, choose, state: () => ({ preset, selected, values }) }
}
