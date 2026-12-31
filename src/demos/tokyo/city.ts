import * as T from 'three'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { ModelAsset } from 'egret-three-adapter'
import { asset, type DemoContext } from '../../lib/demo'
import skyURL from './sky.webp'

async function loadModel(ctx: DemoContext) {
  const response = await fetch(asset('models/LittlestTokyo.glb'), { signal: ctx.signal })
  if (!response.ok) throw new Error(`LittlestTokyo.glb (${response.status})`)
  const buffer = await response.arrayBuffer()
  const draco = new DRACOLoader().setWorkerLimit(2).setDecoderPath({
    js: asset('draco/draco_wasm_wrapper.js'),
    wasm: asset('draco/draco_decoder.wasm'),
  })
  try {
    const gltf = await new GLTFLoader().setDRACOLoader(draco).parseAsync(buffer, '')
    const model = new ModelAsset(gltf)
    ctx.defer(() => model.dispose())
    ctx.signal.throwIfAborted()
    const instance = model.instantiate()
    ctx.defer(() => instance.dispose())
    return instance
  } finally {
    // 退出时若仍在解码，先等待 parseAsync 收尾，防止留下永远等不到响应的任务。
    draco.dispose()
  }
}

export async function loadCity(ctx: DemoContext) {
  const [city, sky] = await Promise.all([
    loadModel(ctx),
    new T.TextureLoader().loadAsync(skyURL).then((texture) => {
      ctx.defer(() => texture.dispose())
      return texture
    }),
  ])
  ctx.signal.throwIfAborted()
  const scene = new T.Scene()
  sky.colorSpace = T.SRGBColorSpace
  scene.background = sky
  const reflection = sky.clone()
  reflection.mapping = T.EquirectangularReflectionMapping
  scene.environment = reflection
  scene.environmentIntensity = 0.64
  ctx.defer(() => reflection.dispose())
  const sun = new T.DirectionalLight(0xffeed7, 1.75)
  sun.position.set(-3, 6, -3)
  scene.add(city.root, sun, new T.HemisphereLight(0xf3faff, 0xffeddc, 2.24))

  const clip = city.animations[0]
  const tram = city.root.getObjectByName('Object675')
  if (!tram || !clip) throw new Error('场景缺少电车节点或动画')
  city.mixer.clipAction(clip).play()
  const buildings: T.Mesh[] = []
  city.root.traverse((node) => {
    if (node instanceof T.Mesh && node.material.depthWrite && !node.material.transparent) {
      buildings.push(node)
    }
  })
  return { scene, sky, tram, buildings, mixer: city.mixer, duration: clip.duration }
}
