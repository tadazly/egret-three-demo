import { msg } from '../../lib/messages'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { ModelAsset } from 'egret-three-adapter/core'
import { asset, type DemoContext } from '../../lib/demo'
import { group } from '../../lib/ui'

export const finishes = [
  { name: 'Beach', swatch: 0xe7bba9, sky: 0x70517f, floor: 0xffd0e8, glow: 0xb5a1d8 },
  { name: 'Midnight', swatch: 0x186386, sky: 0x241942, floor: 0x8b74c3, glow: 0x6e77bd },
  { name: 'Street', swatch: 0x333337, sky: 0x2c2332, floor: 0xc9787b, glow: 0xb7657c },
] as const

// 三种灯光共用同一套灯，避免重建 PBR 着色器或改动共享 renderer。
export const lighting = [
  { name: msg.soft, key: 0xfff4ed, power: 3.1, fill: 0xe8e3ff, bounce: 1.9, rim: 0xffddfb, back: 3.4 },
  { name: msg.day, key: 0xffdb9a, power: 3.8, fill: 0xe1f5ff, bounce: 1.0, rim: 0xffcd80, back: 3.8 },
  { name: msg.neon, key: 0xb0bbff, power: 2.9, fill: 0x9ca7ff, bounce: 0.75, rim: 0xff44ab, back: 6.6 },
]

type Mapping = { material: number; variants: number[] }

/** 读取 GLB 自带的材质变体。这个模型仅含一个网格，屏幕两侧共享全部纹理。 */
export async function loadShoe(ctx: DemoContext) {
  const response = await fetch(asset('models/MaterialsVariantsShoe.glb'), { signal: ctx.signal })
  if (!response.ok) throw new Error(`无法加载球鞋模型（${response.status}）`)
  const gltf = await new GLTFLoader().parseAsync(await response.arrayBuffer(), '')
  const mesh = gltf.scene.getObjectByName('Shoe') as T.Mesh
  // #region 读取 KHR_materials_variants 材质映射
  const variants: { name: string }[] = gltf.userData.gltfExtensions.KHR_materials_variants.variants
  const mappings: Mapping[] = mesh.userData.gltfExtensions.KHR_materials_variants.mappings
  const materials = await Promise.all(
    finishes.map(async ({ name }) => {
      const id = variants.findIndex((item) => item.name === name.toLowerCase())
      const mapping = mappings.find((m) => m.variants.includes(id))
      if (!mapping) throw new Error(`模型缺少 ${name} 材质`)
      const variant = mesh.clone()
      variant.material = await gltf.parser.getDependency('material', mapping.material)
      gltf.parser.assignFinalMaterial(variant)
      return variant.material as T.MeshStandardMaterial
    }),
  )
  // #endregion

  // 将所有变体交给 ModelAsset 管理，包括加载后从未被用户选中的那一套。
  const model = new ModelAsset({ scene: new T.Mesh(mesh.geometry, materials) })
  ctx.defer(() => {
    model.dispose()
    const textures = materials.flatMap((m) => [
      m.map,
      m.aoMap,
      m.normalMap,
      m.roughnessMap,
      m.metalnessMap,
    ])
    const images = new Set(textures.map((map) => map?.image))
    for (const bitmap of images) {
      if (typeof ImageBitmap !== 'undefined' && bitmap instanceof ImageBitmap) bitmap.close()
    }
  })
  ctx.signal.throwIfAborted()
  return { model, materials }
}

// 视口内绘制渐变棚景和接触阴影。随镜头调整投影尺寸，无需离屏渲染或阴影贴图。
function createBackdrop() {
  const material = new T.ShaderMaterial({
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    uniforms: {
      sky: { value: new T.Color() },
      ground: { value: new T.Color() },
      glow: { value: new T.Color() },
      size: { value: new T.Vector2() },
    },
    vertexShader: `
      varying vec2 p;
      void main() { p = uv; gl_Position = vec4(position.xy, 1., 1.); }
    `,
    fragmentShader: `
      varying vec2 p;
      uniform vec3 sky, ground, glow;
      uniform vec2 size;
      void main() {
        float base = .5 - size.y * .34;
        vec2 d = (p - vec2(.41, .58)) * vec2(1.1, 1.7);
        vec3 color = mix(sky, glow, .56 * exp(-3.5 * dot(d, d)));
        float y = p.y - base - (p.x - .5) * .05;
        float band = exp(-y * y * (y > 0. ? 14. : 24.));
        color = mix(color, ground, .85 * band * (1. - .7 * (p.x - .5) * (p.x - .5)));
        vec2 s = vec2(p.x - .50, y) / size;
        color *= 1. - .52 * exp(-dot(s*s, vec2(6., 280.))) - .37 * exp(-dot(s*s, vec2(8., 1480.)));
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }
    `,
  })
  const plane = new T.Mesh(new T.PlaneGeometry(2, 2), material)
  plane.frustumCulled = false
  plane.renderOrder = -1
  return plane
}

