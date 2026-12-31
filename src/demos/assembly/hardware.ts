import * as T from 'three'

const tau = Math.PI * 2
const deg = Math.PI / 180
const black = 0x10151e,
  iron = 0x303a47,
  gunmetal = 0x536273
const steel = 0x9da4aa,
  silver = 0xd6dadc,
  ivory = 0xf4ead8
const safety = 0xff5015,
  copper = 0xd57442,
  cyan = 0x91fafa

function repeat(n: number, fn: (a: number, i: number) => void) {
  for (let i = 0; i < n; i++) fn((tau * i) / n, i)
}

// 同一总成内按材质合批，螺钉、散热槽和灯条不各自占用一次绘制。
class Batch {
  points: number[] = []
  normals: number[] = []
  colors: number[] = []
  indices: number[] = []

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, color: T.Color, gain = 1) {
    this.points.push(x, y, z)
    this.normals.push(nx, ny, nz)
    this.colors.push(color.r * gain, color.g * gain, color.b * gain)
  }

  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.points, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setIndex(this.indices)
    if (this.normals.length) g.setAttribute('normal', new T.Float32BufferAttribute(this.normals, 3))
    else g.computeVertexNormals()
    return g
  }
}

class Body {
  metal = new Batch()
  paint = new Batch()
  lamps = new Batch()

  // 将带倒角的截面绕 Z 轴扫掠，可生成整圈法兰或局部弧段。深度向 -Z 增加。
  ring(
    inner: number,
    outer: number,
    front: number,
    back: number,
    hex: number,
    bevel = 0.8,
    angle = 0,
    span = tau,
    steps = Math.max(1, Math.ceil(span * (outer < 22 ? 4 : outer < 80 ? 8 : 12))),
  ) {
    const batch = hex === cyan ? this.lamps : hex === ivory || hex === safety ? this.paint : this.metal
    const tint = new T.Color(hex)
    const b = Math.min(bevel, 0.45 * (outer - inner), 0.45 * (back - front))
    const profile = b
      ? [
          [inner + b, front],
          [outer - b, front],
          [outer, front + b],
          [outer, back - b],
          [outer - b, back],
          [inner + b, back],
          [inner, back - b],
          [inner, front + b],
        ]
      : [
          [inner, front],
          [outer, front],
          [outer, back],
          [inner, back],
        ]
    const start = angle - span / 2
    for (let p = 0; p < profile.length; p++) {
      const [r0, d0] = profile[p]
      const [r1, d1] = profile[(p + 1) % profile.length]
      const length = Math.hypot(d1 - d0, r1 - r0)
      const nr = (d1 - d0) / length
      const nz = (r1 - r0) / length
      const color = tint.clone().multiplyScalar(nr && nz ? 1.45 : nr < 0 ? 0.58 : 1)
      // 机加工表面略有弧度，在内缘与接缝处压暗，避免厚法兰在侧光下变成纯色块。
      const curved = outer > 10 && hex !== cyan && (!nr || !nz)
      const bend = curved ? (batch === this.paint ? 0.08 : 0.17) : 0
      for (let j = 0; j <= steps; j++) {
        const a = start + (span * j) / steps,
          c = Math.cos(a),
          s = Math.sin(a)
        const k = batch.points.length / 3
        const shine =
          curved && batch === this.metal
            ? 0.91 + 0.35 * Math.sin(a * 4) + 0.15 * Math.sin(a * 13 + outer)
            : 1
        const rA = nr - bend * nz,
          rB = nr + bend * nz
        batch.vertex(
          r0 * c,
          r0 * s,
          -d0,
          rA * c,
          rA * s,
          nz + bend * nr,
          color,
          shine * (curved && !nr ? 0.55 : 1),
        )
        batch.vertex(
          r1 * c,
          r1 * s,
          -d1,
          rB * c,
          rB * s,
          nz - bend * nr,
          color,
          shine * (curved && !nz ? 0.52 : 1),
        )
        if (j < steps) batch.indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
      }
    }
    if (span === tau) return
    for (const side of [-1, 1]) {
      const a = angle + (side * span) / 2,
        c = Math.cos(a),
        s = Math.sin(a)
      const k = batch.points.length / 3
      for (const [r, d] of profile) batch.vertex(r * c, r * s, -d, -s * side, c * side, 0, tint)
      for (let p = k + 1; p < k + profile.length - 1; p++) {
        if (side === 1) batch.indices.push(k, p, p + 1)
        else batch.indices.push(k, p + 1, p)
      }
    }
  }

