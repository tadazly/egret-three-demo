import test from 'node:test'
import assert from 'node:assert/strict'
import { cues, phaseAt, transform, separation, dockedCount } from '../src/demos/assembly/motion.ts'

const orders = Array.from({ length: 16 }, (_, i) => i)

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
    assert.equal(separation(cues.burst, order).amount, 0)
    assert.equal(separation(cues.hold, order).amount, 1)
    assert.equal(separation(cues.return, order).amount, 1)
    assert.equal(separation(cues.lock, order).amount, 0)
  }
})

test('时间轴上的归位计数与实际落位顺序一致', () => {
  const counts = new Set()
  for (let frame = 0; frame <= Math.ceil((cues.lock - cues.return) * 60); frame++) {
    const time = cues.return + frame / 60
    const count = dockedCount(time, orders.length)
    const settled = orders.filter((order) => separation(time, order).amount === 0)
    assert.deepEqual(settled, orders.slice(0, count))
    counts.add(count)
  }
  assert.deepEqual([...counts], [...orders, 16])
})

test('来回拖动后同一时间点的姿态不变，切回 2D 前与原位置重合', () => {
  for (const order of orders) {
    const tile = {
      root: { x: 72, y: 210, width: 334, height: 139 },
      order,
      kind: ['rotor', 'title', 'case', 'dial'][order % 4],
      spread: [221, 277, 65, 14, 32, -4],
    }
    const pose = (time) => transform(tile, time, 1340)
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