export const initialView = { yaw: Math.PI + 0.52, pitch: 0.24, zoom: 1 }

export function studio(ctx: DemoContext, shoe: Awaited<ReturnType<typeof loadShoe>>, index: number) {
  const anchor = group(ctx.root)
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(28, 1, 0.1, 20)
  const instance = shoe.model.instantiate()
  const mesh = instance.root as T.Mesh
  mesh.position.set(-0.04, 0.13, 0)
  const backdrop = createBackdrop()
  const uniforms = backdrop.material.uniforms
  const sky = new T.Color()
  const ground = new T.Color()
  const glow = new T.Color()
  let fading = 0
  const fill = new T.HemisphereLight(0xffffff, 0xd0bfde)
  const key = new T.DirectionalLight()
  const rim = new T.DirectionalLight()
  key.position.set(-3, 4.6, 5.4)
  rim.position.set(4, 4, -3.4)
  scene.add(backdrop, key, fill, rim, mesh)

  ctx.defer(() => {
    instance.dispose()
    backdrop.geometry.dispose()
    backdrop.material.dispose()
  })
  const pose = { ...initialView }
  const target = { ...initialView }
  // #region 视图绑定与相机适配
  ctx.bind(anchor, {
    scene,
    camera,
    get width() {
      return anchor.width
    },
    get height() {
      return anchor.height
    },
    update(_time, width, height) {
      camera.aspect = width / height
      // 鞋的长度为 2 个场景单位，约占单侧视口宽度的 84%。
      const expanded = anchor.width === ctx.root.width
      const size = Math.min(width * 0.84, height * (expanded ? 1.16 : 0.94)) * pose.zoom
      camera.position.z = height / (size * Math.tan(T.MathUtils.degToRad(camera.fov / 2)))
      // 窄视口或缩小时相机会后退。在模型中心后方保留一个鞋长，避免旋转时截断鞋身。
      camera.far = Math.max(20, camera.position.z + 2)
      camera.updateProjectionMatrix()
      const shadowWidth = size * (0.64 + 0.36 * Math.abs(Math.cos(pose.yaw)))
      uniforms.size.value.set(shadowWidth / width, Math.min(size / height, 1.23))
    },
  })
  // #endregion

  return {
    anchor,
    pose,
    target,
    finish: index,
    recolor(i: number) {
      fading = this.finish === i ? 0 : 0.22
      this.finish = i
      mesh.material = shoe.materials[i]
      const appearance = finishes[i]
      sky.setHex(appearance.sky)
      glow.setHex(appearance.glow)
      ground.setHex(appearance.floor)
      if (!fading) {
        uniforms.sky.value.copy(sky)
        uniforms.glow.value.copy(glow)
        uniforms.ground.value.copy(ground)
      }
    },
    // #region 切换灯光预设
    illuminate(i: number) {
      const preset = lighting[i]
      key.color.setHex(preset.key)
      key.intensity = preset.power
      fill.color.setHex(preset.fill)
      fill.intensity = preset.bounce
      rim.color.setHex(preset.rim)
      rim.intensity = preset.back
    },
    // #endregion
    frame(dt: number) {
      if (fading > 0) {
        const progress = Math.min(dt / fading, 1)
        uniforms.sky.value.lerp(sky, progress)
        uniforms.glow.value.lerp(glow, progress)
        uniforms.ground.value.lerp(ground, progress)
        fading -= dt
      }
      // 大幅旋转后重置或重新同步时，沿最近方向转回目标角度。
      const turn = Math.PI * 2
      pose.yaw += Math.round((target.yaw - pose.yaw) / turn) * turn
      pose.yaw = T.MathUtils.damp(pose.yaw, target.yaw, 18, dt)
      pose.pitch = T.MathUtils.damp(pose.pitch, target.pitch, 18, dt)
      pose.zoom = T.MathUtils.damp(pose.zoom, target.zoom, 16, dt)
      mesh.rotation.set(pose.pitch, pose.yaw, 0.25, 'ZXY')
    },
  }
}
