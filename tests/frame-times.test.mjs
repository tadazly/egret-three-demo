import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FrameTimes } from '../src/lib/frame-times.ts'

test('按实际帧间隔计算 FPS，不计入第一帧之前的等待时间', () => {
  const times = new FrameTimes()
  assert.equal(times.sample(100), undefined)
  for (let i = 1; i < 32; i++) assert.equal(times.sample(100 + i / 64), undefined)
  const window = times.sample(100.5)
  assert.equal(window.intervals.length, 32)
  assert.equal(window.fps, 64)
  assert.equal(window.mean, 15.625)
  assert.equal(window.p95, 15.625)
  assert.equal(window.p99, undefined)
  times.reset()
  assert.equal(times.sample(900), undefined)
  assert.equal(times.sample(900), undefined)
  const first = times.sample(900.5)
  assert.equal(first.intervals.length, 1)
  assert.equal(first.mean, 500)
  assert.equal(first.p95, undefined)
  assert.equal(first.p99, undefined)
})

test('P95 和 P99 采用最近秩法，在样本达到 20 个和 100 个时分别显示', () => {
  const times = new FrameTimes()
  let now = 0
  times.sample(now)
  for (let i = 1; i <= 100; i++) {
    const result = times.sample((now += i / 2))
    assert.equal(result.p95, i < 20 ? undefined : Math.ceil(i * 0.95) * 500)
    assert.equal(result.p99, i < 100 ? undefined : 49_500)
  }
})

test('滑动窗口只保留最近 300 个间隔，计算分位数不改变曲线顺序或截断长帧', () => {
  const times = new FrameTimes()
  let now = 0
  times.sample(now)
  for (let i = 0; i < 13; i++) times.sample(++now)
  // 284 个 15.625 ms、12 个 31.25 ms、3 个 125 ms 和 1 个 750 ms 的帧间隔。
  const seconds = [...Array(12).fill(1 / 32), ...Array(284).fill(1 / 64), 0.125, 0.125, 0.125, 0.75]
  let last
  for (const dt of seconds) last = times.sample((now += dt))
  assert.deepEqual(
    Array.from(last.intervals),
    seconds.map((s) => s * 1000),
  )
  assert.equal(last.p95, 31.25)
  assert.equal(last.p99, 125)
  assert.equal(last.mean, (1000 * (now - 13)) / 300)
  assert.equal(last.fps, 1000 / last.mean)
})
