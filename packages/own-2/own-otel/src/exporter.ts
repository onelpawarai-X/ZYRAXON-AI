// Copyright (c) 2026 onelpawarai. All rights reserved.

/** Span processors and OTLP/HTTP JSON exporters (traces + metrics). */

import type { AttributeValue, SpanData, SpanProcessor } from "./tracer.ts"

export interface TraceExporter {
  export(spans: SpanData[]): Promise<void>
  shutdown?(): Promise<void>
}

export class InMemoryExporter implements TraceExporter {
  readonly spans: SpanData[] = []
  async export(spans: SpanData[]): Promise<void> {
    this.spans.push(...spans)
  }
  clear(): void {
    this.spans.length = 0
  }
}

export class SimpleSpanProcessor implements SpanProcessor {
  constructor(private readonly exporter: TraceExporter) {}
  onStart(): void {}
  onEnd(span: SpanData): void {
    void this.exporter.export([span]).catch(() => undefined)
  }
  async forceFlush(): Promise<void> {}
  async shutdown(): Promise<void> {
    await this.exporter.shutdown?.()
  }
}

export interface BatchSpanProcessorOptions {
  maxBatchSize?: number
  scheduledDelayMs?: number
  maxQueueSize?: number
  exportTimeoutMs?: number
  onError?: (error: unknown) => void
}

export class BatchSpanProcessor implements SpanProcessor {
  private queue: SpanData[] = []
  private timer: ReturnType<typeof setTimeout> | undefined
  private closed = false
  private readonly maxBatchSize: number
  private readonly scheduledDelayMs: number
  private readonly maxQueueSize: number
  private readonly exportTimeoutMs: number
  private readonly onError: (error: unknown) => void
  private dropped = 0

  constructor(private readonly exporter: TraceExporter, options: BatchSpanProcessorOptions = {}) {
    this.maxBatchSize = options.maxBatchSize ?? 512
    this.scheduledDelayMs = options.scheduledDelayMs ?? 1_000
    this.maxQueueSize = options.maxQueueSize ?? 2_048
    this.exportTimeoutMs = options.exportTimeoutMs ?? 5_000
    this.onError = options.onError ?? (() => undefined)
  }

  get droppedCount(): number {
    return this.dropped
  }

  onStart(): void {}

  onEnd(span: SpanData): void {
    if (this.closed) return
    if (this.queue.length >= this.maxQueueSize) {
      this.dropped++
      return
    }
    this.queue.push(span)
    if (this.queue.length >= this.maxBatchSize) void this.flush()
    else this.schedule()
  }

  private schedule(): void {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.flush()
    }, this.scheduledDelayMs)
    // Do not keep the event loop alive purely for telemetry.
    this.timer.unref?.()
  }

  private async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    if (this.queue.length === 0) return
    const batch = this.queue
    this.queue = []
    try {
      await Promise.race([
        this.exporter.export(batch),
        new Promise((_, reject) => setTimeout(() => reject(new Error("export timeout")), this.exportTimeoutMs)),
      ])
    } catch (error) {
      this.onError(error)
    }
  }

  async forceFlush(): Promise<void> {
    await this.flush()
  }

  async shutdown(): Promise<void> {
    this.closed = true
    await this.flush()
    await this.exporter.shutdown?.()
  }
}

function attributeValue(value: AttributeValue): { stringValue?: string; intValue?: string; doubleValue?: number; boolValue?: boolean; arrayValue?: unknown } {
  if (typeof value === "string") return { stringValue: value }
  if (typeof value === "boolean") return { boolValue: value }
  if (typeof value === "number") return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value }
  if (Array.isArray(value)) return { arrayValue: { values: value.map((item) => attributeValue(item)) } }
  return { stringValue: String(value) }
}

export function toOtlpAttributes(attributes: Record<string, AttributeValue>): Array<{ key: string; value: Record<string, unknown> }> {
  return Object.entries(attributes)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ({ key, value: attributeValue(value) }))
}

