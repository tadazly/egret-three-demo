import { msg } from '../../lib/messages'
import { ModelAsset } from 'egret-three-adapter/core'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { asset, type Gesture, type Mount, type Point } from '../../lib/demo'
import { box, group } from '../../lib/ui'
import { bar, card, counts, drawBar, drawCard, drawDetail, panel } from './album'
import meadowUrl from './meadow.webp'
import { addFace, bindFox, motions } from './preview'

async function image(url: string) {
  const source = new Image()
  source.src = url
  await source.decode()
  return source
}

const clamp = (x: number, max: number) => Math.min(Math.max(0, x), max)

function local(p: Point, root: eui.Group) {
  return { x: (p.x - root.x) / root.scaleX, y: (p.y - root.y) / root.scaleY }
}

function bounds(root: eui.Group) {
  return { x: root.x, y: root.y, width: root.width * root.scaleX, height: root.height * root.scaleY }
}

function tap(start: Point, run: () => void): Gesture {
  return {
    end: (p, cancelled) => {
      if (!cancelled && Math.hypot(p.x - start.x, p.y - start.y) < 6) run()
    },
  }
}

export const mount: Mount = async (ctx) => {
  const [forestImage, meadowImage, buffer] = await Promise.all([
    image(asset('art/forest.webp')),
    image(meadowUrl),
    fetch(asset('models/Fox.glb'), { signal: ctx.signal }).then((r) => {
      if (!r.ok) throw Error('狐狸模型加载失败')
      return r.arrayBuffer()
    }),
  ])
  ctx.signal.throwIfAborted()
  const gltf = await new GLTFLoader().parseAsync(buffer, '')
  addFace(gltf.scene)
  const model = new ModelAsset(gltf)
  ctx.defer(() => model.dispose())
  ctx.signal.throwIfAborted()

  function texture(source: HTMLImageElement) {
    const result = new egret.Texture()
    result.bitmapData = new egret.BitmapData(source)
    ctx.defer(() => result.dispose())
    return result
  }
  const meadow = texture(meadowImage)
  const forest = new egret.Bitmap(texture(forestImage))
  ctx.root.addChild(forest)
  const viewport = group(ctx.root)
  // 由 EUI 的 IViewport 同时移动卡面和 Three 视口。E3A 从 scrollRect 推导裁剪范围。
  viewport.scrollEnabled = true
  const tools = drawBar(ctx.root)
  const veil = box(ctx.root, 0, 0, 100, 100, 0x221a0a, 0, 0.52)
  const cards: Array<ReturnType<typeof drawCard> & { fox: ReturnType<typeof bindFox> }> = []
  type Detail = ReturnType<typeof drawDetail> & {
    fox: ReturnType<typeof bindFox>
    motion: number
    yaw: number
  }
  let detail: Detail | undefined
  let w = 0,
    h = 0,
    scale = 1,
    gap = 0,
    top = 0,
    pitch = 0
  let maxScroll = 0,
    target = 0,
    thumb = 0,
    selected = 2,
    hovered = -1
  let showUI = true,
    showFox = true

  function closeDetail() {
    if (!detail) return
    detail.fox.dispose()
    ctx.root.removeChild(detail.root)
    detail = undefined
    syncVisibility()
  }
  function removeCard() {
    const item = cards.pop()!
    item.fox.dispose()
    viewport.removeChild(item.root)
  }
  ctx.defer(() => {
    closeDetail()
    while (cards.length) removeCard()
  })

  // #region 增减模型实例
  function setCount(count: number) {
    if (cards.length === count) return
    while (cards.length > count) removeCard()
    while (cards.length < count) {
      const index = cards.length
      const item = drawCard(viewport, meadow, index)
      cards.push({ ...item, fox: bindFox(ctx, model, item.slot, index) })
    }
    selected = Math.min(selected, count - 1)
    if (w) layout(w, h)
  }
  // #endregion

  function syncVisibility() {
    forest.visible = showUI
    tools.root.visible = showUI
    veil.visible = !!detail && showUI
    viewport.visible = !detail || showUI
    if (detail) {
      detail.skin.visible = showUI
      detail.slot.visible = showFox
    }
    cards.forEach((item, index) => {
      item.skin.visible = showUI
      item.slot.visible = showFox
      item.active.visible = index === selected
    })
  }

  // #region 更新滚动区域和卡片可见性
  function scrollTo(offset: number) {
    hovered = -1
    viewport.scrollH = clamp(offset, maxScroll)
    tools.move(maxScroll ? viewport.scrollH / maxScroll : 0, thumb)
    for (const item of cards) {
      const left = item.root.x - viewport.scrollH
      item.root.visible = left < w && left + card.w * scale > 0
    }
  }
  // #endregion

  function placeDetail() {
    if (!detail) return
    const s = Math.min((w * 0.82) / panel.w, (h * 0.9) / panel.h)
    detail.root.scaleX = detail.root.scaleY = s
    detail.root.x = (w - s * panel.w) / 2
    detail.root.y = (h - s * panel.h) / 2
  }

  function openDetail(index: number) {
    const popup = drawDetail(ctx.root, meadow, index)
    const fox = bindFox(ctx, model, popup.slot, index, true)
    selected = index
    detail = { ...popup, fox, motion: index % motions.length, yaw: 0 }
    detail.select(detail.motion)
    syncVisibility()
    placeDetail()
  }

  function layout(width: number, height: number) {
    const scroll = pitch ? viewport.scrollH / pitch : 0
    w = width
    h = height
    const cover = Math.max(w / forestImage.width, h / forestImage.height)
    forest.scaleX = forest.scaleY = cover
    forest.x = (w - forestImage.width * cover) / 2
    forest.y = (h - forestImage.height * cover) / 2
    viewport.width = w
    viewport.height = h
    veil.scaleX = w / 100
    veil.scaleY = h / 100

    scale = Math.min(w / 1350, h / 630)
    pitch = (card.w + card.gap) * scale
    const rowWidth = pitch * cards.length - card.gap * scale
    gap = Math.max(100 * scale, (w - rowWidth) / 2)
    const unit = Math.min(1, scale)
    top = (h - card.h * scale - (bar.h + 36) * unit) * 0.63
    cards.forEach(({ root }, i) => {
      root.scaleX = root.scaleY = scale
      root.x = gap + pitch * i
      root.y = top
    })
    tools.root.scaleX = tools.root.scaleY = unit
    tools.root.x = (w - bar.w * unit) / 2
    tools.root.y = top + card.h * scale + 36 * unit
    maxScroll = Math.max(0, 2 * gap + rowWidth - w)
    thumb = Math.max(28, (bar.length * w) / (maxScroll + w))
    tools.setCount(cards.length, thumb)
    scrollTo(scroll * pitch)
    target = viewport.scrollH
    placeDetail()
    syncVisibility()
  }

  function cardIndex(p: Point) {
    if (p.y < top || p.y > top + scale * card.h) return -1
    const x = p.x + viewport.scrollH - gap
    if (x < 0 || x % pitch > scale * card.w) return -1
    const index = Math.floor(x / pitch)
    return index < cards.length ? index : -1
  }
  function inBar(p: Point) {
    const { x, y } = local(p, tools.root)
    return x >= 0 && x <= bar.w && y >= 0 && y <= bar.h
  }
  function useBar(p: Point): Gesture | void {
    const { x } = local(p, tools.root)
    if (x >= bar.options) {
      const choice = counts[Math.floor((x - bar.options) / bar.step)]
      if (choice) return tap(p, () => setCount(choice))
    } else if (x < 382 && maxScroll > 0) {
      const pos = x - bar.track
      if (pos < 0 || pos > bar.length) {
        return tap(p, () => {
          target = clamp(target + Math.sign(pos) * pitch, maxScroll)
        })
      }
      const from = ((bar.length - thumb) * viewport.scrollH) / maxScroll
      const grab = pos >= from && pos <= from + thumb ? pos - from : thumb / 2
      const move = (point: Point) => {
        const next = local(point, tools.root).x - bar.track - grab
        target = clamp((next / (bar.length - thumb)) * maxScroll, maxScroll)
        scrollTo(target)
      }
      move(p)
      return { move }
    }
  }
  function useDetail(p: Point, modal: Detail): Gesture | void {
    const { x, y } = local(p, modal.root)
    if (x < 0 || y < 0 || x > panel.w || y > panel.h || (x > panel.w - 68 && y < 68)) {
      return tap(p, closeDetail)
    }
    if (x >= 176 && x < 560 && y >= 473 && y <= 537) {
      return tap(p, () => {
        if (detail !== modal) return
        modal.motion = Math.floor((x - 176) / 128)
        modal.select(modal.motion)
        modal.fox.play(modal.motion)
      })
    }
    const yaw = modal.yaw
    return {
      move(point) {
        modal.yaw = yaw + (point.x - p.x) * 0.011
        modal.fox.turn(modal.yaw)
      },
    }
  }

  setCount(counts[0])
  return {
    description: msg.foxInfo,
    translate() {
      tools.translate()
      cards.forEach((card) => card.translate())
      detail?.translate()
    },
    layout,
    frame(dt) {
      const diff = target - viewport.scrollH
      const step = 1 - Math.exp(-18 * dt)
      if (diff) scrollTo(Math.abs(diff) < 0.2 ? target : viewport.scrollH + diff * step)
      cards.forEach(({ root }, i) => {
        if (!root.visible) return
        const y = top - (i === hovered && showUI && !detail ? 7 * scale : 0)
        if (y !== root.y) root.y = Math.abs(y - root.y) < 0.2 ? y : root.y + (y - root.y) * step
      })
    },
    layers({ three, hud }) {
      showUI = hud
      showFox = three
      syncVisibility()
    },
    hover(p) {
      if (!showUI) return
      if (detail) {
        const { x, y } = local(p, detail.root)
        return x > 0 && x < panel.w && y > 68 && y < 470 ? 'grab' : 'pointer'
      }
      hovered = cardIndex(p)
      if (inBar(p) || hovered >= 0) return 'pointer'
      return 'grab'
    },
    pointer(p) {
      hovered = -1
      if (!showUI) return
      if (detail) return useDetail(p, detail)
      if (inBar(p)) return useBar(p)
      const index = cardIndex(p)
      const start = viewport.scrollH
      target = start
      let dragged = false
      return {
        move(point) {
          if (Math.hypot(point.x - p.x, point.y - p.y) > 5) dragged = true
          if (dragged) {
            target = clamp(start + p.x - point.x, maxScroll)
            scrollTo(target)
          }
        },
        end(point, cancelled) {
          if (!cancelled && !dragged && index >= 0 && cardIndex(point) === index) openDetail(index)
        },
      }
    },
    wheel(_point, deltaY) {
      if (showUI && !detail) target = clamp(target + (deltaY * pitch) / 120, maxScroll)
    },
    escape: closeDetail,
    instances: () => cards.length + Number(!!detail),
    state: () => ({
      count: cards.length,
      visible: cards.filter((c) => c.root.visible).length,
      scroll: viewport.scrollH,
      maxScroll,
      selected,
      detail: detail ? motions[detail.motion].clip : null,
      yaw: detail?.yaw ?? 0,
    }),
    parts: [
      {
        name: msg.cards,
        kind: 'EUI',
        api: 'eui.Group.scrollH',
        source: { file: 'index.ts', section: '更新滚动区域和卡片可见性' },
        bounds: () => (showUI ? { x: 0, y: top, width: w, height: card.h * scale } : null),
      },
      {
        name: msg.skeleton,
        kind: 'Three',
        api: 'mixer.update()',
        source: { file: 'preview.ts', section: '仅在视口可见时推进骨骼动画' },
        bounds() {
          if (!showFox) return null
          const item = detail ?? cards.find((c) => c.root.x >= viewport.scrollH && c.root.visible)
          if (!item) return null
          const { x, y, width, height } = bounds(item.slot)
          const s = item.root.scaleX
          return {
            x: item.root.x + x * s - (detail ? 0 : viewport.scrollH),
            y: item.root.y + y * s,
            width: width * s,
            height: height * s,
          }
        },
      },
      {
        name: msg.instanceCount,
        kind: 'EUI',
        api: 'setCount()',
        source: { file: 'index.ts', section: '增减模型实例' },
        bounds: () => (showUI ? bounds(tools.root) : null),
      },
    ],
  }
}
