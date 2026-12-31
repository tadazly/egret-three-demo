import { blue, box, group, ink, label, polygon, stroke } from './ui'
import type { Point } from './demo'
import { msg } from './messages'
import { t } from './language'

export const titles = {
  robot: msg.robot,
  tokyo: msg.tokyo,
  fox: msg.fox,
  shoe: msg.shoe,
  assembly: msg.assembly,
}
export type Route = keyof typeof titles
export const routes = Object.keys(titles) as Route[]
export const navHeight = 68

/** E3A 字标以矢量轮廓绘制，避免系统字体差异。 */
function logo(parent: eui.Group) {
  const mark = group(parent, 36, 21, 85, 26)
  const path = (points: number[], fill = 0x124fe5) =>
    polygon(
      mark,
      points.map((n, i) => (i % 2 ? n : n + (26 - points[i + 1]) * 0.28)),
      fill,
    )
  path([0, 0, 25, 0, 25, 6, 8, 6, 8, 10, 22, 10, 22, 16, 8, 16, 8, 20, 25, 20, 25, 26, 0, 26])
  path([
    27, 6, 27, 4, 31, 0, 48, 0, 52, 4, 52, 10, 49, 13, 52, 16, 52, 22, 48, 26, 31, 26, 27, 22, 27, 19,
    35, 19, 35, 20, 44, 20, 44, 16, 35, 16, 35, 10, 44, 10, 44, 6, 35, 6, 35, 7,
  ])
  path([53, 26, 64, 0, 75, 0, 83, 26, 74, 26, 73, 21, 63, 21, 61, 26])
  path([65, 15, 69, 6, 71.5, 15], 0xffffff)
}

export function navigation(parent: egret.DisplayObjectContainer, inspect: () => void) {
  const bar = group(parent, 0, 0, 1440, navHeight)
  box(bar, 0, 0, 1440, navHeight, 0xffffff)
  box(bar, 0, navHeight - 1, 1440, 1, 0xe6eaf1)
  logo(bar)
  const tabs = routes.map((route, i) => {
    const x = 720 + (i - routes.length / 2) * 158
    const item = group(bar, x, 0, 158, navHeight)
    const title = label(item, t(titles[route]), 0, 0, 158, navHeight - 2, 18, ink, true)
    const line = box(item, 39, navHeight - 4, 80, 4, blue, 2)
    item.touchEnabled = true
    item.touchChildren = false
    item.addEventListener(
      egret.TouchEvent.TOUCH_TAP,
      () => {
        location.hash = route
      },
      item,
    )
    return { item, title, line, route }
  })
  const toggle = group(bar, 1282, 14, 124, 40)
  const bg = box(toggle, 0, 0, 124, 40, 0xe7efff, 12)
  stroke(toggle, [23, 14, 17, 20, 23, 26], blue, 2.5)
  stroke(toggle, [34, 14, 40, 20, 34, 26], blue, 2.5)
  stroke(toggle, [31, 12, 26, 28], blue, 2.5)
  const inspectLabel = label(toggle, t(msg.inspect), 44, 0, 70, 40, 17, blue, true)
  toggle.touchEnabled = true
  toggle.touchChildren = false
  toggle.addEventListener(egret.TouchEvent.TOUCH_TAP, inspect, toggle)

  let route: Route
  let active = false
  function hover(p?: Point) {
    const onBar = p && p.y >= 0 && p.y < navHeight
    const onInspect =
      onBar && p.x >= toggle.x && p.x <= toggle.x + toggle.width && p.y >= 14 && p.y <= 54
    bg.alpha = active || onInspect ? 1 : 0.68
    let pointer = onInspect
    for (const tab of tabs) {
      const over = onBar && p.x >= tab.item.x && p.x <= tab.item.x + 158
      tab.title.textColor = over || route === tab.route ? blue : ink
      tab.line.visible = route === tab.route
      if (over) pointer = true
    }
    return pointer ? 'pointer' : 'default'
  }

  return {
    hover,
    update(next: Route, open: boolean) {
      route = next
      active = open
      for (const tab of tabs) tab.title.text = t(titles[tab.route])
      inspectLabel.text = t(msg.inspect)
      hover()
    },
  }
}
