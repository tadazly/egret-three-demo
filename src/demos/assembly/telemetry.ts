export const presets = [
  {
    label: { en: 'Idle', zh: '怠速' },
    speed: 3200,
    power: 86,
    temp: 38,
    rms: [0.12, 0.08, 0.15],
  },
  {
    label: { en: 'Cruise', zh: '巡航' },
    speed: 12480,
    power: 624,
    temp: 72,
    rms: [0.42, 0.24, 0.38],
  },
  {
    label: { en: 'Boost', zh: '增压' },
    speed: 15200,
    power: 920,
    temp: 91,
    rms: [0.78, 0.59, 0.74],
  },
]

const turn = Math.PI * 2
const samplesPerSecond = 5
export const plotRate = 30

// #region 根据运行模式模拟仪表读数
/** 读数每 200 ms 刷新，曲线单独滚动。同一时间点的读数与播放帧率无关。 */
export function readings(time: number, mode: number, part: number) {
  const base = presets[mode]
  const tick = Math.floor(time * samplesPerSecond + 1e-6)
  const angle = ((tick % (10 * samplesPerSecond)) / (10 * samplesPerSecond)) * turn
  const load = 0.64 * Math.sin(angle * 2) + 0.27 * Math.sin(angle * 5) + 0.09 * Math.sin(angle * 9)
  const speed = Math.round(base.speed * (1 + load * 0.047))
  const power = Math.round(base.power * (1 + load * 0.078))
  const temp = Math.round(base.temp + 2.1 * Math.sin(angle) + 0.9 * Math.sin(2 * angle))
  const vibration = base.rms[part] * (1 + load * 0.18 + 0.065 * Math.sin(angle * (part + 4)))
  return { speed, percent: Math.round(speed / 160), power, temp, rms: Math.round(vibration * 100) / 100 }
}
// #endregion

export type Readings = ReturnType<typeof readings>

/** 模拟振动包络，多个采样点共用一个相位，整条曲线连续向左移动。 */
export function waveform(time: number, mode: number, part: number, rms: number) {
  const path: number[] = []
  const phase = ((time % 10) / 10) * turn * (10 + mode * 2)
  for (let i = 0; i <= 148; i++) {
    const a = i * (0.28 + mode * 0.06 + part * 0.09) + phase
    const v = Math.sin(a) + 0.4 * Math.cos(4 * a) + 0.26 * Math.sin(6.5 * a)
    path.push(i * 1.98, v * (3.8 + 12 * rms))
  }
  return path
}
