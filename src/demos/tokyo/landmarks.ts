import { msg } from '../../lib/messages'
import { t } from '../../lib/language'
import * as T from 'three'
import type { DemoContext, Point } from '../../lib/demo'
import { blue, box, ink, label } from '../../lib/ui'

export type LandmarkId = 'tram' | 'roof'

function paintMarker(id: LandmarkId, width: number, height: number) {
  const ui = new eui.Group()
  ui.width = width
  ui.height = height
  const middle = width / 2
  const end = height - 7
  box(ui, middle - 2, 28, 4, end - 28, 0xffffff, 2)
  box(ui, middle - 1, 28, 2, end - 28, blue, 1)
  box(ui, middle - 7, end - 7, 14, 14, 0xffffff, 7)
  box(ui, middle - 5, end - 5, 10, 10, blue, 5)
  box(ui, 1, 4, width - 2, 41, ink, 20, 0.16)
  box(ui, 1, 1, width - 2, 41, 0xffffff, 20, 1, 0xd4e7ff, 1)
  const tint = box(ui, 1, 1, width - 2, 41, 0xddebff, 20)
  tint.visible = false
  let caption: egret.TextField | undefined
  if (id === 'tram') {
    // 车窗、前灯与轨道。
    box(ui, 16, 11, 18, 18, blue, 4)
    box(ui, 18, 14, 14, 7, 0xffffff, 1)
    for (const x of [19, 28]) {
      box(ui, x, 24, 3, 3, 0xffffff, 1.5)
      box(ui, x, 28, 3, 3, blue, 1)
    }
    box(ui, 16, 31, 18, 1.5, blue, 1)
    caption = label(ui, t(msg.tram), 37, 0, 53, 42, 17, ink, true)
  } else {
    box(ui, middle - 9, 12, 18, 18, blue, 9)
    box(ui, middle - 3.5, 17.5, 7, 7, 0xffffff, 3.5)
  }
  return { ui, tint, caption }
}

/** 始终朝向镜头的空间面板，标记的底部圆点随模型定位。 */
export function landmark(ctx: DemoContext, scene: T.Scene, id: LandmarkId, offsetY: number) {
  const width = id === 'tram' ? 98 : 43
  const height = id === 'tram' ? 83 : 69
  const { ui, tint, caption } = paintMarker(id, width, height)
  const panel = ctx.adapter.createCanvas(ui, { width, height, depthTest: true })
  scene.add(panel)
  ctx.defer(() => panel.dispose())
  const target = new T.Vector3()
  const tip = new T.Vector3()
  const projected = new T.Vector3()
  const topLeft = new T.Vector3()
  const rect = { x: 0, y: 0, width, height }

  // #region 标牌随镜头调整朝向与大小
  function update(camera: T.PerspectiveCamera, w: number, h: number) {
    tip.copy(target).y += offsetY
    projected.copy(tip).applyMatrix4(camera.matrixWorldInverse)
    const depth = -projected.z
    const scale = (2 * depth) / (camera.projectionMatrix.elements[5] * h)
    panel.quaternion.copy(camera.quaternion)
    panel.scale.setScalar(scale)
    topLeft.set(-width / 2, height - 7, 0).applyQuaternion(camera.quaternion)
    panel.position.copy(tip).addScaledVector(topLeft, scale)
    projected.applyMatrix4(camera.projectionMatrix)
    rect.x = ((1 + projected.x) * w) / 2 - width / 2
    rect.y = ((1 - projected.y) * h) / 2 - height + 7
    panel.renderOrder = 1000 - depth * 0.01
  }
  // #endregion

  // #region 排除被建筑遮挡的点击
  function hit(point: Point, raycaster: T.Raycaster, blockers: T.Mesh[]) {
    if (
      !panel.visible ||
      point.x < rect.x ||
      point.x > rect.x + width ||
      point.y < rect.y ||
      point.y > rect.y + height
    )
      return false
    const local = panel.hitTest(raycaster.ray)
    if (!local) return false
    const x = Math.abs(local.x - width / 2)
    const onBubble = Math.hypot(Math.max(0, x - width / 2 + 21), local.y - 21) <= 21
    if (!onBubble && Math.hypot(x, local.y - height + 7) > 8) return false
    if (!panel.depthTest) return true
    // 面板只做深度测试，不写深度。拾取时也应拒绝不透明建筑背后的点。
    const world = panel.localToWorld(new T.Vector3(local.x, -local.y, 0))
    raycaster.far = world.distanceTo(raycaster.ray.origin) - 0.01
    return raycaster.intersectObjects(blockers, false).length === 0
  }
  // #endregion

  return {
    id,
    target,
    panel,
    hit,
    update,
    center: () => ({ x: rect.x + width / 2, y: rect.y + 21 }),
    bounds: () => (panel.visible ? rect : null),
    translate() {
      if (caption) caption.text = t(msg.tram)
    },
    hover(value: boolean) {
      tint.visible = value
    },
  }
}