  // 螺钉的局部 Z 轴可朝前，也可沿圆筒法线朝外。
  screw(r: number, a: number, depth: number, size: number, side = false) {
    const { points, normals } = this.metal
    const start = points.length
    this.ring(0.1, size, -0.55, 0.3, black, 0, 0, tau, 8)
    this.ring(size * 0.34, size * 0.81, -1.85, -0.4, silver, 0.42, 0, tau, 6)
    const c = Math.cos(a),
      s = Math.sin(a)
    for (const data of [points, normals]) {
      const offset = data === points ? r : 0
      for (let i = start; i < data.length; i += 3) {
        const x = data[i],
          y = data[i + 1],
          z = data[i + 2]
        const radial = offset + (side ? z : x)
        data[i] = c * radial - s * y
        data[i + 1] = s * radial + c * y
        data[i + 2] = (side ? -x : z) - (data === points ? depth : 0)
      }
    }
  }
}

function bezel(b: Body) {
  b.ring(121, 166, 4.2, 28, iron, 2)
  b.ring(120, 131, 2.4, 29, steel, 1.4)
  b.ring(118, 121, 3, 27, black)
  b.ring(159, 169, 21, 26, steel)
  b.ring(150, 165, 26, 30, black)
  repeat(6, (a, i) => {
    const clamp = a + 30 * deg
    b.ring(142, 174, 2.8, 25, gunmetal, 2, clamp, 14 * deg)
    b.ring(147, 174.5, 1.8, 21, iron, 1, clamp, 9 * deg)
    b.screw(159, clamp, 1.8, 5)
    b.ring(128, 144, 1.2, 9, black, 1, clamp, 11 * deg)
    b.ring(132, 137, 0, 3, cyan, 0.8, clamp, 9 * deg)
    b.ring(171, 174.8, 6, 15, black, 0.6, clamp, 8 * deg)
    b.ring(173, 174.9, 8.1, 12.9, cyan, 0.5, clamp, 6.8 * deg)
    if (i % 3) {
      b.ring(141, 172, 1.8, 21, ivory, 1.8, a, 45 * deg)
      b.ring(171, 172.4, 7, 14, iron, 0.5, a, 19 * deg)
      for (let k = -3; k <= 3; k++)
        b.ring(172, 172.8, 6.5, 14.5, steel, 0.3, a + k * 2.5 * deg, 0.8 * deg)
    } else {
      for (const sign of [-1, 1]) b.ring(141, 172, 1.8, 21, ivory, 1.8, a + sign * 17 * deg, 11 * deg)
      b.ring(150, 169, 2.5, 23, iron, 1, a, 22 * deg)
      b.ring(151, 173, 0, 24, safety, 1.8, a, 19 * deg)
      for (let k = -1; k <= 1; k++) {
        const stripe = a + k * 2.2 * deg
        b.ring(172, 173.6, 5, 18, black, 0.2, stripe, 1.2 * deg)
        b.ring(161, 169, -0.4, 2, iron, 0.2, stripe, 1.2 * deg)
      }
    }
    for (const sign of [-1, 1]) {
      b.screw(172, a + sign * 18 * deg, 10.5, 4.2, true)
      b.screw(151, a + sign * 17 * deg, 1.8, 3.5)
    }
  })
}

// 叶片沿半径逐渐扭转，用封闭的椭圆截面给前缘、后缘和叶面留出真实厚度。
function impeller() {
  const blades = new Batch()
  const rows = 13,
    segments = 16
  repeat(14, (a) => {
    const base = blades.points.length / 3
    for (let j = 0; j <= rows; j++) {
      const u = j / rows
      for (let k = 0; k < segments; k++) {
        const phi = (tau * k) / segments,
          v = -Math.cos(phi)
        const r = 47 + 90 * u
        const theta = a + 0.44 * u * u + (0.146 + 0.038 * u) * v
        const z = -17 - (10 - 4 * u) * v + 3.4 * (1 - v * v) + 2.3 * Math.sin(Math.PI * u)
        const tint = new T.Color(k % 8 === 0 ? silver : steel)
        tint.multiplyScalar(0.68 + 0.45 * Math.sin(Math.PI * u) + 0.24 * Math.cos(3 * u + 2 * v))
        blades.points.push(r * Math.cos(theta), r * Math.sin(theta), z + (2.7 - u) * Math.sin(phi))
        blades.colors.push(tint.r, tint.g, tint.b)
        if (j === rows) continue
        const p = base + j * segments + k
        const q = base + j * segments + ((k + 1) % segments)
        blades.indices.push(p, p + segments, q, q, p + segments, q + segments)
      }
    }
  })
  return blades.geometry()
}

