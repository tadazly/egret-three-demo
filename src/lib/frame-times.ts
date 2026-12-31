/** E3A 给出每帧开始的时间（秒）。保留真实间隔，不套用动画更新的步长上限。 */
export class FrameTimes {
  private readonly values = new Float64Array(300)
  private next = 0
  private count = 0
  private previous?: number
  private updated = 0

  reset() {
    this.next = this.count = 0
    this.previous = undefined
  }

  /** 每帧只写入一个值。每半秒汇总一次，按记录顺序返回绘图数据。 */
  sample(now: number) {
    const previous = this.previous
    if (previous === undefined) {
      this.previous = this.updated = now
      return
    }
    if (now <= previous) return
    this.previous = now
    const size = this.values.length
    this.values[this.next] = (now - previous) * 1000
    this.next = (this.next + 1) % size
    this.count = Math.min(this.count + 1, size)
    if (now - this.updated < 0.5) return
    this.updated = now

    const n = this.count
    const intervals = new Float64Array(n)
    let sum = 0
    for (let i = 0; i < n; i++) {
      const value = this.values[(this.next + size - n + i) % size]
      intervals[i] = value
      sum += value
    }
    const sorted = intervals.slice().sort()
    const mean = sum / n
    return {
      intervals,
      fps: 1000 / mean,
      mean,
      // 最近秩法。样本不足时暂不显示分位数，避免把最大值当作稳定的尾部读数。
      p95: n >= 20 ? sorted[Math.ceil(n * 0.95) - 1] : undefined,
      p99: n >= 100 ? sorted[Math.ceil(n * 0.99) - 1] : undefined,
    }
  }
}
