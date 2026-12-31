import { msg } from '../../lib/messages'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { ModelAsset } from 'egret-three-adapter/core'
import { asset, type DemoContext } from '../../lib/demo'

export const moves = [
  ['Dance', msg.dance],
  ['Jump', msg.jump],
  ['Running', msg.run],
  ['Walking', msg.walk],
  ['ThumbsUp', msg.thumbsUp],
  ['Wave', msg.wave],
  ['Yes', msg.nod],
  ['No', msg.shake],
  ['Idle', msg.idle],
] as const

export async function loadRobot(ctx: DemoContext) {
  const res = await fetch(asset('models/RobotExpressive.glb'), { signal: ctx.signal })
  if (!res.ok) throw new Error('机器人模型加载失败')
  const gltf = await new GLTFLoader().parseAsync(await res.arrayBuffer(), '')
  gltf.scene.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const mat = o.material as T.MeshStandardMaterial
    mat.color.set(
      ({ Main: 0xffb409, Grey: 0x464556, Black: 0x12172b } as Record<string, number>)[mat.name],
    )
    mat.roughness = 0.46
    mat.metalness = 0.14
  })
  // RobotExpressive 头部的世界缩放为 100，眼部在局部坐标中朝向 -Y。
  // 在原有黑色目镜表面加两条弧形灯带，和头骨一起运动。
  const visor = gltf.scene.getObjectByName('Head_4')
  if (visor) {
    const led = new T.MeshBasicMaterial({ color: 0xe4faff })
    const path = new T.CatmullRomCurve3(
      Array.from({ length: 11 }, (_, i) => {
        const x = (i - 5) * 0.032
        const z = 0.08 - x * x * 4.8
        return new T.Vector3(x, -Math.sqrt(0.399 ** 2 - x * x - z * z), z).multiplyScalar(0.01)
      }),
    )
    const arc = new T.TubeGeometry(path, 24, 0.00033, 8, false)
    for (const side of [-1, 1]) {
      const eye = new T.Mesh(arc, led)
      eye.position.set(0.0066 * side, -0.00912, -0.00026)
      visor.add(eye)
    }
  }
  const model = new ModelAsset(gltf)
  ctx.defer(() => model.dispose())
  ctx.signal.throwIfAborted()
  return model
}

// #region 从共享模型创建独立动画实例
/** 预览和舞台使用不同的骨架与混合器，动画片段和网格归同一个资产所有。 */
export function performer(ctx: DemoContext, model: ModelAsset, scene: T.Scene, initial: number) {
  const instance = model.instantiate()
  ctx.defer(() => instance.dispose())
  scene.add(instance.root)
  const actions = moves.map(([key]) => {
    const clip = instance.animations.find((item) => item.name === key)
    if (!clip) throw new Error('模型缺少动画 ' + key)
    return instance.mixer.clipAction(clip)
  })
  let index = initial
  actions[index].play()
  instance.mixer.update(0.32)
  return {
    get index() {
      return index
    },
    get time() {
      return instance.mixer.time
    },
    get phase() {
      return actions[index].time / actions[index].getClip().duration
    },
    root: instance.root,
    play(next: number) {
      if (next === index) {
        actions[index].reset().play()
        return
      }
      actions[index].fadeOut(0.18)
      actions[next].reset().fadeIn(0.18).play()
      index = next
    },
    tick(dt: number) {
      instance.mixer.update(dt)
    },
  }
}
// #endregion

export function lightRig(scene: T.Scene) {
  const key = new T.DirectionalLight(0xfff1d8, 2.55)
  key.position.set(-4, 7, 4)
  const edge = new T.DirectionalLight(0xfff9ea, 3.4)
  edge.position.set(-3, 4, -4)
  const fill = new T.DirectionalLight(0xc6defe, 1.3)
  fill.position.set(4, 2, 2)
  scene.add(new T.HemisphereLight(0xf5faff, 0xffdfc8, 1.55), key, fill, edge)
}

