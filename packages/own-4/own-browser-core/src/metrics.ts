// Copyright (c) 2026 onelpawarai. All rights reserved.

export type Labels = Record<string, string | number | boolean>

interface Series {
  count: number
  sum: number
  min: number
  max: number
  buckets: Map<number, number>
}

export interface HistogramSnapshot {
  count: number
  sum: number
  min: number
  max: number
  mean: number
  p50: number
  p95: number
  p99: number
}

export interface MetricsSnapshot {
  counters: Record<string, number>
  gauges: Record<string, number>
  histograms: Record<string, HistogramSnapshot>
}

const DEFAULT_BUCKETS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000]

function seriesKey(name: string, labels?: Labels): string {
  if (!labels) return name
  const parts = Object.entries(labels)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}="${String(value).replaceAll('"', '\\"')}"`)
  return parts.length === 0 ? name : `${name}{${parts.join(",")}}`
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))
  return sorted[index]
}

/**
 * In-process metrics with Prometheus-compatible text export. Keeps raw samples
 * for histograms (bounded by `maxSamplesPerSeries`) so percentiles stay honest
 * instead of being interpolated from coarse buckets.
 */
export class Metrics {
  #counters = new Map<string, number>()
  #gauges = new Map<string, number>()
  #histograms = new Map<string, Series>()
  #samples = new Map<string, number[]>()
  readonly maxSamplesPerSeries: number
  readonly buckets: number[]

  constructor(options: { maxSamplesPerSeries?: number; buckets?: number[] } = {}) {
    this.maxSamplesPerSeries = options.maxSamplesPerSeries ?? 2048
    this.buckets = options.buckets ?? DEFAULT_BUCKETS
  }

  increment(name: string, value = 1, labels?: Labels): number {
    const key = seriesKey(name, labels)
    const next = (this.#counters.get(key) ?? 0) + value
    this.#counters.set(key, next)
    return next
  }

  gauge(name: string, value: number, labels?: Labels): void {
    this.#gauges.set(seriesKey(name, labels), value)
  }

  observe(name: string, value: number, labels?: Labels): void {
    const key = seriesKey(name, labels)
    const series = this.#histograms.get(key) ?? { count: 0, sum: 0, min: Infinity, max: -Infinity, buckets: new Map() }
    series.count += 1
    series.sum += value
    series.min = Math.min(series.min, value)
    series.max = Math.max(series.max, value)
    for (const bucket of this.buckets) {
      if (value <= bucket) series.buckets.set(bucket, (series.buckets.get(bucket) ?? 0) + 1)
    }
    this.#histograms.set(key, series)
    const samples = this.#samples.get(key) ?? []
    samples.push(value)
    if (samples.length > this.maxSamplesPerSeries) samples.splice(0, samples.length - this.maxSamplesPerSeries)
    this.#samples.set(key, samples)
  }

  /** Runs `fn`, records its duration under `${name}.ms` and a `_total` counter. */
  async time<T>(name: string, fn: () => Promise<T> | T, labels?: Labels): Promise<T> {
    const start = performance.now()
    try {
      const result = await fn()
      this.increment(`${name}.ok`, 1, labels)
      return result
    } catch (error) {
      this.increment(`${name}.error`, 1, labels)
      throw error
    } finally {
      this.observe(`${name}.ms`, performance.now() - start, labels)
    }
  }

  snapshot(): MetricsSnapshot {
    const histograms: Record<string, HistogramSnapshot> = {}
    for (const [key, series] of this.#histograms) {
      const samples = [...(this.#samples.get(key) ?? [])].sort((a, b) => a - b)
      histograms[key] = {
        count: series.count,
        sum: series.sum,
        min: series.min === Infinity ? 0 : series.min,
        max: series.max === -Infinity ? 0 : series.max,
        mean: series.count === 0 ? 0 : series.sum / series.count,
        p50: quantile(samples, 0.5),
        p95: quantile(samples, 0.95),
        p99: quantile(samples, 0.99),
      }
    }
    return {
      counters: Object.fromEntries(this.#counters),
      gauges: Object.fromEntries(this.#gauges),
      histograms,
    }
  }

  prometheus(): string {
    const lines: string[] = []
    for (const [key, value] of this.#counters) lines.push(`${key} ${value}`)
    for (const [key, value] of this.#gauges) lines.push(`${key} ${value}`)
    for (const [key, series] of this.#histograms) {
      const base = key.includes("{") ? `${key.slice(0, key.indexOf("{"))}_bucket${key.slice(key.indexOf("{"))}` : `${key}_bucket`
      let cumulative = 0
      for (const bucket of this.buckets) {
        cumulative = series.buckets.get(bucket) ?? cumulative
        lines.push(`${base}{le="${bucket}"} ${cumulative}`)
      }
      lines.push(`${base}{le="+Inf"} ${series.count}`)
      const suffix = key.includes("{") ? key.replace("{", "_sum{") : `${key}_sum`
      lines.push(`${suffix} ${series.sum}`)
      lines.push(`${key.includes("{") ? key.replace("{", "_count{") : `${key}_count`} ${series.count}`)
    }
    return lines.join("\n")
  }

  reset(): void {
    this.#counters.clear()
    this.#gauges.clear()
    this.#histograms.clear()
    this.#samples.clear()
  }
}
