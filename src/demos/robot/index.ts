import { msg } from '../../lib/messages'
import * as T from 'three'
import type { Layers, Mount, Point } from '../../lib/demo'
import { group } from '../../lib/ui'
import { makeConsole, previewPanel, speeds, type Action } from './controls'
import { grid, lightRig, loadRobot, moves, performer, stageProps, workshop } from './stage'

/** 两个视图共用一个 ModelAsset。左侧控制台可以在 Three 场景和屏幕上切换。 */
export const mount: Mount = async (ctx) => {
  const world = group(ctx.root)
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(31, 1, 0.1, 80)
  const [model, fitRoom] = await Promise.all([loadRobot(ctx), workshop(ctx, scene)])
  ctx.signal.throwIfAborted()
  lightRig(scene)
  const props = stageProps(ctx)
  const shade = props.podium(scene)
  const terminal = props.terminal(scene)
  const actor = performer(ctx, model, scene, 5)
  // #region 绑定舞台视图
  ctx.bind(world, {
    scene,
    camera,
    get width() {
      return world.width
    },
    get height() {
      return world.height
    },
  })
  // #endregion

  // #region 将 EUI 控制台挂到 Three.js 场景
  const controls = makeConsole(ctx.root)
  let restore: (() => void) | undefined = ctx.adapter.suppress(controls.root)
  const screen = ctx.adapter.createCanvas(controls.root, {
    width: 320,
    height: 204,
    depthTest: true,
    renderOrder: 2,
  })
  screen.scale.setScalar(2.2 / 320)
  screen.position.set(-1.1, 0.70125, 0.231)
  terminal.screen.add(screen)
  ctx.defer(() => {
    restore?.()
    screen.dispose()
  })
  // #endregion

  // #region 在 EUI 面板内预览动作
  const panel = previewPanel(ctx.root)
  const preview = new T.Scene()
  const lens = new T.PerspectiveCamera(32, 302 / 240, 0.1, 60)
  lightRig(preview)
  grid(ctx, preview)
  props.shadow(preview, 4, -0.01, 0.42)
  const sample = performer(ctx, model, preview, 0)
  ctx.bind(panel.slot, { scene: preview, camera: lens, width: 302, height: 240 })
  // #endregion

  let width = 0,
    height = 0,
    yaw = 0,
    pitch = 0,
    distance = 12,
    offset = 0,
    center = 1.76
  let open = true,
    pinned = false,
    speed = 1,
    paused = false
  let hover: Action | undefined
  let layers: Layers = { three: true, space: true, hud: true, depth: true }

  function orbit() {
    const angle = 0.103 + pitch
    const r = Math.cos(angle) * distance
    camera.position.set(
      offset + r * Math.sin(yaw),
      center + distance * Math.sin(angle),
      r * Math.cos(yaw),
    )
    camera.lookAt(offset, center, 0)
    camera.updateMatrixWorld()
    fitRoom(camera.aspect, yaw)
  }
  function fit() {
    const aspect = width / height
    const jump = moves[actor.index][0] === 'Jump'
    const span = Math.max(jump ? 8.85 : 7.15, 12 / aspect)
    center = jump ? 2.59 : 1.76
    offset = span * aspect * 0.033
    distance = span / (2 * Math.tan(T.MathUtils.degToRad(camera.fov) / 2))
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    orbit()
    const scale = Math.min(1.4, Math.max(1, aspect / 2.05))
    terminal.unit.scale.setScalar(scale)
    terminal.unit.position.set(
      -Math.min(span * aspect * 0.277, distance * 0.61),
      0.242 * scale - 0.364,
      1.12,
    )
    terminal.unit.rotation.y = 0.54
    lens.position.set(1.12, 3.35, moves[sample.index][0] === 'Jump' ? 12.1 : 10.5)
    lens.lookAt(0, moves[sample.index][0] === 'Jump' ? 2.89 : 2.18, 0)
    terminal.unit.updateMatrixWorld(true)
  }

  function update() {
    world.visible = layers.three
    screen.depthTest = layers.depth
    terminal.unit.visible = !pinned
    screen.visible = !pinned && layers.space
    controls.root.visible = !pinned || layers.hud
    controls.update(pinned, speed, paused, hover)
    panel.update(sample.index, open, layers.hud, layers.three, !!yaw || !!pitch, hover)
  }

  function activate(action: Action) {
    switch (action) {
      case 'pin':
        pinned = !pinned
        if (pinned) {
          restore?.()
          restore = undefined
        } else restore = ctx.adapter.suppress(controls.root)
        break
      case 'pause':
        paused = !paused
        break
      case 'speed0':
      case 'speed1':
      case 'speed2':
        speed = Number(action.at(-1))
        break
      case 'prev':
      case 'next':
        sample.play((sample.index + (action === 'next' ? 1 : -1) + moves.length) % moves.length)
        fit()
        break
      case 'play':
        actor.play(sample.index)
        paused = false
        fit()
        break
      case 'close':
        open = false
        break
      case 'show':
        open = true
        break
      case 'reset':
        yaw = pitch = 0
        orbit()
        break
    }
    hover = undefined
    update()
  }

  const ray = new T.Raycaster()
  function controlPoint(x: number, y: number) {
    if (pinned) return { x: controls.root.x + x, y: controls.root.y + y }
    const p = screen.localToWorld(new T.Vector3(x, -y, 0)).project(camera)
    return { x: ((1 + p.x) * width) / 2, y: ((1 - p.y) * height) / 2 }
  }
  function controlBounds() {
    if (pinned ? !layers.hud : !(layers.three && layers.space)) return null
    const corners = [
      [0, 0],
      [320, 0],
      [0, 204],
      [320, 204],
    ].map(([x, y]) => controlPoint(x, y))
    const xs = corners.map((p) => p.x),
      ys = corners.map((p) => p.y)
    const x = Math.min(...xs),
      y = Math.min(...ys)
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
  }

  // #region 区分屏幕点击与空间射线拾取
  function hit(p: Point) {
    const front = panel.hit(p)
    if (front) return front
    if (pinned && layers.hud) {
      const local = { x: p.x - controls.root.x, y: p.y - controls.root.y }
      if (local.x < 0 || local.x > controls.root.width || local.y < 0 || local.y > controls.root.height)
        return
      return controls.hit(local) ?? 'card'
    }
    if (pinned || !layers.three || !layers.space) return
    ray.setFromCamera(new T.Vector2((p.x / width) * 2 - 1, 1 - (p.y / height) * 2), camera)
    const local = screen.hitTest(ray.ray)
    if (!local) return
    // 平面本身的命中不包含其他物体。启用深度测试时，先排除背板和角色遮住的区域。
    if (layers.depth) {
      const point = screen.localToWorld(new T.Vector3(local.x, -local.y, 0))
      const distance = point.distanceTo(ray.ray.origin)
      const near = ray.intersectObjects(
        [actor.root, ...terminal.screen.children.filter((o) => o !== screen)],
        true,
      )[0]
      if (near && near.distance < distance - 0.002) return
    }
    return controls.hit(local) ?? 'card'
  }
  // #endregion

  return {
    description: msg.robotInfo,
    translate: update,
    layout(w, h) {
      width = world.width = w
      height = world.height = h
      controls.root.x = 36
      controls.root.y = Math.round((h - 204) / 2)
      panel.layout(w, h)
      fit()
    },
    layers(next) {
      layers = next
      update()
    },
    frame(dt) {
      if (!paused) actor.tick(dt * speeds[speed])
      if (open && layers.three) sample.tick(dt)
      const phase = moves[actor.index][0] === 'Jump' ? Math.sin(Math.PI * actor.phase) : 0
      shade.scale.set(1.1 - phase * 0.25, 0.7 - phase * 0.14, 1)
    },
    hover(p) {
      const button = hit(p)
      const next = button === 'card' ? undefined : button
      if (hover !== next) {
        hover = next
        update()
      }
      return button ? (button === 'card' ? 'default' : 'pointer') : layers.three ? 'grab' : 'default'
    },
    pointer(p) {
      const action = hit(p)
      if (action === 'card') return
      if (action)
        return {
          end(q, cancel) {
            if (!cancel && action === hit(q)) activate(action)
          },
        }
      if (!layers.three) return
      const startYaw = yaw,
        startPitch = pitch
      return {
        move(q) {
          yaw = startYaw - (q.x - p.x) * 0.006
          pitch = T.MathUtils.clamp(startPitch + (q.y - p.y) * 0.002, -0.068, 0.27)
          orbit()
          update()
        },
      }
    },
    escape() {
      activate('reset')
    },
    parts: [
      {
        name: msg.stage,
        kind: 'Three',
        api: 'bind()',
        source: { file: 'index.ts', section: '绑定舞台视图' },
        bounds: () => (layers.three ? { x: 0, y: 0, width, height } : null),
      },
      {
        name: msg.stageControls,
        kind: '3D UI',
        api: 'createCanvas()',
        source: { file: 'index.ts', section: '将 EUI 控制台挂到 Three.js 场景' },
        bounds: controlBounds,
      },
      {
        name: msg.actionPanel,
        kind: 'EUI',
        api: 'eui.Group.mask',
        source: { file: 'controls.ts', section: '在 EUI 面板内裁剪预览视图' },
        bounds: () =>
          open && layers.hud
            ? {
                x: panel.root.x,
                y: panel.root.y,
                width: 342 * panel.root.scaleX,
                height: 460 * panel.root.scaleY,
              }
            : null,
      },
      {
        name: msg.modelPreview,
        kind: 'Three',
        api: 'bind()',
        source: { file: 'index.ts', section: '在 EUI 面板内预览动作' },
        bounds: () =>
          open && layers.three
            ? {
                x: panel.root.x + 20 * panel.root.scaleX,
                y: panel.root.y + 68 * panel.root.scaleY,
                width: 302 * panel.root.scaleX,
                height: 240 * panel.root.scaleY,
              }
            : null,
      },
    ],
    instances: () => 2,
    state: () => ({
      paused,
      speed: speeds[speed],
      pinned,
      open,
      yaw,
      pitch,
      action: moves[actor.index][0],
      sample: moves[sample.index][0],
      stageTime: actor.time,
      previewTime: sample.time,
      card: { x: panel.root.x, y: panel.root.y, scale: panel.root.scaleX },
      pin: controlPoint(278, 30),
      pause: controlPoint(160, 161),
      faster: controlPoint(258, 95),
    }),
  }
}
