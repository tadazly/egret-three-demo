import type { Adapter } from 'egret-three-adapter'
import type { DemoContext } from './demo'
import { group } from './ui'

/** 每个示例独立登记回收函数。异步加载晚于路由切换时，资源交付后立即释放。 */
export function createSession(parent: egret.DisplayObjectContainer, adapter: Adapter) {
  const controller = new AbortController()
  const root = group(parent)
  const releases = new Set<() => void>()
  const signal = controller.signal
  function defer(release: () => void) {
    if (signal.aborted) release()
    else releases.add(release)
  }
  function dispose() {
    if (signal.aborted) return
    controller.abort()
    if (root.parent) root.parent.removeChild(root)
    for (const release of Array.from(releases).reverse()) {
      try {
        release()
      } catch (err) {
        console.error('释放示例资源失败', err)
      }
    }
    releases.clear()
  }
  const ctx: DemoContext = {
    root,
    adapter,
    signal,
    defer,
    bind(anchor, view) {
      signal.throwIfAborted()
      const unbind = adapter.bind(anchor, view)
      defer(unbind)
      return () => {
        if (releases.delete(unbind)) unbind()
      }
    },
  }
  return { ctx, dispose }
}