const STATUS_CODE = { unset: 0, ok: 1, error: 2 } as const

/** Builds the OTLP/HTTP JSON payload for a batch of spans. */
export function toOtlpTracePayload(spans: SpanData[]): Record<string, unknown> {
  const byResource = new Map<string, { resource: Record<string, AttributeValue>; scope: { name: string; version?: string }; spans: SpanData[] }>()
  for (const span of spans) {
    const key = JSON.stringify(span.resource)
    const entry = byResource.get(key) ?? { resource: span.resource, scope: span.instrumentationScope, spans: [] }
    entry.spans.push(span)
    byResource.set(key, entry)
  }
  return {
    resourceSpans: [...byResource.values()].map((entry) => ({
      resource: { attributes: toOtlpAttributes(entry.resource) },
      scopeSpans: [
        {
          scope: entry.scope.version ? { name: entry.scope.name, version: entry.scope.version } : { name: entry.scope.name },
          spans: entry.spans.map((span) => ({
            traceId: span.traceId,
            spanId: span.spanId,
            ...(span.parentSpanId ? { parentSpanId: span.parentSpanId } : {}),
            name: span.name,
            kind: ["internal", "server", "client", "producer", "consumer"].indexOf(span.kind) + 1,
            startTimeUnixNano: String(span.startTimeMs * 1_000_000),
            endTimeUnixNano: String((span.endTimeMs ?? span.startTimeMs) * 1_000_000),
            attributes: toOtlpAttributes(span.attributes),
            events: span.events.map((event) => ({
              name: event.name,
              timeUnixNano: String(event.timeMs * 1_000_000),
              attributes: toOtlpAttributes(event.attributes),
            })),
            status: {
              code: STATUS_CODE[span.status.code],
              ...(span.status.message ? { message: span.status.message } : {}),
            },
          })),
        },
      ],
    })),
  }
}

export interface OtlpHttpExporterOptions {
  url: string
  headers?: Record<string, string>
  fetch?: typeof fetch
  timeoutMs?: number
}

export class OtlpHttpTraceExporter implements TraceExporter {
  private readonly url: string
  private readonly headers: Record<string, string>
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number
  readonly requests: Array<{ url: string; body: unknown; headers: Record<string, string> }> = []

  constructor(options: OtlpHttpExporterOptions) {
    this.url = options.url.endsWith("/v1/traces") ? options.url : `${options.url.replace(/\/$/, "")}/v1/traces`
    this.headers = { "content-type": "application/json", ...options.headers }
    this.fetchImpl = options.fetch ?? fetch
    this.timeoutMs = options.timeoutMs ?? 5_000
  }

  async export(spans: SpanData[]): Promise<void> {
    if (spans.length === 0) return
    const body = toOtlpTracePayload(spans)
    this.requests.push({ url: this.url, body, headers: this.headers })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await this.fetchImpl(this.url, {
        method: "POST",
        headers: this.headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(`OTLP export failed with status ${response.status}`)
    } finally {
      clearTimeout(timer)
    }
  }
}

export interface MetricPoint {
  attributes: Record<string, AttributeValue>
  value: number
  timeMs: number
  count?: number
  sum?: number
  bucketCounts?: number[]
}

export interface MetricRecord {
  name: string
  description?: string
  unit?: string
  type: "counter" | "updowncounter" | "histogram" | "gauge"
  points: MetricPoint[]
  bounds?: number[]
}

export class MetricRegistry {
  private readonly records = new Map<string, MetricRecord>()

  private record(name: string, type: MetricRecord["type"], description?: string, unit?: string, bounds?: number[]): MetricRecord {
    const key = `${type}:${name}`
    const existing = this.records.get(key)
    if (existing) return existing
    const created: MetricRecord = { name, type, description, unit, points: [], bounds }
    this.records.set(key, created)
    return created
  }

