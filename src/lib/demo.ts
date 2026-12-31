import type { Section } from './sections'
import type { Adapter, View } from 'egret-three-adapter'
import type { Phrase } from './language'

/** 坐标系为导航栏下的内容区域，单位为 Egret 逻辑像素。 */
export interface Point {
  x: number
  y: number
}

export interface Gesture {
  move?(p: Point): void
  end?(p: Point, cancelled: boolean): void
}

export interface Layers {
  three: boolean
  hud: boolean
  space: boolean
  depth: boolean
}

export interface DemoContext {
  root: eui.Group
  adapter: Adapter
  signal: AbortSignal
  /** 返回可撤销的绑定。离开示例时也会自动撤销。 */
  bind(anchor: egret.DisplayObject, view: View): () => void
  /** 按注册的相反顺序释放，异步资源也可登记。 */
  defer(release: () => void): void
}

export interface ElementRef {
  bounds(): (Point & { width: number; height: number }) | null
}

export interface Part extends ElementRef {
  name: Phrase
  kind: 'Three' | 'EUI' | '3D UI'
  api: string
  /** 当前示例目录下的源码及对应的 #region 标题。 */
  source: { file: string; section: Section }
}

export interface SceneElement extends ElementRef {
  section: Phrase
  label(): string
}

export interface Demo {
  description: Phrase
  translate(): void
  layout(width: number, height: number): void
  frame?(dt: number, time: number): void
  /** 应用图层选项；隐藏 HUD 时尽可能保留内嵌 Three 视图。 */
  layers(value: Layers): void
  /** 内容区域的原生指针事件，拖动与点按只需处理一次。 */
  pointer?(p: Point): Gesture | void
  wheel?(p: Point, deltaY: number): void
  hover?(p: Point): string | void
  escape?(): void
  parts: Part[]
  elements?: SceneElement[]
  /** 当前场景中存活的模型实例数。 */
  instances(): number
  /** 可在本地测试中核对的状态，不含资源对象。 */
  state(): Record<string, unknown>
}

export type Mount = (ctx: DemoContext) => Promise<Demo>

export function asset(path: string): string {
  return import.meta.env.BASE_URL + path
}
