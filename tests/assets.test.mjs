import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url))
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')

const digests = {
  RobotExpressive: '047f5e5fb3bb6d378bd1df16ca6137f2a596c99b3a1b5690b4020c05aaf6f319',
  LittlestTokyo: '8375c2aa6808e28ad1cb9c0d43e1513f57ffd7865244bf66bbbd5bb0e907e06d',
  Fox: 'd97044e701822bac5a62696459b27d7b375aada5de8574ed4362edbba94771f7',
  MaterialsVariantsShoe: 'e1d7cb190382111e5a5b37b51e9a7f007f7eb2ab1b6185e0188e8d0a0d1265a7',
}

function parseGlb(name) {
  const file = read('public/models/' + name + '.glb')
  assert.equal(sha(file), digests[name], name + ' 文件校验失败')
  assert.equal(file.toString('ascii', 0, 4), 'glTF')
  assert.equal(file.readUInt32LE(4), 2)
  assert.equal(file.readUInt32LE(8), file.length)
  assert.equal(file.toString('ascii', 16, 20), 'JSON')
  const model = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)))
  for (const resource of [...model.buffers, ...(model.images ?? [])]) {
    assert.ok(!resource.uri || resource.uri.startsWith('data:'), '模型不应请求外部资源')
  }
  return model
}

test('机器人模型包含舞台动作和目镜节点', () => {
  const robot = parseGlb('RobotExpressive')
  const actions = new Set(robot.animations.map((a) => a.name))
  for (const action of ['Dance', 'Jump', 'Running', 'Walking', 'ThumbsUp', 'Wave', 'Yes', 'No', 'Idle'])
    assert.ok(actions.has(action), action)
  assert.ok(robot.nodes.some((n) => n.name === 'Head'))
})

test('东京模型包含电车、动画和 Draco 几何体', () => {
  const city = parseGlb('LittlestTokyo')
  assert.ok(city.nodes.some((n) => n.name === 'Object675'))
  assert.ok(city.animations[0].channels.length > 0)
  assert.ok(city.extensionsUsed.includes('KHR_draco_mesh_compression'))
  for (const name of ['draco_decoder.wasm', 'draco_wasm_wrapper.js']) {
    assert.equal(
      sha(read('public/draco/' + name)),
      sha(read('node_modules/three/examples/jsm/libs/draco/gltf/' + name)),
    )
  }
})

test('图鉴包含三组骨骼动画', () => {
  const fox = parseGlb('Fox')
  assert.deepEqual(
    fox.animations.map((a) => a.name),
    ['Survey', 'Walk', 'Run'],
  )
  assert.ok(fox.skins.length)
})

test('球鞋三种配色都能映射到有效材质', () => {
  const shoe = parseGlb('MaterialsVariantsShoe')
  const variants = shoe.extensions.KHR_materials_variants.variants.map((v) => v.name)
  assert.deepEqual(variants.slice().sort(), ['beach', 'midnight', 'street'])
  const mappings = shoe.meshes[0].primitives[0].extensions.KHR_materials_variants.mappings
  variants.forEach((name, i) => {
    const id = mappings.find((m) => m.variants.includes(i))?.material
    assert.ok(shoe.materials[id], name)
  })
})

test('EUI 和类型声明来自同一版官方发行文件', () => {
  assert.equal(
    sha(read('public/vendor/eui.min.js')),
    '056c73a840527220f739b0ebc2525a21e506d62e4059a28faf761c903ed1b281',
  )
  assert.equal(
    sha(read('src/types/egret.d.ts')),
    '7cf6086342cba2839a132700553fbbc57f503442a7b9f2c9125822bbe3cf4105',
  )
  assert.equal(
    sha(read('src/types/eui.d.ts')),
    '7d33d153aae97d328127e15012f5370d236e846897bc087650bd35dda950734a',
  )
})

test('部署目录包含素材署名及许可文本', () => {
  const credits = read('credits.html').toString()
  for (const name of Object.keys(digests)) assert.ok(credits.includes(name + '.glb'))
  for (const item of ['Glen Fox', 'Shopify', 'PixelMannen', 'tomkranis', 'AsoboStudio', 'scurest'])
    assert.ok(credits.includes(item), item)
  for (const match of credits.matchAll(/href="\.\/([^"]+)"/g)) {
    assert.ok(read('public/' + match[1]).byteLength)
  }
})
