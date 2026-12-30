// Copyright (c) 2026 onelpawarai. All rights reserved.

export type MetricEventName =
  | "request.start"
  | "request.end"
  | "request.retry"
  | "request.error"
  | "rate_limit"
  | "cache.hit"
  | "cache.miss"
  | "key.rotate"
  | "token.usage"
  | "stream.chunk"

export interface MetricEvent {
  name: MetricEventName
  timestamp: number
  provider?: string
  modelId?: string
  requestId?: string
  durationMs?: number
  status?: number
  attempt?: number
  value?: number
  labels?: Record<string, string | number | boolean>
  error?: unknown
  usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number }
}

export interface MetricsSink {
  record(event: MetricEvent): void
}

export class NoopMetrics implements MetricsSink {
  record(): void {}
}

export const noopMetrics: MetricsSink = new NoopMetrics()

export interface MetricSummary {
  count: number
  sum: number
  min: number
  max: number
  mean: number
  p50: number
  p95: number
  p99: number
}

/** In-process metrics used by tests, health endpoints and the desktop UI. */
export class InMemoryMetrics implements MetricsSink {
  private readonly counters = new Map<string, number>()
  private readonly histograms = new Map<string, number[]>()
  private readonly events: MetricEvent[] = []
  private readonly maxEvents: number

  constructor(options: { maxEvents?: number } = {}) {
    this.maxEvents = options.maxEvents ?? 1000
  }

  record(event: MetricEvent): void {
    const name = this.keyOf(event)
    this.counters.set(name, (this.counters.get(name) ?? 0) + 1)
    if (event.durationMs !== undefined) {
      const bucket = this.histograms.get(name) ?? []
      bucket.push(event.durationMs)
      this.histograms.set(name, bucket)
    }
    if (event.usage) {
      const input = this.counters.get("tokens.input") ?? 0
      const output = this.counters.get("tokens.output") ?? 0
      this.counters.set("tokens.input", input + (event.usage.inputTokens ?? 0))
      this.counters.set("tokens.output", output + (event.usage.outputTokens ?? 0))
    }
    this.events.push(event)
    if (this.events.length > this.maxEvents) this.events.shift()
  }

  private keyOf(event: MetricEvent): string {
    return [event.name, event.provider, event.modelId].filter(Boolean).join("|")
  }

  counter(name: string): number {
    return this.counters.get(name) ?? 0
  }

  countersSnapshot(): Record<string, number> {
    return Object.fromEntries(this.counters)
  }

  histogram(name: string): MetricSummary | undefined {
    const values = this.histograms.get(name)
    if (!values || values.length === 0) return undefined
    const sorted = [...values].sort((a, b) => a - b)
    const percentile = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0
    const sum = sorted.reduce((acc, value) => acc + value, 0)
    return {
      count: sorted.length,
      sum,
      min: sorted[0],
      max: sorted[sorted.length - 1],
      mean: sum / sorted.length,
      p50: percentile(50),
      p95: percentile(95),
      p99: percentile(99),
    }
  }

  recent(limit = 50): MetricEvent[] {
    return this.events.slice(-limit)
  }

  reset(): void {
    this.counters.clear()
    this.histograms.clear()
    this.events.length = 0
  }
}

export class CompositeMetrics implements MetricsSink {
  private readonly sinks: MetricsSink[]

  constructor(sinks: MetricsSink[]) {
    this.sinks = sinks
  }

  record(event: MetricEvent): void {
    for (const sink of this.sinks) {
      try {
        sink.record(event)
      } catch {
        // a broken sink must never break a model call
      }
    }
  }
}

/** Adapter that exposes plain callback hooks for hosts that prefer functions. */
export function metricsFromHooks(hooks: {
  onRequest?: (event: MetricEvent) => void
  onResponse?: (event: MetricEvent) => void
  onError?: (event: MetricEvent) => void
  onRetry?: (event: MetricEvent) => void
  onTokenUsage?: (event: MetricEvent) => void
}): MetricsSink {
  return {
    record(event) {
      switch (event.name) {
        case "request.start":
          hooks.onRequest?.(event)
          break
        case "request.end":
          hooks.onResponse?.(event)
          break
        case "request.error":
          hooks.onError?.(event)
          break
        case "request.retry":
          hooks.onRetry?.(event)
          break
        case "token.usage":
          hooks.onTokenUsage?.(event)
          break
      }
    },
  }
}
