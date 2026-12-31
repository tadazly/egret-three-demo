import { msg } from '../../lib/messages'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { ModelAsset } from 'egret-three-adapter/core'
import type { DemoContext } from '../../lib/demo'

export const motions = [
  { clip: 'Survey', name: msg.survey },
  { clip: 'Walk', name: msg.stroll },
  { clip: 'Run', name: msg.run },
] as const

/** 上游模型省略了眼鼻。合成一小块几何体挂到头骨，随动作移动并在所有实例间共享。 */
export function addFace(model: THREE.Object3D) {
  const head = model.getObjectByName('b_Head_05')
  if (!head) return
  const pieces = [new THREE.IcosahedronGeometry(1, 1).scale(1.85, 1.55, 2.6).translate(30.6, 1.6, 0)]
  for (const side of [-1, 1]) {
    pieces.push(new THREE.IcosahedronGeometry(1.65, 1).translate(17, 4.6, 7.3 * side))
  }
  const face = new THREE.Mesh(
    mergeGeometries(pieces),
    new THREE.MeshStandardMaterial({ color: 0x251819, roughness: 0.29 }),
  )
  head.add(face)
  pieces.forEach((piece) => piece.dispose())
}

/** 每个窗口独占相机、骨架和混合器。网格、贴图及三个动作片段归同一份 ModelAsset 所有。 */
export function bindFox(
  ctx: DemoContext,
  asset: ModelAsset,
  slot: eui.Group,
  index: number,
  detail = false,
) {
  const fox = asset.instantiate()
  const scene = new THREE.Scene()
  const sun = new THREE.DirectionalLight(0xffefd7, 2.4)
  sun.position.set(-3, 5, 3)
  const light = new THREE.HemisphereLight(0xfff4e0, 0xffdfbe, 2)
  scene.add(fox.root, sun, light)

  // Fox 朝 +Z，尾巴比头部长。以身体而非原点取景，留出跑动时四肢的活动范围。
  fox.root.position.z = 11
  const motion = index % motions.length
  const halfWidth = detail ? 91 : [77, 82, 88][motion]
  const halfHeight = (halfWidth * slot.height) / slot.width
  const camera = new THREE.OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, 1, 600)
  const centerY = halfWidth * 0.49
  camera.position.set(-255, centerY + 21, detail ? 49 : [142, 123, 67][motion])
  camera.lookAt(0, centerY, 0)

  function play(motion: number, offset = 0) {
    const clip = fox.animations.find((a) => a.name === motions[motion].clip)!
    fox.mixer.stopAllAction()
    fox.mixer.clipAction(clip).play()
    fox.mixer.update(offset % clip.duration)
  }
  play(motion, index * 0.37)

  // #region 仅在视口可见时推进骨骼动画
  let previous = 0
  const unbind = ctx.bind(slot, {
    scene,
    camera,
    width: slot.width,
    height: slot.height,
    // E3A 在视口与裁剪区域相交时才调用 update，离屏期间不推进骨骼。
    update(time) {
      if (previous) fox.mixer.update(Math.min(0.05, time - previous))
      previous = time
    },
  })
  // #endregion
  return {
    play,
    turn(yaw: number) {
      fox.root.rotation.y = yaw
      fox.root.position.set(Math.sin(yaw) * 11, 0, Math.cos(yaw) * 11)
    },
    dispose() {
      unbind()
      fox.dispose()
    },
  }
}
