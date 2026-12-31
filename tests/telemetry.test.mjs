import test from 'node:test'
import assert from 'node:assert/strict'
import { presets, readings, waveform } from '../src/demos/assembly/telemetry.ts'

test('每种工况的转速、百分比、功率、温度和振动读数都会变化', () => {
  for (const [mode, base] of presets.entries()) {
    for (const part of base.rms.keys()) {
      const samples = Array.from({ length: 50 }, (_, i) => readings(i / 5, mode, part))
      for (const key of Object.keys(samples[0])) {
        assert.ok(new Set(samples.map((state) => state[key])).size > 1, key)
      }
      for (const { speed, percent, power, temp, rms } of samples) {
        assert.ok(speed > 0 && speed <= 16000)
        assert.equal(percent, Math.round((speed / 16000) * 100))
        assert.ok(power > 0 && power < 1000 && temp > 0 && temp < 110 && rms > 0)
      }
    }
  }
})

test('读数按固定周期采样，重复播放和倒拖不改变结果', () => {
  const origin = readings(0, 1, 0)
  assert.deepEqual(origin, { speed: 12480, percent: 78, power: 624, temp: 72, rms: 0.42 })
  assert.deepEqual(readings(0.199, 1, 0), origin)
  assert.notDeepEqual(readings(0.2, 1, 0), origin)
  assert.deepEqual(readings(10, 1, 0), origin)
  for (const t of [2.4, 3.9, 7.3, 9.8]) {
    const sample = readings(t, 2, 2)
    assert.deepEqual(readings(t + 10, 2, 2), sample)
    assert.deepEqual(readings(t, 2, 2), sample)
  }
})

test('切换部件只改变对应振动，波形在相邻两次数值刷新之间继续滚动', () => {
  const { rms: a, ...rotor } = readings(0, 1, 0)
  const { rms: b, ...bearing } = readings(0, 1, 2)
  assert.deepEqual(rotor, bearing)
  assert.notEqual(a, b)
  const start = waveform(0, 1, 0, a)
  assert.notDeepEqual(start, waveform(0.1, 1, 0, a))
  assert.deepEqual(start, waveform(10, 1, 0, a))
  assert.notDeepEqual(start, waveform(0, 1, 2, b))
})
