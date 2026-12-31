import { group, box, stroke, polygon } from '../../lib/ui'
import type { Point } from '../../lib/demo'
import { t } from '../../lib/language'
import { casing } from './graphics'
import { cyan, dark, orange, white, text, muted } from './pieces'
import { cues, phaseAt, dockedCount } from './motion'

const phases = {
  flat: { en: '2D interface', zh: '2D 界面' },
  burst: { en: 'Separation', zh: '组件分离' },
  spread: { en: 'Exploded view', zh: '分解视图' },
  return: { en: 'Reassembly', zh: '逐件归位' },
}
const pause = { en: 'Pause', zh: '暂停' }
const play = { en: 'Play', zh: '播放' }
const replay = { en: 'Replay', zh: '重播' }
export const track = { x: 228, y: 642, w: 984, h: 68, start: 341, length: 450 }

export function timeline(parent: eui.Group, total: number) {
  const { x, y, w, h, start, length } = track
  const root = group(parent, x, y, w, h)
  casing(root, 0x577382, 0x10202d)
  const button = group(root, 11, 10, 145, 48)
  const base = polygon(button, [8, 0, 145, 0, 145, 40, 137, 48, 0, 48, 0, 8], orange)
  const hover = box(button, 0, 0, 145, 48, white, 0, 0.13)
  const bars = group(button)
  for (const u of [25, 34]) box(bars, u, 15, 5, 18, dark, 1)
  const triangle = polygon(button, [25, 14, 40, 24, 25, 34], dark)
  const title = text(button, '', 42, 0, 89, 48, 18, dark, true, 'center')
  const phase = text(root, '', 171, 0, 158, h, 17, white, true, 'center')
  const note = text(root, '', 168, 35, 166, 22, 13, muted, false, 'center')
  const orbit = { en: 'Drag to rotate', zh: '拖动旋转视角' }
  const line = 34
  box(root, start, line - 2, length, 4, 0x354d5f)
  const fill = box(root, start, line - 2, length, 4, cyan)
  for (let i = 0; i <= 40; i++) {
    const a = i % 4 === 0
    box(root, start + (i * length) / 40, a ? 43 : 44, 1, a ? 6 : 3, a ? 0x7699a7 : 0x46606f)
  }
  for (const time of [cues.burst, cues.hold, cues.return, cues.lock]) {
    const tx = start + (time / cues.end) * length
    polygon(root, [tx - 3, 19, tx + 3, 19, tx, 24], muted)
  }
  const handle = group(root, 0, line)
  polygon(handle, [-6, -10, 6, -10, 6, 6, 0, 12, -6, 6], white)
  box(handle, -2, -6, 4, 10, dark)
  const clock = text(root, '', 804, 0, 89, h, 18, white, true, 'center', true)
  box(root, 910, 16, 1, 36, 0x435969)
  const reset = box(root, 921, 12, 49, 44, white, 5, 0.12)
  stroke(root, [938, 26, 938, 42], white, 3)
  polygon(root, [954, 25, 954, 43, 941, 34], white)
  let over = ''
  function update(time: number, playing: boolean) {
    const p = phaseAt(time)
    phase.text = t(phases[p])
    note.text = p === 'spread' ? t(orbit) : p === 'return' ? dockedCount(time, total) + ' / ' + total : ''
    phase.y = note.text ? -10 : 0
    phase.textColor = p === 'flat' ? white : cyan
    clock.text = time.toFixed(1) + ' s'
    handle.x = start + (time / cues.end) * length
    fill.scaleX = time / cues.end
    triangle.visible = !playing
    bars.visible = playing
    title.text = t(playing ? pause : time >= cues.end ? replay : play)
    hover.visible = over === 'play'
    reset.visible = over === 'reset'
  }
  function locate(p: Point) {
    if (!root.visible || p.x < x || p.x > x + w || p.y < y || p.y > y + h) return
    const dx = p.x - x
    if (dx > 918) return 'reset'
    if (dx < 160) return 'play'
    if (dx > start - 15 && dx < start + length + 15) return 'seek'
    return 'rail'
  }
  return {
    root,
    update,
    locate,
    hover(p: Point) {
      over = locate(p) ?? ''
      base.alpha = over === 'play' ? 0.9 : 1
    },
    seek: (p: Point) => Math.max(0, Math.min(1, (p.x - x - start) / length)) * cues.end,
  }
}