/** 只释放示例创建的布景，不遍历 GLB 实例或空间 UI 的内部网格。 */
export function stageProps(ctx: DemoContext) {
  const resources = new Set<T.BufferGeometry | T.Material | T.InstancedMesh>()
  const materials = new Map<number, T.MeshStandardMaterial>()
  const add = (
    parent: T.Object3D,
    geo: T.BufferGeometry,
    color: number | T.Material,
    x = 0,
    y = 0,
    z = 0,
  ) => {
    if (typeof color === 'number') {
      if (!materials.has(color))
        materials.set(
          color,
          new T.MeshStandardMaterial({
            color,
            metalness: 0.15,
            roughness: 0.46,
          }),
        )
      color = materials.get(color)!
    }
    resources.add(geo)
    resources.add(color)
    const mesh = new T.Mesh(geo, color)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  ctx.defer(() => {
    for (const resource of resources) resource.dispose()
  })
  const ivory = 0xdad6ce,
    navy = 0x293655,
    blue = 0x1959d2,
    silver = 0x97a0b0
  const block = (w: number, h: number, d: number, radius = 0.035) =>
    new RoundedBoxGeometry(w, h, d, 2, radius)
  const tube = (r: number, h: number) => new T.CylinderGeometry(r, r, h, 80)
  function shadow(parent: T.Object3D, size: number, y: number, amount: number) {
    const mesh = add(
      parent,
      new T.PlaneGeometry(size, size),
      new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { amount: { value: amount } },
        vertexShader:
          'varying vec2 p; void main(){ p=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `varying vec2 p; uniform float amount;
        void main() {
          float r = dot(p, p);
          gl_FragColor=vec4(0.018,0.022,0.06,amount*(1.-smoothstep(.03,1.,r)));
          #include <colorspace_fragment>
        }`,
      }),
      0,
      y,
    )
    mesh.rotation.x = -Math.PI / 2
    return mesh
  }

  function podium(scene: T.Scene) {
    const base = new T.Group()
    scene.add(base)
    const ring = (inner: number, outer: number, y: number, color: number) => {
      add(base, new T.RingGeometry(inner, outer, 120), color, 0, y).rotation.x = -Math.PI / 2
    }
    const profile = [
      [0, -0.31],
      [2.53, -0.31],
      [2.65, -0.29],
      [2.7, -0.23],
      [2.7, -0.065],
      [2.63, -0.007],
      [0, -0.007],
    ]
    add(
      base,
      new T.LatheGeometry(
        profile.map(([x, y]) => new T.Vector2(x, y)),
        120,
      ),
      ivory,
    )
    add(base, tube(2.58, 0.075), navy, 0, -0.325)
    ring(2.05, 2.16, 0, blue)
    ring(2.43, 2.45, 0, silver)
    shadow(base, 8.3, -0.364, 0.63).position.x = 0.16
    // #region 使用 InstancedMesh 绘制螺栓和警示条
    const bolt = new T.InstancedMesh(
      new T.CylinderGeometry(0.052, 0.058, 0.041, 6),
      materials.get(silver)!,
      12,
    )
    const stripe = new T.InstancedMesh(
      block(0.16, 0.17, 0.014, 0.004),
      new T.MeshStandardMaterial({ color: 0xffb500 }),
      20,
    )
    for (const mesh of [bolt, stripe]) {
      base.add(mesh)
      resources.add(mesh)
      resources.add(mesh.geometry)
      resources.add(mesh.material)
    }
    const pose = new T.Object3D()
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6
      pose.position.set(2.54 * Math.cos(a), 0.016, 2.54 * Math.sin(a))
      pose.updateMatrix()
      bolt.setMatrixAt(i, pose.matrix)
    }
    let index = 0
    for (const center of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      for (let i = -2; i <= 2; i++) {
        const a = center + i * 0.104
        pose.position.set(2.702 * Math.sin(a), -0.152, 2.702 * Math.cos(a))
        pose.rotation.set(0, a, -0.43, 'YXZ')
        pose.updateMatrix()
        stripe.setMatrixAt(index++, pose.matrix)
      }
    }
    // #endregion
    return shadow(base, 4, 0.009, 0.46)
  }

  function terminal(scene: T.Scene) {
    const unit = new T.Group()
    scene.add(unit)
    const screen = new T.Group()
    unit.add(screen)
    // 以屏幕中心为原点。正面朝向 +Z，面板略向上倾斜。
    screen.position.y = 1.52
    screen.rotation.x = -0.17
    add(screen, block(2.48, 1.7, 0.35, 0.115), blue)
    add(screen, block(2.29, 1.51, 0.09, 0.07), navy, 0, 0, 0.174)
    add(screen, block(2.32, 1.54, 0.14, 0.065), navy, 0, 0, -0.17)
    const screw = new T.CylinderGeometry(0.041, 0.041, 0.027, 8)
    for (const x of [-1.13, 1.13])
      for (const y of [-0.746, 0.746]) {
        add(screen, screw, silver, x, y, 0.18).rotation.x = Math.PI / 2
      }
    add(unit, block(0.25, 1.02, 0.23), navy, 0, 0.43, -0.08)
    add(unit, block(0.36, 0.62, 0.34), blue, 0, 0.22, -0.08)
    add(unit, block(0.89, 0.17, 0.69), blue, 0, -0.102, -0.08)
    add(unit, block(0.98, 0.06, 0.76), navy, 0, -0.207, -0.08)
    const foot = shadow(unit, 2.25, -0.242, 0.62)
    foot.scale.y = 0.66
    return { unit, screen }
  }
  return { podium, terminal, shadow }
}

export async function workshop(ctx: DemoContext, scene: T.Scene) {
  const image = await new T.TextureLoader().loadAsync(asset('art/studio.webp'))
  ctx.defer(() => image.dispose())
  ctx.signal.throwIfAborted()
  image.colorSpace = T.SRGBColorSpace
  scene.background = image
  return (aspect: number, yaw: number) => {
    const scale = Math.min(1, aspect / 2)
    image.repeat.set(scale * 0.95, Math.min(1, 2 / aspect))
    image.offset.set((1 - image.repeat.x) * (0.5 + 0.44 * Math.sin(yaw)), (1 - image.repeat.y) * 0.32)
  }
}

export function grid(ctx: DemoContext, scene: T.Scene) {
  const geometry = new T.PlaneGeometry(2, 2)
  const material = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 p; void main(){ p=uv; gl_Position=vec4(position.xy,1.,1.); }',
    fragmentShader: `varying vec2 p;
      void main(){
        vec2 d=abs(fract(p*vec2(16.,13.)-.5)-.5);
        float k=1.-smoothstep(.00,.048,min(d.x,d.y));
        vec3 c=mix(vec3(.77,.92,1.),vec3(.42,.72,1.),length(p-.5));
        gl_FragColor=vec4(c-k*vec3(.11,.081,.03),1.);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.renderOrder = -10
  mesh.frustumCulled = false
  scene.add(mesh)
  ctx.defer(() => {
    geometry.dispose()
    material.dispose()
  })
}
