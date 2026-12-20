// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface HistogramSnapshot {
  count: number
  sum: number
  min: number
  max: number
  mean: number
  p50: number
  p90: number
  p95: number
  p99: number
}

export interface MetricsSnapshot {
  counters: Record<string, number>
  gauges: Record<string, number>
  histograms: Record<string, HistogramSnapshot>
}

const RESERVOIR_SIZE = 2048

export class Histogram {
  private samples: number[] = []
  private seen = 0
  private sum = 0
  private min = Number.POSITIVE_INFINITY
  private max = Number.NEGATIVE_INFINITY

  observe(value: number): void {
    if (!Number.isFinite(value)) return
    this.seen += 1
    this.sum += value
    if (value < this.min) this.min = value
    if (value > this.max) this.max = value
    if (this.samples.length < RESERVOIR_SIZE) this.samples.push(value)
    else {
      // Deterministic reservoir: replace with a stride sample so long-running
      // processes still see the recent distribution without unbounded memory.
      const index = this.seen % RESERVOIR_SIZE
      this.samples[index] = value
    }
  }

  snapshot(): HistogramSnapshot {
    const sorted = [...this.samples].sort((a, b) => a - b)
    const at = (q: number) => (sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!)
    return {
      count: this.seen,
      sum: this.sum,
      min: this.seen === 0 ? 0 : this.min,
      max: this.seen === 0 ? 0 : this.max,
      mean: this.seen === 0 ? 0 : this.sum / this.seen,
      p50: at(0.5),
      p90: at(0.9),
      p95: at(0.95),
      p99: at(0.99),
    }
  }

  reset(): void {
    this.samples = []
    this.seen = 0
    this.sum = 0
    this.min = Number.POSITIVE_INFINITY
    this.max = Number.NEGATIVE_INFINITY
  }
}

/** Counter/gauge/histogram registry shared by every own driver. */
export class Metrics {
  private counters = new Map<string, number>()
  private gauges = new Map<string, number>()
  private histograms = new Map<string, Histogram>()

  increment(name: string, value = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + value)
  }

  gauge(name: string, value: number): void {
    this.gauges.set(name, value)
  }

  observe(name: string, value: number): void {
    let histogram = this.histograms.get(name)
    if (!histogram) {
      histogram = new Histogram()
      this.histograms.set(name, histogram)
    }
    histogram.observe(value)
  }

  async time<T>(name: string, fn: () => Promise<T> | T): Promise<T> {
    const start = performance.now()
    try {
      return await fn()
    } finally {
      this.observe(name, performance.now() - start)
    }
  }

  snapshot(): MetricsSnapshot {
    const histograms: Record<string, HistogramSnapshot> = {}
    for (const [name, histogram] of this.histograms) histograms[name] = histogram.snapshot()
    return {
      counters: Object.fromEntries(this.counters),
      gauges: Object.fromEntries(this.gauges),
      histograms,
    }
  }

  reset(): void {
    this.counters.clear()
    this.gauges.clear()
    for (const histogram of this.histograms.values()) histogram.reset()
  }

  merge(other: MetricsSnapshot): void {
    for (const [name, value] of Object.entries(other.counters)) this.increment(name, value)
    for (const [name, value] of Object.entries(other.gauges)) this.gauge(name, value)
  }
}

export function mergeSnapshots(...snapshots: MetricsSnapshot[]): MetricsSnapshot {
  const merged: MetricsSnapshot = { counters: {}, gauges: {}, histograms: {} }
  for (const snapshot of snapshots) {
    for (const [name, value] of Object.entries(snapshot.counters)) merged.counters[name] = (merged.counters[name] ?? 0) + value
    Object.assign(merged.gauges, snapshot.gauges)
    for (const [name, value] of Object.entries(snapshot.histograms)) {
      const current = merged.histograms[name]
      merged.histograms[name] = current
        ? {
            count: current.count + value.count,
            sum: current.sum + value.sum,
            min: Math.min(current.min, value.min),
            max: Math.max(current.max, value.max),
            mean: 0,
            p50: 0,
            p90: 0,
            p95: 0,
            p99: 0,
          }
        : { ...value }
    }
  }
  for (const [name, value] of Object.entries(merged.histograms)) {
    if (value.count > 0) value.mean = value.sum / value.count
  }
  return merged
}
