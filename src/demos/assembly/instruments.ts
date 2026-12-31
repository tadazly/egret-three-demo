import { group, box, polygon, stroke } from '../../lib/ui'
import type { Phrase } from '../../lib/language'
import { presets, waveform, type Readings } from './telemetry'
import { cyan, orange, white, muted, dark, type Section, type Target } from './pieces'
import { casing, stripes, bevel, shape, arc, outline, partIcon } from './graphics'

export const rpm: Phrase = { en: 'Rotor speed', zh: '转子转速' }
export const power: Phrase = { en: 'Power', zh: '功率' }
export const temp: Phrase = { en: 'Temperature', zh: '温度' }
export const vibration: Phrase = { en: 'Vibration velocity', zh: '振动速度' }
export const mode: Phrase = { en: 'Operating mode', zh: '运行模式' }

export const names: Phrase[] = [
  { en: 'Rotor', zh: '转子' },
  { en: 'Stator', zh: '定子' },
  { en: 'Bearing', zh: '轴承' },
]

const plate = { en: 'Backplate', zh: '底板' }
const icon = { en: 'Icon', zh: '图标' }
const mono = { mono: true }
const small = { color: muted }
const rpmFormat = new Intl.NumberFormat('en-US')

export function heading({ piece, caption }: Section, title: Phrase, right: boolean) {
  const target: Target = right ? [1227, 91, -258, -4, 0.79] : [209, 181, -230, 8, 0.77]
  const base = piece('plate', plate, [0, 0, 334, 42], target)
  casing(base.root, 0x566977, 0x253746)
  const mark = piece(
    'mark',
    { en: 'Stripes', zh: '橙色条纹' },
    [17, 13, 28, 16],
    right ? [1078, 72, 130, 14, 1.25] : [66, 165, 140, -11, 1.25],
  )
  stripes(mark.root, 0, 0, 3, orange, 16)
  const hatch = piece(
    'hatch',
    { en: 'Hatching', zh: '斜线' },
    [256, 15, 55, 12],
    right ? [1354, 102, -60, -13] : [396, 168, -28, 13],
  )
  stripes(hatch.root, 0, 0, 6, 0x608199)
  const field = caption(
    'title',
    title,
    [60, 0, 200, 42],
    18,
    right ? [1204, 47, 73, -5, 1.1] : [253, 164, 76, -1, 1.02],
  )
  return field.set
}

export function tachometer({ piece, caption }: Section) {
  casing(piece('plate', plate, [0, 0, 334, 139], [238, 267, -360, -8, 0.86, 8, 27]).root)
  const title = caption('title', rpm, [20, 10, 180, 24], 15, [114, 223, 58, 6, 1.08], small)
  const speed = caption('value', '', [18, 31, 182, 54], 46, [153, 275, 224, -6, 1.02], mono)
  caption('unit', 'RPM', [194, 47, 54, 32], 17, [300, 234, 81, 11, 1.11], { ...mono, ...small })
  const percent = caption('load', '', [244, 36, 68, 40], 20, [374, 277, 178, 10, 1.12], {
    ...mono,
    color: orange,
    align: 'right',
  })
  const scale = piece(
    'scale',
    { en: 'Speed bar', zh: '转速条' },
    [20, 90, 296, 26],
    [226, 333, 36, 4, 1.08, -15, 22],
  )
  const bars = Array.from({ length: 40 }, (_, i) => {
    const x = i * 7.37
    box(scale.root, x, 0, 5.1, 17, 0x344958)
    return box(scale.root, x, 0, 5.1, 17, i < 32 ? cyan : orange)
  })
  for (let j = 0; j <= 4; j++) {
    const x = j * 73.2
    box(scale.root, x, 21, 1, 5, 0x8196a6)
    caption(
      'tick' + j,
      j ? j * 4 + 'k' : '0',
      [20 + x - (j === 4 ? 28 : j === 0 ? 1 : 14), 116, 30, 18],
      12,
      [69 + j * 76, 379 - j * 4, 100 + j * 17, j % 2 ? -6 : 8, 1.34],
      { ...small, ...mono, bold: false, align: j === 4 ? 'right' : j === 0 ? 'left' : 'center' },
    )
  }
  return (state: Readings) => {
    title.set()
    speed.set(rpmFormat.format(state.speed))
    percent.set(state.percent + '%')
    bars.forEach((item, i) => {
      item.visible = i < Math.round(state.percent * 0.4)
    })
  }
}

export function meter({ piece, caption }: Section, isPower: boolean) {
  const x = isPower ? 0 : 218
  const color = isPower ? cyan : orange
  const base = piece('plate', plate, [0, 0, 161, 105], [x + 127, 448, -250, isPower ? 10 : -12, 0.8])
  casing(base.root)
  const title = caption(
    'title',
    isPower ? power : temp,
    [15, 10, 130, 25],
    15,
    [x + 72, 418, 57, -6, 1.04],
    small,
  )
  const value = caption('value', '', [14, 35, 65, 39], 32, [x + 83, 465, 180, 6, 1.08], mono)
  const unit = caption(
    'unit',
    isPower ? 'kW' : '°C',
    [73, 43, 32, 25],
    16,
    [x + 156, 492, 115, -10, 1.12],
    small,
  )
  const gauge = piece(
    'gauge',
    { en: 'Gauge', zh: '表盘' },
    [98, 25, 52, 52],
    [x + 180, 423, -10, -12, 1.09],
  )
  const dial = shape(gauge.root, 26, 26)
  const symbol = piece('icon', icon, [111, 36, 26, 30], [x + 201, 465, 195, 12, 1.21])
  if (isPower) polygon(symbol.root, [16, 2, 4, 17, 12, 17, 9, 29, 22, 12, 14, 12], color)
  else {
    const g = shape(symbol.root, 13, 15)
    outline(g, [-3, 5, -3, -9, 0, -12, 3, -9, 3, 5], color, 2)
    arc(g, 0, 8, 5, 0, 2 * Math.PI, color, 2)
  }
  return (state: Readings) => {
    title.set()
    value.set(String(isPower ? state.power : state.temp))
    unit.root.x = value.root.x + value.root.width - 17
    dial.clear()
    const v = isPower ? state.power / 1000 : state.temp / 110
    arc(dial, 0, 0, 23, 2.4, 7.02, 0x354d5b, 4)
    arc(dial, 0, 0, 23, 2.4, 2.4 + 4.62 * v, color, 4)
  }
}

