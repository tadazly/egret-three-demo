import { msg } from '../../lib/messages'
import * as T from 'three'
import type { Mount, Point } from '../../lib/demo'
import { group } from '../../lib/ui'
import { loadCity } from './city'
import { controls } from './controls'
import { landmark } from './landmarks'

const home = { yaw: -2.46, pitch: 0.19, radius: 1200 }
const speeds = [1, 1.5, 2, 0.5]
const center = new T.Vector3(-86, -47, -25)
const { clamp, damp } = T.MathUtils

export const mount: Mount = async (ctx) => {
  const { scene, sky, tram, buildings, mixer, duration } = await loadCity(ctx)
  const view = group(ctx.root)
  const hud = controls(ctx.root)
  const camera = new T.PerspectiveCamera(34, 1, 3, 5000)
  const raycaster = new T.Raycaster()
  const train = landmark(ctx, scene, 'tram', 89)
  const roof = landmark(ctx, scene, 'roof', 61)
  roof.target.set(37, 171, 121)
  const markers = [train, roof]
  const orbit = { ...home }
  const current = { ...home }
  const aim = center.clone()
  let selected: typeof train | undefined
  let width = 1,
    height = 1
  let playing = true,
    speed = 1,
    time = 2.52,
    scrubbing = false

  ctx.bind(view, {
    scene,
    camera,
    get width() {
      return width
    },
    get height() {
      return height
    },
  })

  function select(marker?: typeof train) {
    selected = marker
    for (const item of markers) item.hover(false)
    hud.select(marker?.id)
  }

  function reset() {
    select()
    Object.assign(orbit, home)
  }

  // #region 跟拍移动目标
  function updateCamera(dt: number) {
    const dest = selected?.target ?? center
    // 让跟拍镜头始终位于街区外侧。角度走最短弧，跨过 ±π 时不绕圈。
    const yaw = selected ? Math.atan2(dest.x - center.x, dest.z - center.z) : orbit.yaw
    const delta = yaw - current.yaw
    current.yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 8))
    current.radius = damp(current.radius, selected ? 490 : orbit.radius, 8, dt)
    current.pitch = damp(current.pitch, selected ? 0.24 : orbit.pitch, 8, dt)
    aim.lerp(dest, 1 - Math.exp(-12 * dt))
    camera.position
      .setFromSphericalCoords(current.radius, Math.PI / 2 - current.pitch, current.yaw)
      .add(aim)
    camera.lookAt(aim)
    camera.updateMatrixWorld()
    sky.offset.set((1 - sky.repeat.x) * (0.5 + 0.32 * Math.sin(current.yaw)), (1 - sky.repeat.y) * 0.5)
    for (const marker of markers) marker.update(camera, width, height)
  }
  // #endregion

  // #region 地标拾取
  function pick(p: Point) {
    if (!view.visible || p.x < 0 || p.x > width || p.y < 0 || p.y > height) return
    raycaster.setFromCamera(new T.Vector2((p.x / width) * 2 - 1, 1 - (p.y / height) * 2), camera)
    return markers.find((marker) => marker.hit(p, raycaster, buildings))
  }
  // #endregion

  // #region 按时间轴定位动画
  function seek(p: Point) {
    time = duration * hud.seek(p)
    mixer.setTime(time)
  }
  // #endregion

  function changed() {
    return (
      !!selected || orbit.yaw !== home.yaw || orbit.pitch !== home.pitch || orbit.radius !== home.radius
    )
  }

  select()
  mixer.setTime(time)
  return {
    description: msg.tokyoInfo,
    translate() {
      hud.select(selected?.id)
      train.translate()
    },
    layout(w, h) {
      view.width = width = w
      view.height = height = h
      hud.layout(w, h)
      camera.aspect = w / h
      // 超宽桌面给时间轴留出空隙。拆解面板展开后，限制街区在横向占用的比例。
      camera.zoom = Math.min(clamp(h / 610, 0.92, 1), camera.aspect * 0.8)
      camera.updateProjectionMatrix()
      const ratio = (camera.aspect * sky.image.height) / sky.image.width
      sky.repeat.set(Math.min(1, ratio), Math.min(1, 1 / ratio))
    },
    frame(dt) {
      if (playing && !scrubbing) {
        mixer.update(dt * speed)
        time = mixer.time % duration
      }
      tram.getWorldPosition(train.target)
      train.target.y += 72
      updateCamera(dt)
      hud.update(time, duration, playing, speed, scrubbing, changed())
    },
    layers({ three, space, hud: showHud, depth }) {
      view.visible = three
      hud.root.visible = showHud
      for (const { panel } of markers) {
        panel.visible = three && space
        panel.depthTest = depth
      }
      if (!three || !space) select()
    },
    hover(p) {
      const control = hud.hover(p)
      const hit = control ? undefined : pick(p)
      for (const marker of markers) marker.hover(hit === marker)
      if (control === 'detail') return 'default'
      return control || hit ? 'pointer' : view.visible ? 'grab' : 'default'
    },
    pointer(start) {
      const control = hud.locate(start)
      if (control === 'seek') {
        scrubbing = true
        seek(start)
        return {
          move: seek,
          end(p, cancelled) {
            if (!cancelled) seek(p)
            scrubbing = false
          },
        }
      }
      if (control)
        return {
          end(p, cancelled) {
            if (cancelled || control !== hud.locate(p)) return
            if (control === 'play') playing = !playing
            if (control === 'speed') speed = speeds[(speeds.indexOf(speed) + 1) % speeds.length]
            if (control === 'reset') reset()
            if (control === 'close') select()
          },
        }
      if (!view.visible) return
      const hit = pick(start)
      const before = { ...orbit }
      let dragging = false
      return {
        move(p) {
          const dx = p.x - start.x,
            dy = p.y - start.y
          if (!dragging && Math.hypot(dx, dy) < 4) return
          dragging = true
          if (selected) select()
          orbit.yaw = before.yaw - dx * 0.006
          orbit.pitch = clamp(before.pitch + dy * 0.005, 0.04, 1.24)
        },
        end(_p, cancelled) {
          if (!cancelled && !dragging) select(hit === selected ? undefined : hit)
        },
      }
    },
    wheel(p, dy) {
      if (!view.visible || hud.locate(p)) return
      if (selected) select()
      orbit.radius = clamp(orbit.radius * Math.exp(dy * 0.001), 550, 1800)
    },
    escape: reset,
    parts: [
      {
        name: msg.city,
        kind: 'Three',
        api: 'PerspectiveCamera',
        source: { file: 'index.ts', section: '跟拍移动目标' },
        bounds: () => (view.visible ? { x: 0, y: 0, width, height } : null),
      },
      {
        name: msg.tramMarker,
        kind: '3D UI',
        api: 'hitTest()',
        source: { file: 'landmarks.ts', section: '排除被建筑遮挡的点击' },
        bounds: train.bounds,
      },
      {
        name: msg.roofMarker,
        kind: '3D UI',
        api: 'quaternion.copy()',
        source: { file: 'landmarks.ts', section: '标牌随镜头调整朝向与大小' },
        bounds: roof.bounds,
      },
      {
        name: msg.playback,
        kind: 'EUI',
        api: 'mixer.setTime()',
        source: { file: 'index.ts', section: '按时间轴定位动画' },
        bounds: hud.bounds,
      },
    ],
    instances: () => 1,
    state: () => ({
      playing,
      speed,
      time,
      duration,
      scrubbing,
      selected: selected?.id ?? null,
      ...orbit,
      timeline: hud.state(),
      markers: markers.map((marker) => ({
        id: marker.id,
        ...marker.center(),
        hit: pick(marker.center()) === marker,
      })),
    }),
  }
}
