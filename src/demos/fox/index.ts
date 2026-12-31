import { msg } from '../../lib/messages'
import { ModelAsset } from 'egret-three-adapter/core'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { asset, type Gesture, type Mount, type Point } from '../../lib/demo'
import { box } from '../../lib/ui'
import { bar, card, cardSlot, counts, drawBar, drawCard, drawDetail, panel } from './album'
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

  type Entry = { slot: eui.Group; fox: ReturnType<typeof bindFox> }
  type Detail = ReturnType<typeof drawDetail> & Entry & {
    motion: number
    yaw: number
  }
  let detail: Detail | undefined
  let w = 0,
    h = 0,
    scale = 1,
    top = 0,
    pitch = 0
  let maxScroll = 0,
    target = 0,
    thumb = 0,
    hovered = -1
  let showUI = true,
    showFox = true

  // #region 增减模型实例
  const cards = new eui.ArrayCollection()
  function removeCard() {
    const item: Entry = cards.removeItemAt(cards.length - 1)
    item.fox.dispose()
    item.slot.parent?.removeChild(item.slot)
  }

  function setCount(count: number) {
    if (cards.length === count) return
    const selected = viewport.selectedIndex
    while (cards.length > count) removeCard()
    while (cards.length < count) {
      const slot = cardSlot()
      cards.addItem({ slot, fox: bindFox(ctx, model, slot, cards.length) })
    }
    viewport.selectedIndex = Math.min(selected, count - 1)
    if (w) layout(w, h)
  }
  // #endregion

  // #region 用 ItemRenderer 复用卡面
  // 卡面随列表回收，视口和动画进度属于数据项。滚动回来时把原来的视口移到新卡面。
  class FoxRenderer extends eui.ItemRenderer {
    declare data: Entry
    readonly face = drawCard(this, meadow)

    constructor() {
      super()
      this.touchChildren = false
      this.resize()
    }

    resize() {
      this.width = card.w * scale
      this.height = card.h * scale
      this.face.root.scaleX = this.face.root.scaleY = scale
    }

    protected dataChanged() {
      this.face.root.y = 0
      this.face.setLabel(this.itemIndex)
      this.face.preview.removeChildren()
      this.face.preview.addChild(this.data.slot)
      this.refresh()
    }

    refresh() {
      this.face.skin.visible = showUI
      this.face.active.visible = this.itemIndex === viewport.selectedIndex
      this.data.slot.visible = showFox
    }
  }

  // #endregion

  // #region 在 Scroller 中滚动虚拟列表
  const row = new eui.HorizontalLayout()
  const viewport = new eui.List()
  viewport.layout = row
  viewport.useVirtualLayout = true
  viewport.itemRenderer = FoxRenderer
  viewport.dataProvider = cards
  viewport.addEventListener(
    eui.ItemTapEvent.ITEM_TAP,
    (event: eui.ItemTapEvent) => {
      if (showUI && !detail) openDetail(event.itemIndex)
    },
    viewport,
  )

  // Scroller 管理拖动、惯性和 scrollRect，E3A 沿列表的裁剪范围绘制每个模型。
  const scroller = new eui.Scroller()
  scroller.scrollPolicyV = eui.ScrollPolicy.OFF
  scroller.bounces = false
  scroller.viewport = viewport
  scroller.addEventListener(
    egret.Event.CHANGE,
    () => {
      target = viewport.scrollH
      syncThumb()
    },
    scroller,
  )
  ctx.root.addChild(scroller)
  // #endregion

  const tools = drawBar(ctx.root)
  const veil = box(ctx.root, 0, 0, 100, 100, 0x221a0a, 0, 0.52)

  function rendererAt(index: number) {
    return viewport.getChildAt(index) as FoxRenderer
  }

  function rendered() {
    const result: FoxRenderer[] = []
    for (let i = 0; i < viewport.numChildren; i++) {
      const item = rendererAt(i)
      if (item.visible) result.push(item)
    }
    return result.sort((a, b) => a.itemIndex - b.itemIndex)
  }

  function closeDetail() {
    if (!detail) return
    detail.fox.dispose()
    ctx.root.removeChild(detail.root)
    detail = undefined
    syncVisibility()
  }

  ctx.defer(() => {
    scroller.stopAnimation()
    closeDetail()
    while (cards.length) removeCard()
  })

  function syncVisibility() {
    forest.visible = showUI
    tools.root.visible = showUI
    veil.visible = !!detail && showUI
    scroller.visible = !detail || showUI
    scroller.touchEnabled = scroller.touchChildren = showUI && !detail
    if (detail) {
      detail.skin.visible = showUI
      detail.slot.visible = showFox
    }
    for (const item of rendered()) item.refresh()
  }

  function syncThumb() {
    hovered = -1
    tools.move(maxScroll ? viewport.scrollH / maxScroll : 0, thumb)
  }

  function scrollTo(offset: number) {
    viewport.scrollH = clamp(offset, maxScroll)
    viewport.validateNow()
    syncThumb()
  }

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
    detail = { ...popup, fox, motion: index % motions.length, yaw: 0 }
    detail.select(detail.motion)
    syncVisibility()
    placeDetail()
  }

  function layout(width: number, height: number) {
    scroller.stopAnimation()
    const scroll = pitch ? viewport.scrollH / pitch : 0
    w = width
    h = height
    const cover = Math.max(w / forestImage.width, h / forestImage.height)
    forest.scaleX = forest.scaleY = cover
    forest.x = (w - forestImage.width * cover) / 2
    forest.y = (h - forestImage.height * cover) / 2
    scroller.width = w
    scroller.height = h
    veil.scaleX = w / 100
    veil.scaleY = h / 100

    scale = Math.min(w / 1350, h / 630)
    pitch = (card.w + card.gap) * scale
    const rowWidth = pitch * cards.length - card.gap * scale
    row.paddingLeft = row.paddingRight = Math.max(100 * scale, (w - rowWidth) / 2)
    const unit = Math.min(1, scale)
    top = (h - card.h * scale - (bar.h + 36) * unit) * 0.63
    row.paddingTop = top
    row.gap = card.gap * scale
    row.clearVirtualLayoutCache()
    row.setTypicalSize(card.w * scale, card.h * scale)
    for (let i = 0; i < viewport.numChildren; i++) rendererAt(i).resize()
    // 缩短列表或窗口变宽时，旧偏移可能已越过最后一项。先校正再布局，避免一次创建所有卡面。
    const limit = Math.max(0, Math.ceil(rowWidth + row.paddingLeft + row.paddingRight) - w)
    viewport.scrollH = clamp(scroll * pitch, limit)
    scroller.validateNow()
    tools.root.scaleX = tools.root.scaleY = unit
    tools.root.x = (w - bar.w * unit) / 2
    tools.root.y = top + card.h * scale + 36 * unit
    maxScroll = Math.max(0, viewport.contentWidth - w)
    thumb = Math.max(28, (bar.length * w) / (maxScroll + w))
    tools.setCount(cards.length, thumb)
    scrollTo(scroll * pitch)
    target = viewport.scrollH
    placeDetail()
    syncVisibility()
  }

  function cardIndex(p: Point) {
    if (p.y < top || p.y > top + scale * card.h) return -1
    const x = p.x + viewport.scrollH
    return rendered().find((item) => x >= item.x && x < item.x + item.width)?.itemIndex ?? -1
  }
  function inBar(p: Point) {
    const { x, y } = local(p, tools.root)
    return x >= 0 && x <= bar.w && y >= 0 && y <= bar.h
  }
  function useBar(p: Point): Gesture | void {
    scroller.stopAnimation()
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
  viewport.selectedIndex = 2
  return {
    description: msg.foxInfo,
    translate() {
      tools.translate()
      for (const item of rendered()) item.face.setLabel(item.itemIndex)
      detail?.translate()
    },
    layout,
    frame(dt) {
      const diff = target - viewport.scrollH
      const step = 1 - Math.exp(-18 * dt)
      if (diff) scrollTo(Math.abs(diff) < 0.2 ? target : viewport.scrollH + diff * step)
      for (let i = 0; i < viewport.numChildren; i++) {
        const item = rendererAt(i)
        if (!item.visible) continue
        const { root } = item.face
        const y = item.itemIndex === hovered && showUI && !detail ? -7 * scale : 0
        if (y !== root.y) root.y = Math.abs(y - root.y) < 0.2 ? y : root.y + (y - root.y) * step
      }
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
      // 只保留浏览器的指针捕获，列表点击与拖动交由 EUI 处理。
      target = viewport.scrollH
      return {}
    },
    wheel(_point, deltaY) {
      if (showUI && !detail) {
        scroller.stopAnimation()
        target = clamp(target + (deltaY * pitch) / 120, maxScroll)
      }
    },
    escape: closeDetail,
    instances: () => cards.length + Number(!!detail),
    state() {
      const scroll = viewport.scrollH
      const visibleIndices = rendered()
        .filter((item) => item.x + item.width > scroll && item.x < scroll + w)
        .map((item) => item.itemIndex)
      return {
        count: cards.length,
        virtual: viewport.useVirtualLayout,
        renderers: viewport.numChildren,
        visible: visibleIndices.length,
        visibleIndices,
        scroll,
        maxScroll,
        selected: viewport.selectedIndex,
        detail: detail ? motions[detail.motion].clip : null,
        yaw: detail?.yaw ?? 0,
      }
    },
    parts: [
      {
        name: msg.cards,
        kind: 'EUI',
        api: 'eui.Scroller + eui.List',
        source: { file: 'index.ts', section: '在 Scroller 中滚动虚拟列表' },
        bounds: () => (showUI ? { x: 0, y: top, width: w, height: card.h * scale } : null),
      },
      {
        name: msg.cardRenderer,
        kind: 'EUI',
        api: 'eui.ItemRenderer',
        source: { file: 'index.ts', section: '用 ItemRenderer 复用卡面' },
        bounds() {
          if (!showUI) return null
          const item = rendered().find((card) => card.x >= viewport.scrollH)
          if (!item) return null
          const screen = item.face.root.localToGlobal()
          const { x, y } = ctx.root.globalToLocal(screen.x, screen.y)
          return { x, y, width: item.width, height: item.height }
        },
      },
      {
        name: msg.skeleton,
        kind: 'Three',
        api: 'mixer.update()',
        source: { file: 'preview.ts', section: '仅在视口可见时推进骨骼动画' },
        bounds() {
          if (!showFox) return null
          const slot = detail?.slot ?? rendered().find((item) => item.x >= viewport.scrollH)?.data.slot
          if (!slot) return null
          const pt = slot.localToGlobal()
          const { x, y } = ctx.root.globalToLocal(pt.x, pt.y)
          const s = detail?.root.scaleX ?? scale
          return { x, y, width: slot.width * s, height: slot.height * s }
        },
      },
      {
        name: msg.instanceCount,
        kind: 'EUI',
        api: 'eui.ArrayCollection',
        source: { file: 'index.ts', section: '增减模型实例' },
        bounds: () => (showUI ? bounds(tools.root) : null),
      },
    ],
  }
}