export function modes({ piece, caption }: Section) {
  casing(piece('plate', plate, [0, 0, 334, 108], [231, 559, -378, -4, 0.75, 21, -12]).root)
  const title = caption('title', mode, [18, 9, 260, 24], 15, [101, 522, 54, 3, 1.05], small)
  const items = presets.map((preset, i) => {
    const action = { type: 'mode', index: i } as const
    const name = { en: preset.label.en + ' button', zh: preset.label.zh + '按钮' }
    const button = piece(
      'button' + i,
      name,
      [16 + i * 102, 43, 98, 48],
      [88 + i * 135, 568 - i * 11, -80, i % 2 ? -9 : 7, 0.8],
      action,
    )
    bevel(button.root, 0, 0, 98, 48, 7, 0x273c4c)
    const active = bevel(button.root, 0, 0, 98, 48, 7, orange)
    const label = caption(
      'label' + i,
      preset.label,
      [17 + i * 102, 43, 96, 48],
      17,
      [137 + i * 130, 603 - i * 9, 140 + i * 12, i % 2 ? 8 : -6, 0.98],
      { align: 'center', action },
    )
    const highlight = box(label.paper, 0, 0, 1, 48, orange)
    return { active, label, highlight }
  })
  return (current: number) => {
    title.set()
    items.forEach(({ active, label, highlight }, i) => {
      label.set()
      label.field.textColor = current === i ? dark : white
      highlight.scaleX = label.root.width
      active.visible = highlight.visible = i === current
    })
  }
}

export function selector({ piece, caption }: Section, i: number) {
  const action = { type: 'component', index: i } as const
  const y = 183 + i * 119
  const tilt = [7, -8, 6][i]
  const dx = [0, -7, 12][i]
  const base = piece('plate', plate, [0, 0, 334, 74], [dx + 1218, y, -310, tilt, 0.8, -7, -23], action)
  casing(base.root)
  const active = group(base.root, 0, 0, 334, 74)
  casing(active, orange, 0x302b27)
  box(active, 328, 16, 5, 38, orange)
  const symbol = piece('icon', icon, [16, 10, 54, 54], [dx + 1070, y - 8, 131, -tilt, 1.31], action)
  const idleIcon = group(symbol.root)
  const activeIcon = group(symbol.root)
  partIcon(idleIcon, i, muted)
  partIcon(activeIcon, i, orange)
  const title = caption('title', names[i], [87, 11, 160, 27], 20, [dx + 1187, y - 35, 196, tilt, 1.18], {
    action,
  })
  caption(
    'code',
    ['R–01', 'S–02', 'B–03'][i],
    [88, 40, 140, 21],
    14,
    [dx + 1281, y + 30, 93, -tilt, 1.3],
    { ...small, ...mono, bold: false, action },
  )
  const arrow = piece(
    'arrow',
    { en: 'Arrow', zh: '箭头' },
    [287, 26, 17, 22],
    [dx + 1385, y - 6, 67, tilt, 1.53],
    action,
  )
  stroke(arrow.root, [5, 5, 12, 11, 5, 17], muted, 2)
  return (selected: number) => {
    active.visible = activeIcon.visible = i === selected
    idleIcon.visible = !active.visible
    title.set()
    title.field.textColor = active.visible ? 0xff995f : white
  }
}

export function trace({ piece, caption }: Section) {
  casing(piece('plate', plate, [0, 0, 334, 118], [1217, 541, -370, -8, 0.79, -13, -20]).root)
  const title = caption('title', vibration, [20, 11, 143, 25], 15, [1083, 497, 95, 7, 1.12], small)
  const reading = caption('value', '', [163, 9, 99, 28], 18, [1225, 507, 209, -8, 1.35], {
    ...mono,
    color: cyan,
    align: 'right',
  })
  caption('unit', 'mm/s', [262, 9, 52, 28], 18, [1342, 490, 101, -3, 1.16], {
    ...mono,
    color: cyan,
    align: 'right',
  })
  const grid = piece(
    'grid',
    { en: 'Grid', zh: '网格' },
    [19, 46, 296, 57],
    [1200, 580, -108, 6, 0.94, -20, -17],
  )
  box(grid.root, 0, 0, 296, 57, 0x0d1923)
  for (let i = 1; i < 12; i++) box(grid.root, i * 24.65, 0, 1, 57, 0x1c3342)
  for (let i = 0; i < 3; i++) box(grid.root, 0, 14 + i * 14, 296, 1, 0x263c47)
  const wave = piece(
    'curve',
    { en: 'Waveform', zh: '波形' },
    [20, 46, 296, 57],
    [1194, 557, 151, -7, 1.06],
  )
  const plot = shape(wave.root, 0, 28)
  return (time: number, current: number, selected: number, rms: number) => {
    title.set()
    reading.set(rms.toFixed(2))
    plot.clear()
    outline(plot, waveform(time, current, selected, rms), cyan, 1.7)
  }
}
