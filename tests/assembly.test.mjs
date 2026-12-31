import test from 'node:test'
import assert from 'node:assert/strict'
import { Euler, Vector3 } from 'three'
import { cues, phaseAt, transform, separation, dockedCount } from '../src/demos/assembly/motion.ts'

const total = 79
const orders = Array.from({ length: total }, (_, i) => i)

test('爆开前和归位后使用屏幕 UI，分解视图中所有组件均已展开', () => {
  assert.deepEqual([0, cues.burst, cues.hold, cues.return, cues.lock, cues.end].map(phaseAt), [
    'flat',
    'burst',
    'spread',
    'return',
    'flat',
    'flat',
  ])
  for (const order of orders) {
    assert.equal(separation(cues.burst, order, total).amount, 0)
    assert.equal(separation(cues.hold, order, total).amount, 1)
    assert.equal(separation(cues.return, order, total).amount, 1)
    assert.equal(separation(cues.lock, order, total).amount, 0)
  }
})

test('时间轴上的归位计数与实际落位顺序一致', () => {
  const counts = new Set()
  for (let frame = 0; frame <= Math.ceil((cues.lock - cues.return) * 60); frame++) {
    const time = cues.return + frame / 60
    const count = dockedCount(time, orders.length)
    const settled = orders.filter((order) => separation(time, order, total).amount === 0)
    assert.deepEqual(settled, orders.slice(0, count))
    counts.add(count)
  }
  assert.deepEqual([...counts], [...orders, total])
})

test('来回拖动后同一时间点的姿态不变，切回 2D 前与原位置重合', () => {
  for (const order of orders) {
    const tile = {
      root: { x: 72, y: 210, width: 334, height: 139 },
      target: [221, 277, 65, 14, 32, -4],
    }
    const pose = (time) => transform(tile, time, 1340, order, total)
    const times = [0, 2.52, cues.hold, 6.5, 8.8, cues.lock, cues.end]
    const forward = times.map(pose)
    assert.deepEqual([...times].reverse().map(pose).reverse(), forward)
    for (const time of [cues.burst, cues.lock, cues.end]) {
      const s = pose(time)
      assert.equal(s.x, 72 + 334 / 2 - 720)
      assert.equal(s.y, 371 - 210 - 139 / 2)
      assert.equal(s.scale, 1)
      assert.ok([s.z, s.rx, s.ry, s.rz].every((v) => v === 0))
    }
  }
})

test('所有纸片在分解阶段保持同一姿态，文字不随时间漂移', () => {
  for (const order of orders) {
    const tile = {
      root: { x: 72, y: 210, width: 58, height: 21 },
      target: [130 + order * 13, 160 + order * 4, (order - 40) * 6, -8, 0.92],
    }
    const pose = (time) => transform(tile, time, 1340, order, total)
    const start = pose(cues.hold)
    for (let i = 1; i < (cues.return - cues.hold) * 60; i++) {
      assert.deepEqual(pose(cues.hold + i / 60), start)
    }
    assert.deepEqual(pose(cues.return), start)
  }
})

test('归位队列按实际数量分配延迟，最后一片在切回屏幕前就位', () => {
  for (const count of [2, 16, 79, 128]) {
    assert.equal(dockedCount(cues.return, count), 0)
    assert.equal(dockedCount(cues.lock - 0.001, count), count - 1)
    assert.equal(dockedCount(cues.lock, count), count)
  }
})

test('标题和底部刻度的投影在分离过程中不越过画布或播放栏', () => {
  const tiles = [
    {
      id: 'title.title',
      root: { x: 714, y: 35, width: 220, height: 42 },
      target: [853, 49, 44, -5, 1.06],
      order: 76,
    },
    {
      id: 'dial.tick0',
      root: { x: 720, y: 341, width: 245, height: 245 },
      target: [894, 495, -312, -6, 0.97, 17, -10],
      order: 36,
    },
    {
      id: 'dial.tick1',
      root: { x: 475, y: 341, width: 245, height: 245 },
      target: [550, 494, -268, 6, 0.95, -17, 18],
      order: 38,
    },
  ]
  const distance = 371 / Math.tan((31 * Math.PI) / 360)
  for (const tile of tiles) {
    const { width, height } = tile.root
    for (let time = cues.burst; time < cues.hold; time += 1 / 60) {
      const pose = transform(tile, time, distance, tile.order, total)
      const euler = new Euler(pose.rx, pose.ry, pose.rz)
      for (const x of [-width / 2, width / 2]) {
        for (const y of [-height / 2, height / 2]) {
          const p = new Vector3(x, y, 0).multiplyScalar(pose.scale).applyEuler(euler)
          const k = 1 - (p.z + pose.z) / distance
          const top = 371 - (p.y + pose.y) / k
          assert.ok(top >= 0 && top < 642, tile.id + ' y=' + top)
        }
      }
    }
  }
})
