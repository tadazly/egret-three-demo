import * as T from 'three'
import type { DemoContext, Layers, Point } from '../../lib/demo'
import { box, group } from '../../lib/ui'
import { bench, cases, dockingLight } from './bench'
import { driveHardware } from './hardware'
import { makeBurst } from './burst'
import type { drawConsole } from './console'
import { drawing } from './console'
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
  const origin = new T.Group()
  origin.position.y = drawing.h / 2 - drawing.cy
  scene.add(rack, origin)
  const burst = makeBurst(origin)
  ctx.defer(burst.dispose)
  const backing = cases(ctx)
  const light = dockingLight(ctx)
  // #region 将屏幕组件映射到 3D 空间
  const panels = consoleUI.tiles.map((tile) => {
    const node = new T.Group()
    const { width, height } = tile.root
    const canvas = ctx.adapter.createCanvas(tile.root, { width, height, depthTest: true })
    // Egret 以左上角为原点，Three.js 以背板中心为旋转轴。
    canvas.position.set(-width / 2, height / 2, 0)
    backing(tile, node)
    node.add(canvas)
    rack.add(node)
    ctx.defer(() => canvas.dispose())
    return { tile, node, canvas }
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
  const front = panels.find((p) => p.tile.kind === 'rotor')!
  const drive = driveHardware(front.node)
  ctx.defer(drive.dispose)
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
    burst.update(elapsed)
    const sway =
      T.MathUtils.smoothstep(elapsed, 0, 1) *
      (1 - T.MathUtils.smoothstep(time, cues.return - 0.5, cues.return + 0.35))
    rack.rotation.set(
      (pitch + 0.04 * Math.sin(elapsed * 1.5)) * sway,
      (yaw + 0.09 * Math.sin(elapsed)) * sway,
      0,
    )
    surface.pulse.value = Math.exp(-Math.abs(elapsed) * 7)
    spread = 0
    light.clear()
    for (const { node, tile, canvas } of panels) {
      canvas.visible = spatialMode && layers.three && layers.space
      canvas.depthTest = layers.depth
      if (!spatialMode) continue
      const pose = transform(tile, time, camera.position.z)
      node.position.set(pose.x, pose.y, pose.z)
      node.rotation.set(pose.rx, pose.ry, pose.rz)
      node.scale.setScalar(pose.scale)
      if (canvas.visible && pose.dock > 0 && pose.dock < 1 && tile.kind !== 'title')
        light.show(tile, node, pose.dock)
      if (tile.kind === 'rotor') {
        spread = pose.amount
        drive.update(pose.amount, elapsed)
      }
    }
  }

  function hit(p: Point) {
    if (!spatialMode || !anchor.visible) return
    ndc.set((2 * p.x) / anchor.width - 1, 1 - (2 * p.y) / anchor.height)
    raycaster.setFromCamera(ndc, camera)
    let closest = Infinity
    let result
    const world = new T.Vector3()
    for (const { canvas, tile } of panels) {
      if (!canvas.visible || tile.kind !== 'case') continue
      const local = canvas.hitTest(raycaster.ray)
      if (!local) continue
      world.set(local.x, -local.y, 0).applyMatrix4(canvas.matrixWorld)
      const distance = world.distanceToSquared(camera.position)
      if (distance < closest) {
        closest = distance
        result = consoleUI.action(tile.id, local)
      }
    }
    // 视角倾斜时，转子和机壳可能挡住可交互的仪表。
    if (result && front.canvas.depthTest) {
      const occluder = raycaster.intersectObjects(front.node.children, true)[0]
      if (occluder && occluder.distance ** 2 < closest) return
    }
    return result
  }

  function bounds(id: string) {
    const { canvas, tile } = panels.find((p) => p.tile.id === id)!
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
    canvas.updateWorldMatrix(true, false)
    const rect = new T.Box2()
    for (const x of [0, node.width])
      for (const y of [0, -node.height]) {
        const p = new T.Vector3(x, y, 0).applyMatrix4(canvas.matrixWorld).project(camera)
        rect.expandByPoint(new T.Vector2(((p.x + 1) * anchor.width) / 2, ((1 - p.y) * anchor.height) / 2))
      }
    return {
      x: rect.min.x,
      y: rect.min.y,
      width: rect.max.x - rect.min.x,
      height: rect.max.y - rect.min.y,
    }
  }
  return { render, hit, bounds, state: () => ({ spatial: spatialMode, spread, panels: panels.length }) }
}
