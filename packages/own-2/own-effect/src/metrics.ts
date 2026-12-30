// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Exit } from "./core.ts"
import { makeEffect } from "./effect.ts"
import type { Effect } from "./types.ts"

export type MetricType = "counter" | "gauge" | "histogram" | "timer"

export interface MetricSample {
  readonly name: string
  readonly type: MetricType
  readonly value: number
  readonly tags: Readonly<Record<string, string>>
  readonly at: number
}

export interface MetricSnapshot {
  readonly samples: ReadonlyArray<MetricSample>
  readonly counters: Readonly<Record<string, number>>
  readonly gauges: Readonly<Record<string, number>>
  readonly histograms: Readonly<Record<string, { count: number; sum: number; min: number; max: number; buckets: number[] }>>
}

const DEFAULT_BUCKETS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000]

/** In-process metric registry with OTLP-friendly aggregation. */
export class MetricsRegistry {
  private readonly counterValues = new Map<string, number>()
  private readonly gaugeValues = new Map<string, number>()
  private readonly histogramValues = new Map<string, { count: number; sum: number; min: number; max: number; buckets: number[]; bounds: number[] }>()
  private readonly samples: MetricSample[] = []
  private readonly maxSamples: number

  constructor(options: { maxSamples?: number } = {}) {
    this.maxSamples = options.maxSamples ?? 10_000
  }

  counter(name: string, value = 1, tags: Record<string, string> = {}): void {
    const key = metricKey(name, tags)
    this.counterValues.set(key, (this.counterValues.get(key) ?? 0) + value)
    this.record({ name, type: "counter", value, tags, at: Date.now() })
  }

  gauge(name: string, value: number, tags: Record<string, string> = {}): void {
    this.gaugeValues.set(metricKey(name, tags), value)
    this.record({ name, type: "gauge", value, tags, at: Date.now() })
  }

  histogram(name: string, value: number, tags: Record<string, string> = {}, bounds = DEFAULT_BUCKETS): void {
    const key = metricKey(name, tags)
    const existing = this.histogramValues.get(key)
    const buckets = existing?.buckets ?? new Array(bounds.length).fill(0)
    for (let i = 0; i < bounds.length; i++) if (value <= bounds[i]!) buckets[i]! += 1
    this.histogramValues.set(key, {
      count: (existing?.count ?? 0) + 1,
      sum: (existing?.sum ?? 0) + value,
      min: existing ? Math.min(existing.min, value) : value,
      max: existing ? Math.max(existing.max, value) : value,
      buckets,
      bounds: existing?.bounds ?? bounds,
    })
    this.record({ name, type: "histogram", value, tags, at: Date.now() })
  }

  timer(name: string, durationMs: number, tags: Record<string, string> = {}): void {
    this.histogram(name, durationMs, tags)
    this.record({ name, type: "timer", value: durationMs, tags, at: Date.now() })
  }

  snapshot(): MetricSnapshot {
    return {
      samples: [...this.samples],
      counters: Object.fromEntries(this.counterValues),
      gauges: Object.fromEntries(this.gaugeValues),
      histograms: Object.fromEntries(this.histogramValues),
    }
  }

  reset(): void {
    this.counterValues.clear()
    this.gaugeValues.clear()
    this.histogramValues.clear()
    this.samples.length = 0
  }

  private record(sample: MetricSample): void {
    this.samples.push(sample)
    if (this.samples.length > this.maxSamples) this.samples.splice(0, this.samples.length - this.maxSamples)
  }
}

export const globalMetrics = new MetricsRegistry()

function metricKey(name: string, tags: Record<string, string>): string {
  const tagPart = Object.entries(tags)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, value]) => `${key}=${value}`)
    .join(",")
  return tagPart ? `${name}{${tagPart}}` : name
}

export interface Metric<A> {
  readonly name: string
  readonly type: MetricType
  update(value: number, tags?: Record<string, string>): Effect<void>
  increment(tags?: Record<string, string>): Effect<void>
  observe(value: number, tags?: Record<string, string>): Effect<void>
  snapshot(): A
}

export const Metric = {
  counter(name: string, options: { registry?: MetricsRegistry; tags?: Record<string, string> } = {}): Metric<number> {
    const registry = options.registry ?? globalMetrics
    const baseTags = options.tags ?? {}
    return {
      name,
      type: "counter",
      update: (value, tags) => effect(() => registry.counter(name, value, { ...baseTags, ...tags })),
      increment: (tags) => effect(() => registry.counter(name, 1, { ...baseTags, ...tags })),
      observe: (value, tags) => effect(() => registry.counter(name, value, { ...baseTags, ...tags })),
      snapshot: () => registry.snapshot().counters[metricKey(name, baseTags)] ?? 0,
    }
  },

  gauge(name: string, options: { registry?: MetricsRegistry; tags?: Record<string, string> } = {}): Metric<number> {
    const registry = options.registry ?? globalMetrics
    const baseTags = options.tags ?? {}
    return {
      name,
      type: "gauge",
      update: (value, tags) => effect(() => registry.gauge(name, value, { ...baseTags, ...tags })),
      increment: (tags) => effect(() => registry.gauge(name, (registry.snapshot().gauges[metricKey(name, baseTags)] ?? 0) + 1, { ...baseTags, ...tags })),
      observe: (value, tags) => effect(() => registry.gauge(name, value, { ...baseTags, ...tags })),
      snapshot: () => registry.snapshot().gauges[metricKey(name, baseTags)] ?? 0,
    }
  },

  histogram(name: string, options: { registry?: MetricsRegistry; tags?: Record<string, string> } = {}): Metric<number> {
    const registry = options.registry ?? globalMetrics
    const baseTags = options.tags ?? {}
    return {
      name,
      type: "histogram",
      update: (value, tags) => effect(() => registry.histogram(name, value, { ...baseTags, ...tags })),
      increment: (tags) => effect(() => registry.histogram(name, 1, { ...baseTags, ...tags })),
      observe: (value, tags) => effect(() => registry.histogram(name, value, { ...baseTags, ...tags })),
      snapshot: () => registry.snapshot().histograms[metricKey(name, baseTags)]?.sum ?? 0,
    }
  },

  /** Times an effect and records the duration as a histogram. */
  trackDuration<A, E, R>(name: string, effect: Effect<A, E, R>, options: { registry?: MetricsRegistry; tags?: Record<string, string> } = {}): Effect<A, E, R> {
    const registry = options.registry ?? globalMetrics
    return makeEffect(async (ctx) => {
      const started = ctx.clock.now()
      const exit = await effect.run(ctx)
      registry.timer(name, ctx.clock.now() - started, { ...(options.tags ?? {}), status: Exit.isSuccess(exit) ? "ok" : "error" })
      return exit
    })
  },
}

function effect(run: () => void): Effect<void> {
  return makeEffect(async () => {
    run()
    return Exit.succeed(undefined)
  })
}