  add(name: string, value: number, attributes: Record<string, AttributeValue> = {}, options: { type?: MetricRecord["type"]; description?: string; unit?: string } = {}): void {
    const record = this.record(name, options.type ?? "counter", options.description, options.unit)
    const existing = record.points.find((point) => JSON.stringify(point.attributes) === JSON.stringify(attributes))
    if (existing && record.type !== "gauge") existing.value += value
    else if (existing) existing.value = value
    else record.points.push({ attributes, value, timeMs: Date.now() })
  }

  observe(name: string, value: number, attributes: Record<string, AttributeValue> = {}, options: { description?: string; unit?: string; bounds?: number[] } = {}): void {
    const bounds = options.bounds ?? [5, 10, 25, 50, 100, 250, 500, 1000]
    const record = this.record(name, "histogram", options.description, options.unit, bounds)
    let point = record.points.find((entry) => JSON.stringify(entry.attributes) === JSON.stringify(attributes))
    if (!point) {
      point = { attributes, value: 0, timeMs: Date.now(), count: 0, sum: 0, bucketCounts: new Array(bounds.length + 1).fill(0) }
      record.points.push(point)
    }
    point.count = (point.count ?? 0) + 1
    point.sum = (point.sum ?? 0) + value
    point.value = point.sum
    const index = bounds.findIndex((bound) => value <= bound)
    point.bucketCounts![index === -1 ? bounds.length : index]! += 1
  }

  snapshot(): MetricRecord[] {
    return [...this.records.values()]
  }

  clear(): void {
    this.records.clear()
  }
}

export function toOtlpMetricPayload(records: MetricRecord[], resource: Record<string, AttributeValue>): Record<string, unknown> {
  return {
    resourceMetrics: [
      {
        resource: { attributes: toOtlpAttributes(resource) },
        scopeMetrics: [
          {
            scope: { name: "@zyraxon-ai/own-otel" },
            metrics: records.map((record) => {
              if (record.type === "histogram") {
                return {
                  name: record.name,
                  description: record.description,
                  unit: record.unit,
                  histogram: {
                    aggregationTemporality: 2,
                    dataPoints: record.points.map((point) => ({
                      attributes: toOtlpAttributes(point.attributes),
                      startTimeUnixNano: String(point.timeMs * 1_000_000),
                      timeUnixNano: String(point.timeMs * 1_000_000),
                      count: String(point.count ?? 0),
                      sum: point.sum ?? 0,
                      bucketCounts: (point.bucketCounts ?? []).map(String),
                      explicitBounds: record.bounds ?? [],
                    })),
                  },
                }
              }
              const aggregation = record.type === "gauge" ? "gauge" : "sum"
              const payload = {
                aggregationTemporality: record.type === "gauge" ? undefined : 2,
                isMonotonic: record.type === "counter" ? true : undefined,
                dataPoints: record.points.map((point) => ({
                  attributes: toOtlpAttributes(point.attributes),
                  startTimeUnixNano: String(point.timeMs * 1_000_000),
                  timeUnixNano: String(point.timeMs * 1_000_000),
                  asDouble: point.value,
                })),
              }
              return { name: record.name, description: record.description, unit: record.unit, [aggregation]: payload }
            }),
          },
        ],
      },
    ],
  }
}

export class OtlpHttpMetricExporter {
  private readonly url: string
  readonly requests: unknown[] = []

  constructor(private readonly options: OtlpHttpExporterOptions) {
    this.url = options.url.endsWith("/v1/metrics") ? options.url : `${options.url.replace(/\/$/, "")}/v1/metrics`
  }

  async export(records: MetricRecord[], resource: Record<string, AttributeValue> = {}): Promise<void> {
    const body = toOtlpMetricPayload(records, resource)
    this.requests.push(body)
    const fetchImpl = this.options.fetch ?? fetch
    const response = await fetchImpl(this.url, {
      method: "POST",
      headers: { "content-type": "application/json", ...this.options.headers },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`OTLP metric export failed with status ${response.status}`)
  }
}
