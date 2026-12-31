import { msg } from '../../lib/messages'
import { t } from '../../lib/language'
import type { Point } from '../../lib/demo'
import { blue, box, group, ink, label, polygon } from '../../lib/ui'
import type { LandmarkId } from './landmarks'

const barWidth = 432
const barHeight = 54
const start = 67
const length = 283
type Control = 'play' | 'speed' | 'seek' | 'reset' | 'close' | 'detail'

function inGroup(p: Point, g: eui.Group) {
  return g.visible && p.x >= g.x && p.x <= g.x + g.width && p.y >= g.y && p.y <= g.y + g.height
}

export function controls(parent: eui.Group) {
  const root = group(parent)
  const bar = group(root, 0, 0, barWidth, barHeight)
  box(bar, 0, 4, barWidth, barHeight, ink, 27, 0.1)
  box(bar, 0, 0, barWidth, barHeight, 0xffffff, 27, 0.97, 0xd4e3f3, 1)
  const hoverPlay = box(bar, 8, 6, 42, 42, 0xe7f0ff, 21)
  const hoverSpeed = box(bar, 369, 7, 54, 40, 0xe7f0ff, 20)
  const pause = group(bar)
  for (const x of [21, 32]) box(pause, x, 18, 6, 18, ink, 2)
  const play = polygon(bar, [23, 16, 40, 27, 23, 38], ink)
  box(bar, start, 24, length, 6, 0xd7e4f6, 3)
  const fill = box(bar, start, 24, length, 6, blue, 3)
  const knob = group(bar)
  box(knob, -10, 17, 20, 20, 0xffffff, 10)
  box(knob, -8, 19, 16, 16, blue, 8)
  const tip = group(bar)
  box(tip, -31, -39, 62, 30, ink, 9, 0.9)
  const clock = label(tip, '', -31, -39, 62, 30, 14, 0xffffff, true)
  const speedLabel = label(bar, '', 366, 0, 60, barHeight, 18, ink, true)

  const reset = group(root, 0, 0, 54, 54)
  box(reset, 0, 4, 54, 54, ink, 27, 0.1)
  box(reset, 0, 0, 54, 54, 0xffffff, 27, 0.97)
  const hoverReset = box(reset, 5, 5, 44, 44, 0xe7f0ff, 22)
  for (const x of [17, 35])
    for (const y of [17, 35]) {
      box(reset, x, y === 17 ? 17 : 30, 2, 7, ink, 1)
      box(reset, x === 17 ? 17 : 30, y, 7, 2, ink, 1)
    }
  box(reset, 23, 23, 8, 8, blue, 4)

  const detail = group(root, 34, 0, 268, 153)
  box(detail, 0, 5, 268, 153, ink, 20, 0.1)
  box(detail, 0, 0, 268, 153, 0xffffff, 20, 0.97)
  box(detail, 21, 25, 4, 21, blue, 2)
  const title = label(detail, '', 36, 15, 175, 40, 22, ink, true, 'left')
  const description = label(detail, '', 22, 57, 232, 30, 16, 0x47596f, false, 'left')
  const closeTint = box(detail, 217, 15, 36, 36, 0xe7f0ff, 18)
  label(detail, '×', 217, 14, 36, 36, 25, ink)
  const backTint = box(detail, 21, 96, 226, 38, 0xe7f0ff, 11)
  const back = label(detail, t(msg.overview), 21, 96, 226, 38, 16, blue, true)

  function locate(p: Point): Control | undefined {
    if (!root.visible) return
    if (inGroup(p, detail)) {
      const x = p.x - detail.x,
        y = p.y - detail.y
      if ((x >= 217 && y <= 52) || (x >= 21 && x <= 247 && y >= 95 && y <= 135)) return 'close'
      return 'detail'
    }
    if (inGroup(p, reset)) return 'reset'
    if (!inGroup(p, bar)) return
    if (p.x < bar.x + 55) return 'play'
    if (p.x > bar.x + 365) return 'speed'
    return 'seek'
  }

  function hover(p?: Point) {
    const target = p && locate(p)
    hoverPlay.visible = target === 'play'
    hoverSpeed.visible = target === 'speed'
    hoverReset.visible = target === 'reset'
    closeTint.visible = !!p && target === 'close' && p.y - detail.y < 52
    backTint.alpha = target === 'close' && !closeTint.visible ? 1 : 0.65
    return target
  }
  hover()

  function select(id?: LandmarkId) {
    back.text = t(msg.overview)
    detail.visible = !!id
    if (!id) return
    title.text = t(id === 'tram' ? msg.tramTitle : msg.roof)
    description.text = t(id === 'tram' ? msg.tramInfo : msg.roofInfo)
  }

  function layout(w: number, h: number) {
    root.width = w
    root.height = h
    bar.x = (w - barWidth) / 2
    bar.y = h - Math.min(85, Math.max(72, h * 0.135))
    reset.x = bar.x + barWidth + 12
    reset.y = bar.y
    detail.y = (h - detail.height) / 2
  }

  function update(
    time: number,
    duration: number,
    playing: boolean,
    speed: number,
    scrubbing: boolean,
    moved: boolean,
  ) {
    reset.visible = moved
    play.visible = !playing
    pause.visible = playing
    fill.scaleX = time / duration
    knob.x = start + length * fill.scaleX
    tip.visible = scrubbing
    if (scrubbing) {
      tip.x = knob.x
      clock.text = `${time.toFixed(1)} s`
    }
    speedLabel.text = `${speed}×`
  }

  return {
    root,
    layout,
    locate,
    hover,
    select,
    update,
    seek: (p: Point) => Math.max(0, Math.min(1, (p.x - bar.x - start) / length)),
    bounds: () => (root.visible ? { x: bar.x, y: bar.y, width: barWidth, height: barHeight } : null),
    state: () => ({
      y: bar.y + barHeight / 2,
      play: bar.x + 29,
      start: bar.x + start,
      end: bar.x + start + length,
      speed: bar.x + 396,
      reset: reset.visible ? reset.x + 27 : null,
    }),
  }
}
