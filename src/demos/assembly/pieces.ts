import { group, box, label } from '../../lib/ui'
import { t, type Phrase } from '../../lib/language'

export const drawing = { w: 1440, h: 742, cx: 720, cy: 341 }
export type Choice = { type: 'mode' | 'component'; index: number }
// 展开时的投影中心、深度、纸片倾角与缩放。最后两项可单独指定俯仰角和偏航角。
export type Target = [
  x: number,
  y: number,
  z: number,
  roll: number,
  scale?: number,
  pitch?: number,
  yaw?: number,
]
export type Rect = [x: number, y: number, w: number, h: number]
export interface Tile {
  id: string
  section: Phrase
  label(): string
  root: eui.Group
  target: Target
  action?: Choice
  paper?: eui.Group
  field?: egret.TextField
}

export const orange = 0xff722e
export const cyan = 0x79ebee
export const white = 0xeff5fa
export const muted = 0xa5bbca
export const dark = 0x0c151f

export function text(
  into: eui.Group,
  value: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  color = white,
  bold = true,
  align: 'left' | 'right' | 'center' = 'left',
  mono = false,
) {
  const field = label(into, value, x, y, w, h, size, color, bold, align)
  if (mono) field.fontFamily = 'Consolas, "SFMono-Regular", monospace'
  return field
}

interface TypeStyle {
  color?: number
  mono?: boolean
  bold?: boolean
  align?: 'left' | 'center' | 'right'
  action?: Choice
}

/** 每个元素只有一棵显示子树，平面布局与空间动画共用这棵树。 */
export function sheets(root: eui.Group) {
  const tiles: Tile[] = []
  function section(prefix: string, title: Phrase, left: number, top: number) {
    function piece(key: string, name: Phrase, rect: Rect, target: Target, action?: Choice): Tile {
      const [x, y, w, h] = rect
      const node = group(root, left + x, top + y, w, h)
      const id = prefix + '.' + key
      node.name = id
      const tile: Tile = { id, root: node, section: title, label: () => t(name), target, action }
      tiles.push(tile)
      return tile
    }

    // #region 将文字和单位拆成独立图层
    function caption(
      key: string,
      value: Phrase | string,
      rect: Rect,
      size: number,
      target: Target,
      style: TypeStyle = {},
    ) {
      const tile = piece(key, title, rect, target, style.action)
      const node = tile.root
      const [x, , w, h] = rect
      const paper = group(node)
      paper.visible = false
      // 文字离开原来的底板后，用一层半透明的衬底保持对比度。
      const edge = box(paper, 0, 0, 1, h, 0x4b7184)
      const face = box(paper, 1, 1, 1, h - 2, 0x0c1b28)
      box(paper, 0, 0, Math.min(12, h * 0.38), 1.5, style.color ?? cyan)
      const field = text(node, '', 0, 0, w, h, size, style.color, style.bold, 'center', style.mono)
      tile.field = field
      tile.paper = paper
      tile.label = () => field.text
      const align = style.align ?? 'left'
      function set(content = typeof value === 'string' ? value : t(value)) {
        if (field.text === content && content) return
        field.width = w
        field.text = content
        const width = Math.ceil(field.textWidth)
        const pad = size >= 16 ? 10 : 6
        field.width = node.width = width + 2 * pad
        edge.scaleX = node.width
        face.scaleX = node.width - 2
        const offset = align === 'left' ? 0 : (w - width) * (align === 'right' ? 1 : 0.5)
        node.x = left + x + offset - pad
      }
      set()
      return { root: node, field, set, paper }
    }
    // #endregion
    return { piece, caption }
  }
  return { tiles, section }
}
export type Section = ReturnType<ReturnType<typeof sheets>['section']>