function rotor(b: Body) {
  b.ring(133, 144, 3, 30, iron, 1.5)
  b.ring(132, 146, 2, 7, steel)
  b.ring(133.5, 135, 1.7, 3, iron, 0)
  b.ring(143, 144.8, 1.7, 3, gunmetal, 0)
  b.ring(139, 146, 26, 31, gunmetal)
  b.ring(142, 145, 9, 23, black)
  b.ring(143, 146, 14, 18, steel)
  b.ring(20, 53, 3, 32, gunmetal, 2)
  b.ring(21, 35, 0, 6, silver)
  b.ring(25, 29, -0.2, 2, iron)
  b.ring(35, 52, 1, 6, steel)
  b.ring(50, 54, 6, 29, iron)
  repeat(12, (a, i) => {
    b.ring(137, 141.5, 1.5, 3, i % 3 ? gunmetal : safety, 0.4, a, 19 * deg)
    b.ring(143, 146, 9, 12, i % 2 ? steel : cyan, 0.6, a, 21 * deg)
    b.ring(29, 35, -0.3, 1, cyan, 0.6, a, 23 * deg)
    b.screw(44, a, 1, 3.6)
  })
}

function stator(b: Body) {
  b.ring(119, 142, 2, 46, iron, 2)
  b.ring(118, 158, 1, 8, steel, 1.4)
  b.ring(122, 154, -0.3, 2, gunmetal)
  b.ring(126, 147, -0.5, 1, iron)
  b.ring(124, 158, 40, 47, steel, 1.4)
  b.ring(20, 46, 2, 45, gunmetal, 2)
  b.ring(21, 42, 0, 5, steel)
  b.ring(24, 30, -1, 1, black)
  b.ring(25, 28, -1.4, 0, cyan)
  repeat(12, (a, i) => {
    // 铜绕组、绝缘垫片及两侧压环。
    const pole = a + 15 * deg
    b.ring(138, 151, 7, 41, black, 1.5, pole, 24 * deg)
    for (let j = 0; j < 6; j++) {
      b.ring(141, 155, 8.2 + j * 5.3, 13 + j * 5.3, copper, 1.1, pole, 22 * deg)
    }
    b.ring(139, 157, 6, 42, gunmetal, 1.5, a, 5.2 * deg)
    b.ring(155, 157.5, 11, 37, iron, 0.6, a, 3.8 * deg)
    b.ring(156, 158, 14, 34, cyan, 0.6, a, 1.8 * deg)
    b.ring(128, 145, -1.4, 0.5, i % 3 === 0 ? safety : steel, 0.6, pole, 22 * deg)
    b.screw(137, a, -0.5, 4.6)
    b.ring(43, 121, 6, 42, gunmetal, 2, a, 9 * deg)
    b.ring(45, 121, 4, 10, steel, 1.2, a, 7 * deg)
    b.ring(58, 113, 3, 6, iron, 0.7, a, 3.5 * deg)
    b.ring(78, 109, 2.7, 6, cyan, 0.5, a, 1.8 * deg)
    b.screw(36, a, 0, 3)
  })
}

// 滚珠夹在内外圈之间。保持架的开口正对每颗滚珠。
function bearing(b: Body) {
  b.ring(19, 33, 0, 21, steel, 1.6)
  b.ring(20, 24, -0.6, 2, silver, 0.6)
  b.ring(27, 29, -0.4, 1, iron, 0.3)
  b.ring(30, 32, 2, 19, gunmetal)
  b.ring(53, 68, 0, 21, steel, 1.8)
  b.ring(65, 69, 3, 18, gunmetal, 0.9)
  b.ring(55, 58, -0.6, 1, silver, 0.5)
  b.ring(60, 63, -0.4, 2, iron, 0.4)
  repeat(12, (a) => {
    const web = a + 15 * deg
    b.ring(32, 54, 5, 16, copper, 1, web, 4 * deg)
    b.ring(60, 63, -0.7, 0.5, cyan, 0.4, web, 14 * deg)
  })
}

function balls() {
  const steel = new T.MeshStandardMaterial({ color: 0xe6e9ec, metalness: 0.38, roughness: 0.22 })
  const spheres = new T.InstancedMesh(new T.SphereGeometry(9.5, 20, 14), steel, 12)
  repeat(spheres.count, (angle, i) => {
    spheres.setMatrixAt(
      i,
      new T.Matrix4().makeTranslation(43 * Math.cos(angle), 43 * Math.sin(angle), -10.5),
    )
  })
  return spheres
}

