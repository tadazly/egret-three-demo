import * as T from 'three'
import type { DemoContext, Layers, Point } from '../../lib/demo'
import { box, group } from '../../lib/ui'
import { bench } from './bench'
import { driveHardware } from './hardware'
import type { drawConsole } from './console'
import { cues, phaseAt, transform } from './motion'

export function createView(ctx: DemoContext) {
  const fallback = box(ctx.root, 0, 0, 100, 100, 0x09141e)
  const anchor = group(ctx.root)
  const camera = new T.PerspectiveCamera(31, 1, 5, 5000)
  const scene = new T.Scene()
  const surface = bench(ctx, scene)
  ctx.bind(anchor, {
    scene,
    camera,
    get width() {
      return anchor.width
    },
    get height() {
      return anchor.height
    },
  })
  function layout(width: number, height: number, scale: number) {
    fallback.scaleX = width / 100
    fallback.scaleY = height / 100
    anchor.width = width
    anchor.height = height
    surface.extent.set(width / scale, height / scale)
    camera.aspect = width / height
    // z=0 平面上每个场景单位恰好对应一个未缩放的 EUI 像素。
    camera.position.z = height / (2 * scale * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
    camera.far = camera.position.z + 3000
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  return { scene, camera, surface, anchor, layout }
}

export function spatial(
  ctx: DemoContext,
  view: ReturnType<typeof createView>,
  consoleUI: Awaited<ReturnType<typeof drawConsole>>,
) {
  const { camera, anchor, scene, surface } = view
  const rack = new T.Group()
  scene.add(rack)
  // #region 将屏幕组件映射到 3D 空间
  const panels = consoleUI.tiles.map((tile, order) => {
    const node = new T.Group()
    // 每片只含本身的图文，不需要额外的矩形蒙版或实体背板。
    const canvas = ctx.adapter.createCanvas(tile.root, { depthTest: true })
    node.name = tile.id
    // 透明纸片按设计深度排序。同一深度保留 EUI 的绘制顺序。
    node.renderOrder = tile.target[2] + order / consoleUI.tiles.length
    node.add(canvas)
    rack.add(node)
    ctx.defer(() => canvas.dispose())
    return { tile, node, canvas, order }
  })
  let restore: (() => void) | undefined
  function routeToScene(active: boolean) {
    if (active && !restore) restore = ctx.adapter.suppress(consoleUI.root)
    if (!active && restore) {
      restore()
      restore = undefined
    }
    rack.visible = active
  }
  ctx.defer(() => restore?.())
  // #endregion

  const byId = new Map(panels.map((p) => [p.tile.id, p]))
  const front = byId.get('dial.rotor')!
  const drive = driveHardware(front.node)
  ctx.defer(drive.dispose)
  const targets = panels
    .filter((p) => p.tile.action)
    .sort((a, b) => b.node.renderOrder - a.node.renderOrder)
  const raycaster = new T.Raycaster()
  const ndc = new T.Vector2()
  let spatialMode = false
  let spread = 0

  function render(time: number, layers: Layers, yaw: number, pitch: number) {
    anchor.visible = layers.three
    consoleUI.root.visible = layers.hud
    spatialMode = phaseAt(time) !== 'flat'
    routeToScene(spatialMode)
    const elapsed = time - cues.burst
    const turn =
      T.MathUtils.smoothstep(time, cues.burst, cues.hold) *
      (1 - T.MathUtils.smoothstep(time, cues.return, cues.return + 0.48))
    rack.rotation.set(pitch * turn, yaw * turn, 0)
    // 转动时为近侧纸片留出边距，避免遮住时间轴。
    rack.scale.setScalar(1 / (1 + turn * (Math.abs(yaw) * 0.56 + Math.abs(pitch) * 0.49)))
    surface.pulse.value = elapsed >= 0 ? Math.max(0, 1 - elapsed / 0.48) : 0
    spread = 0
    for (const { node, tile, canvas, order } of panels) {
      const { root, paper } = tile
      canvas.visible = spatialMode && layers.three && layers.space
      canvas.depthTest = layers.depth
      if (paper) paper.visible = spatialMode
      if (!spatialMode) continue
      const pose = transform(tile, time, camera.position.z, order, panels.length)
      if (node === front.node) drive.update(pose.amount, consoleUI.state().selected)
      canvas.position.set(-root.width / 2, root.height / 2, 0)
      node.position.set(pose.x, pose.y, pose.z)
      node.rotation.set(pose.rx, pose.ry, pose.rz)
      node.scale.setScalar(pose.scale)
      if (paper) paper.alpha = 0.82 * T.MathUtils.smoothstep(pose.amount, 0, 0.45)
      spread = Math.max(spread, pose.amount)
    }
  }

  // #region 命中分解后的文字和按钮
  function hit(p: Point) {
    if (!spatialMode || !anchor.visible) return
    ndc.set((2 * p.x) / anchor.width - 1, 1 - (2 * p.y) / anchor.height)
    raycaster.setFromCamera(ndc, camera)
    for (const { canvas, tile } of targets) {
      if (!canvas.visible) continue
      const local = canvas.hitTest(raycaster.ray)
      const { width, height } = tile.root
      if (local && local.x >= 0 && local.y >= 0 && local.x < width && local.y < height) {
        if (canvas.depthTest) {
          const point = new T.Vector3(local.x, -local.y, 0).applyMatrix4(canvas.matrixWorld)
          const occluder = raycaster.intersectObjects(drive.groups, true)[0]
          if (occluder && occluder.distance < camera.position.distanceTo(point)) return
        }
        return tile.action
      }
    }
  }
  // #endregion

  function project(node: T.Object3D, points: T.Vector3[]) {
    node.updateWorldMatrix(true, false)
    const rect = new T.Box2()
    const p = new T.Vector3()
    const xy = new T.Vector2()
    for (const point of points) {
      p.copy(point).applyMatrix4(node.matrixWorld).project(camera)
      rect.expandByPoint(xy.set(((p.x + 1) * anchor.width) / 2, ((1 - p.y) * anchor.height) / 2))
    }
    return {
      x: rect.min.x,
      y: rect.min.y,
      width: rect.max.x - rect.min.x,
      height: rect.max.y - rect.min.y,
    }
  }

  function componentBounds() {
    if (!spatialMode || !anchor.visible) return null
    const { group, outline } = drive.parts[consoleUI.state().selected]
    return project(group, outline)
  }

  function bounds(id: string) {
    const { canvas, tile } = byId.get(id)!
    const root = consoleUI.root,
      node = tile.root
    if (!spatialMode)
      return root.visible
        ? {
            x: root.x + node.x * root.scaleX,
            y: root.y + node.y * root.scaleY,
            width: node.width * root.scaleX,
            height: node.height * root.scaleY,
          }
        : null
    if (!canvas.visible) return null
    return project(canvas, [
      new T.Vector3(),
      new T.Vector3(node.width, 0, 0),
      new T.Vector3(0, -node.height, 0),
      new T.Vector3(node.width, -node.height, 0),
    ])
  }
  return {
    componentBounds,
    render,
    hit,
    bounds,
    state: () => ({
      spatial: spatialMode,
      spread,
      panels: panels.length,
      components: drive.groups.length,
      componentBounds: componentBounds(),
      labels: panels.filter((p) => p.tile.field).length,
      // 在实际投影上验收点击，避免把测试绑定到某一帧的设计坐标。
      targets: Object.fromEntries(targets.map(({ tile }) => [tile.id, bounds(tile.id)])),
      instruments: Object.fromEntries(
        [
          'speed.value',
          'speed.load',
          'speed.scale',
          'power.value',
          'power.gauge',
          'temp.value',
          'temp.gauge',
          'trace.value',
          'trace.curve',
        ].map((id) => [id, bounds(id)]),
      ),
    }),
  }
}
