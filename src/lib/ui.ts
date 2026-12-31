/** 共用的显示对象工厂。坐标、圆角和字号均使用舞台逻辑像素。 */
export const ink = 0x102149
export const blue = 0x195eff
export const paper = 0xfffcf6
export const font = 'Inter, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif'

type Parent = egret.DisplayObjectContainer

export function group(parent: Parent, x = 0, y = 0, w?: number, h?: number): eui.Group {
  const node = new eui.Group()
  node.x = x
  node.y = y
  if (w !== undefined) node.width = w
  if (h !== undefined) node.height = h
  parent.addChild(node)
  return node
}

export function box(
  parent: Parent,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number,
  radius = 0,
  alpha = 1,
  strokeColor?: number,
  strokeWidth = 1,
): egret.Shape {
  const node = new egret.Shape()
  node.x = x
  node.y = y
  const g = node.graphics
  if (strokeColor != null) g.lineStyle(strokeWidth, strokeColor)
  if (alpha > 0) g.beginFill(color, alpha)
  if (radius > 0) g.drawRoundRect(0, 0, w, h, Math.min(radius * 2, w, h))
  else g.drawRect(0, 0, w, h)
  if (alpha > 0) g.endFill()
  parent.addChild(node)
  return node
}

export function label(
  parent: Parent,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  color = ink,
  bold = false,
  align: 'left' | 'center' | 'right' = 'center',
): egret.TextField {
  const node = new egret.TextField()
  node.fontFamily = font
  node.size = size
  node.bold = bold
  node.textColor = color
  node.textAlign = align
  node.verticalAlign = 'middle'
  node.x = x
  node.y = y
  node.width = w
  node.height = h
  node.text = text
  node.touchEnabled = false
  parent.addChild(node)
  return node
}

export function stroke(parent: Parent, points: number[], color: number, width = 2) {
  const node = new egret.Shape()
  const g = node.graphics
  g.lineStyle(width, color, 1, true, 'normal', 'round', 'round')
  g.moveTo(points[0], points[1])
  for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
  parent.addChild(node)
  return node
}

export function polygon(parent: Parent, points: number[], color: number) {
  const node = new egret.Shape()
  const g = node.graphics
  g.beginFill(color)
  g.moveTo(points[0], points[1])
  for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1])
  g.lineTo(points[0], points[1])
  g.endFill()
  parent.addChild(node)
  return node
}