function housing(b: Body) {
  b.ring(16, 150, 5, 27, iron, 2)
  b.ring(130, 160, 1, 12, steel, 1.5)
  b.ring(132, 133.5, 0.8, 2, iron, 0)
  b.ring(155, 157, 0.8, 2, gunmetal, 0)
  b.ring(139, 161, 10, 17, black, 1.5)
  b.ring(122, 155, 17, 32, gunmetal, 2)
  b.ring(1, 136, 26, 36, iron, 2)
  b.ring(1, 92, 35, 42, steel, 2)
  b.ring(86, 124, 4, 7, black)
  b.ring(65, 81, 1, 7, steel, 1.5)
  b.ring(45, 67, 0, 6, gunmetal)
  b.ring(28, 46, -2, 7, silver, 1.5)
  b.ring(18, 32, -4, 6, iron, 1.5)
  repeat(12, (a, i) => {
    b.ring(139, 151, 0, 3, gunmetal, 0.8, a + 15 * deg, 18 * deg)
    b.ring(142, 148, -0.2, 1, black, 0.4, a + 15 * deg, 15 * deg)
    for (let j = -1; j <= 1; j++)
      b.ring(141, 149, -0.5, 1, steel, 0.3, a + (15 + j * 3.5) * deg, 1.1 * deg)
    b.ring(89, 121, 2, 6, gunmetal, 1.4, a, 26 * deg)
    b.ring(97, 115, 1, 4, iron, 1, a, 21 * deg)
    b.ring(100, 104, 0.5, 3, cyan, 0.5, a, 18 * deg)
    b.ring(49, 64, -1, 1, i % 3 ? steel : safety, 0.5, a, 25 * deg)
    b.screw(140, a, 1, 4.5)
    b.screw(73, a, 1, 3.8)
    b.ring(144, 159, 16, 33, i % 3 ? ivory : safety, 2, a, 27 * deg)
    b.ring(154, 161, 13, 28, iron, 1, a + 15 * deg, 5 * deg)
    b.screw(161, a + 15 * deg, 21, 4.2, true)
  })
  // 从后盖伸出的花键轴穿过定子与叶轮的轴承孔。
  b.ring(0.1, 16, -95, 8, steel, 1.8)
  b.ring(0.1, 12, -96, -94, iron)
  b.ring(1, 9, -97, -95, cyan)
  for (const d of [-90, -85, -80, -44, -38, -32, -12]) b.ring(15, 18, d, d + 3, gunmetal, 0.6)
  repeat(12, (a) => b.ring(15, 18.5, -75, -46, silver, 0.6, a, 14 * deg))
}

// #region 沿轴向分离涡轮组件
export function driveHardware(parent: T.Group) {
  const metal = new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.36, roughness: 0.36 })
  const paint = new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.11, roughness: 0.46 })
  const lamps = new T.MeshStandardMaterial({
    vertexColors: true,
    emissive: 0x12dcff,
    emissiveIntensity: 0.85,
  })
  const marker = new T.MeshStandardMaterial({
    color: 0xff782c,
    emissive: safety,
    emissiveIntensity: 0.85,
  })
  const rolling = balls()
  const rings: T.Mesh[] = []
  const groups = [bezel, rotor, stator, bearing, housing].map((build) => {
    const group = new T.Group()
    const body = new Body()
    build(body)
    group.add(new T.Mesh(body.metal.geometry(), metal))
    if (body.paint.indices.length) group.add(new T.Mesh(body.paint.geometry(), paint))
    const light = new T.Mesh(body.lamps.geometry(), lamps)
    rings.push(light)
    group.add(light)
    if (build === rotor) group.add(new T.Mesh(impeller(), metal))
    if (build === bearing) group.add(rolling)
    parent.add(group)
    return group
  })
  const [front, wheel, core, race, back] = groups
  // 用各零件的圆柱包围体计算拆解面板的高亮范围。
  const parts = [wheel, core, race].map((group) => {
    const box = new T.Box3().setFromObject(group)
    const radius = Math.max(box.max.x, box.max.y, -box.min.x, -box.min.y)
    const outline: T.Vector3[] = []
    repeat(32, (angle) => {
      for (const z of [box.min.z, box.max.z])
        outline.push(new T.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, z))
    })
    return { group, outline }
  })
  function update(spread: number, selected: number) {
    // 每一段都从上一段的背面量起。展开和复位时始终保持轴向间隙。
    const gap = (delay: number) => T.MathUtils.smoothstep(spread, delay, 1)
    front.position.z = -2
    wheel.position.z = -36 - 106 * gap(0)
    core.position.z = wheel.position.z - 39 - 98 * gap(0.06)
    race.position.z = core.position.z - 54 - 151 * gap(0.12)
    back.position.z = race.position.z - 29 - 80 * gap(0.18)
    wheel.rotation.z = -spread * 2.7
    race.rotation.z = spread * 0.42
    for (let i = 1; i <= 3; i++) rings[i].material = i === selected + 1 ? marker : lamps
  }
  update(0, 0)
  return {
    update,
    groups,
    parts,
    dispose() {
      if (!groups.length) return
      for (const group of groups) {
        group.removeFromParent()
        for (const mesh of group.children) if (mesh instanceof T.Mesh) mesh.geometry.dispose()
        group.clear()
      }
      groups.length = 0
      rolling.dispose()
      for (const material of [metal, paint, lamps, marker, rolling.material]) material.dispose()
    },
  }
}
// #endregion
