// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * OTLP/HTTP JSON exporter.
 *
 * Encodes spans, log records and metrics into the OTLP JSON wire format and
 * POSTs them to `/v1/traces`, `/v1/logs` or `/v1/metrics`. Retries use
 * exponential backoff with jitter, honour `Retry-After`, support gzip request
 * compression and treat OTLP `partialSuccess` responses as failures that must
 * not be retried.
 */
import { hexToBase64, type Attributes, type AttributeValue } from '@zyraxon-ai/own-otel-api'
import type { Resource } from '@zyraxon-ai/own-otel-resources'

export type SignalKind = 'traces' | 'logs' | 'metrics'

export interface OTLPAttribute {
  key: string
  value: Record<string, unknown>
}

export interface OTLPResource {
  attributes: OTLPAttribute[]
}

export interface OTLPScope {
  name: string
  version?: string
  attributes?: OTLPAttribute[]
}

export const OTLP_HTTP_JSON = 'application/json'
export const DEFAULT_ENDPOINTS: Record<SignalKind, string> = {
  traces: 'http://localhost:4318/v1/traces',
  logs: 'http://localhost:4318/v1/logs',
  metrics: 'http://localhost:4318/v1/metrics',
}

/* ----------------------------------------------------------------- encoding */

function encodeValue(value: AttributeValue): Record<string, unknown> | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'boolean') return { boolValue: value }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value }
  }
  if (Array.isArray(value)) {
    const values = value
      .map((entry) => encodeValue(entry))
      .filter((entry): entry is Record<string, unknown> => entry !== null)
    return { arrayValue: { values } }
  }
  const nested: OTLPAttribute[] = []
  for (const [key, entry] of Object.entries(value as Record<string, AttributeValue>)) {
    const encoded = encodeValue(entry)
    if (encoded) nested.push({ key, value: encoded })
  }
  return { kvlistValue: { values: nested } }
}

/** Encode attributes as OTLP `KeyValue` list. */
export function encodeAttributes(attributes: Attributes | undefined): OTLPAttribute[] {
  if (!attributes) return []
  const output: OTLPAttribute[] = []
  for (const [key, value] of Object.entries(attributes)) {
    const encoded = encodeValue(value)
    if (encoded) output.push({ key, value: encoded })
  }
  return output
}

export function encodeResource(resource: Resource): OTLPResource {
  return { attributes: encodeAttributes(resource.getAttributes()) }
}

/** Nanoseconds since the epoch, as the string OTLP JSON requires. */
export function toUnixNano(millis: number): string {
  return Math.round(millis * 1e6).toString()
}

/** A span-shaped input accepted by {@link encodeTraceRequest}. */
export interface SpanLike {
  name: string
  kind: number
  spanContext: { traceId: string; spanId: string; traceFlags: number; traceState?: { serialize(): string } }
  parentSpanContext?: { spanId: string; traceId: string }
  startTime: number
  endTime: number
  attributes: Attributes
  events: Array<{ name: string; time: number; attributes: Attributes; droppedAttributesCount?: number }>
  links: Array<{ context: { traceId: string; spanId: string }; attributes: Attributes; droppedAttributesCount?: number }>
  status: { code: number; message?: string }
  droppedAttributesCount?: number
  droppedEventsCount?: number
  droppedLinksCount?: number
  instrumentationScope?: { name: string; version?: string }
}

export interface LogRecordLike {
  timestamp: number
  observedTimestamp?: number
  severityNumber: number
  severityText: string
  body?: unknown
  attributes: Attributes
  traceId?: string
  spanId?: string
  eventName?: string
  exception?: { type?: string; message?: string; stacktrace?: string; code?: string | number }
  instrumentationScope?: { name: string; version?: string }
}

export interface MetricDataLike {
  name: string
  description: string
  unit: string
  type: 'sum' | 'gauge' | 'histogram'
  isMonotonic: boolean
  aggregationTemporality: number
  dataPoints: Array<{
    attributes: Attributes
    startTime: number
    endTime: number
    value?: number
    count?: number
    sum?: number
    min?: number
    max?: number
    buckets?: { boundaries: number[]; counts: number[] }
  }>
}

export interface MetricScopeLike {
  scope: { name: string; version?: string }
  metrics: MetricDataLike[]
}

export interface TraceRequest {
  resourceSpans: Array<{
    resource: OTLPResource
    scopeSpans: Array<{ scope: OTLPScope; spans: Array<Record<string, unknown>> }>
  }>
}

export interface LogsRequest {
  resourceLogs: Array<{
    resource: OTLPResource
    scopeLogs: Array<{ scope: OTLPScope; logRecords: Array<Record<string, unknown>> }>
  }>
}

export interface MetricsRequest {
  resourceMetrics: Array<{
    resource: OTLPResource
    scopeMetrics: Array<{ scope: OTLPScope; metrics: Array<Record<string, unknown>> }>
  }>
}

function encodeSpan(span: SpanLike): Record<string, unknown> {
  return {
    traceId: hexToBase64(span.spanContext.traceId),
    spanId: hexToBase64(span.spanContext.spanId),
    ...(span.parentSpanContext ? { parentSpanId: hexToBase64(span.parentSpanContext.spanId) } : {}),
    ...(span.spanContext.traceState?.serialize() ? { traceState: span.spanContext.traceState.serialize() } : {}),
    name: span.name,
    kind: span.kind,
    startTimeUnixNano: toUnixNano(span.startTime),
    endTimeUnixNano: toUnixNano(span.endTime),
    attributes: encodeAttributes(span.attributes),
    events: span.events.map((event) => ({
      timeUnixNano: toUnixNano(event.time),
      name: event.name,
      attributes: encodeAttributes(event.attributes),
      ...(event.droppedAttributesCount ? { droppedAttributesCount: event.droppedAttributesCount } : {}),
    })),
    links: span.links.map((link) => ({
      traceId: hexToBase64(link.context.traceId),
      spanId: hexToBase64(link.context.spanId),
      attributes: encodeAttributes(link.attributes),
      ...(link.droppedAttributesCount ? { droppedAttributesCount: link.droppedAttributesCount } : {}),
    })),
    status: { code: span.status.code, ...(span.status.message ? { message: span.status.message } : {}) },
    droppedAttributesCount: span.droppedAttributesCount ?? 0,
    droppedEventsCount: span.droppedEventsCount ?? 0,
    droppedLinksCount: span.droppedLinksCount ?? 0,
  }
}

/** Encode spans (optionally grouped by resource) into an OTLP trace request. */
export function encodeTraceRequest(
  spans: SpanLike[],
  resource: Resource,
  options: { scope?: { name: string; version?: string } } = {},
): TraceRequest {
  const byScope = new Map<string, { scope: OTLPScope; spans: Array<Record<string, unknown>> }>()
  for (const span of spans) {
    const scope = span.instrumentationScope ?? options.scope ?? { name: 'unknown' }
    const key = `${scope.name}@${scope.version ?? ''}`
    let entry = byScope.get(key)
    if (!entry) {
      entry = { scope: { name: scope.name, ...(scope.version ? { version: scope.version } : {}) }, spans: [] }
      byScope.set(key, entry)
    }
    entry.spans.push(encodeSpan(span))
  }
  return {
    resourceSpans: [
      {
        resource: encodeResource(resource),
        scopeSpans: [...byScope.values()],
      },
    ],
  }
}

function encodeBody(body: unknown): Record<string, unknown> {
  if (body === undefined) return {}
  if (typeof body === 'string') return { stringValue: body }
  if (typeof body === 'boolean') return { boolValue: body }
  if (typeof body === 'number') {
    return Number.isInteger(body) ? { intValue: String(body) } : { doubleValue: body }
  }
  if (Array.isArray(body) || typeof body === 'object') {
    return { kvlistValue: { values: encodeAttributes(body as Attributes) } }
  }
  return { stringValue: String(body) }
}

function encodeLogRecord(record: LogRecordLike): Record<string, unknown> {
  const exceptionAttributes: Attributes = {}
  if (record.exception) {
    if (record.exception.type) exceptionAttributes['exception.type'] = record.exception.type
    if (record.exception.message) exceptionAttributes['exception.message'] = record.exception.message
    if (record.exception.stacktrace) exceptionAttributes['exception.stacktrace'] = record.exception.stacktrace
    if (record.exception.code !== undefined) exceptionAttributes['exception.code'] = record.exception.code
  }
  return {
    timeUnixNano: toUnixNano(record.timestamp),
    observedTimeUnixNano: toUnixNano(record.observedTimestamp ?? record.timestamp),
    severityNumber: record.severityNumber,
    severityText: record.severityText,
    ...(record.body !== undefined ? { body: encodeBody(record.body) } : {}),
    attributes: encodeAttributes({ ...exceptionAttributes, ...record.attributes }),
    ...(record.traceId ? { traceId: hexToBase64(record.traceId) } : {}),
    ...(record.spanId ? { spanId: hexToBase64(record.spanId) } : {}),
    ...(record.eventName ? { eventName: record.eventName } : {}),
  }
}

export function encodeLogsRequest(
  records: LogRecordLike[],
  resource: Resource,
  options: { scope?: { name: string; version?: string } } = {},
): LogsRequest {
  const byScope = new Map<string, { scope: OTLPScope; logRecords: Array<Record<string, unknown>> }>()
  for (const record of records) {
    const scope = record.instrumentationScope ?? options.scope ?? { name: 'unknown' }
    const key = `${scope.name}@${scope.version ?? ''}`
    let entry = byScope.get(key)
    if (!entry) {
      entry = { scope: { name: scope.name, ...(scope.version ? { version: scope.version } : {}) }, logRecords: [] }
      byScope.set(key, entry)
    }
    entry.logRecords.push(encodeLogRecord(record))
  }
  return {
    resourceLogs: [{ resource: encodeResource(resource), scopeLogs: [...byScope.values()] }],
  }
}

function encodeMetric(metric: MetricDataLike): Record<string, unknown> {
  const base = {
    name: metric.name,
    ...(metric.description ? { description: metric.description } : {}),
    ...(metric.unit ? { unit: metric.unit } : {}),
  }
  if (metric.type === 'histogram') {
    return {
      ...base,
      histogram: {
        aggregationTemporality: metric.aggregationTemporality,
        dataPoints: metric.dataPoints.map((point) => ({
          attributes: encodeAttributes(point.attributes),
          startTimeUnixNano: toUnixNano(point.startTime),
          timeUnixNano: toUnixNano(point.endTime),
          count: String(point.count ?? 0),
          ...(point.sum !== undefined ? { sum: point.sum } : {}),
          ...(point.min !== undefined && Number.isFinite(point.min) ? { min: point.min } : {}),
          ...(point.max !== undefined && Number.isFinite(point.max) ? { max: point.max } : {}),
          bucketCounts: (point.buckets?.counts ?? []).map((count) => String(count)),
          explicitBounds: point.buckets?.boundaries ?? [],
        })),
      },
    }
  }
  const points = metric.dataPoints.map((point) => ({
    attributes: encodeAttributes(point.attributes),
    startTimeUnixNano: toUnixNano(point.startTime),
    timeUnixNano: toUnixNano(point.endTime),
    asDouble: point.value ?? 0,
  }))
  if (metric.type === 'gauge') return { ...base, gauge: { dataPoints: points } }
  return {
    ...base,
    sum: {
      aggregationTemporality: metric.aggregationTemporality,
      isMonotonic: metric.isMonotonic,
      dataPoints: points,
    },
  }
}

export function encodeMetricsRequest(scopes: MetricScopeLike[], resource: Resource): MetricsRequest {
  return {
    resourceMetrics: [
      {
        resource: encodeResource(resource),
        scopeMetrics: scopes.map((scope) => ({
          scope: { name: scope.scope.name, ...(scope.scope.version ? { version: scope.scope.version } : {}) },
          metrics: scope.metrics.map(encodeMetric),
        })),
      },
    ],
  }
}

/* ---------------------------------------------------------------- transport */

export const ExportResultCode = { SUCCESS: 0, FAILED: 1 } as const
export type ExportResultCode = (typeof ExportResultCode)[keyof typeof ExportResultCode]

export interface ExportResult {
  code: ExportResultCode
  error?: Error
}

export interface RetryConfig {
  maxAttempts?: number
  initialDelayMillis?: number
  maxDelayMillis?: number
  /** Random jitter fraction applied to each delay (default `0.2`). */
  jitter?: number
}

export interface OTLPExporterConfig {
  url?: string
  headers?: Record<string, string>
  timeoutMillis?: number
  compression?: 'none' | 'gzip'
  retry?: RetryConfig
  fetch?: typeof fetch
  env?: Record<string, string | undefined>
  signal?: SignalKind
  /** Delay implementation (tests can make retries instant). */
  sleep?: (millis: number) => Promise<void>
}

export interface OTLPExporterMetrics {
  requests: number
  successes: number
  failures: number
  retries: number
  dropped: number
  bytes: number
  lastError?: string
  lastStatus?: number
}

const SIGNAL_ENV: Record<SignalKind, string> = {
  traces: 'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT',
  logs: 'OTEL_EXPORTER_OTLP_LOGS_ENDPOINT',
  metrics: 'OTEL_EXPORTER_OTLP_METRICS_ENDPOINT',
}

/** Resolve the endpoint from signal-specific env, generic env or defaults. */
export function resolveEndpoint(signal: SignalKind, env: Record<string, string | undefined> = process.env): string {
  const specific = env[SIGNAL_ENV[signal]]
  if (specific) return specific
  const generic = env.OTEL_EXPORTER_OTLP_ENDPOINT
  if (generic) return `${generic.replace(/\/+$/, '')}/v1/${signal}`
  return DEFAULT_ENDPOINTS[signal]
}

/** Parse `k=v,k2=v2` header lists (percent-decoded, first `=` wins). */
export function parseHeaders(value: string | undefined): Record<string, string> {
  if (!value) return {}
  const headers: Record<string, string> = {}
  for (const part of value.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const separator = trimmed.indexOf('=')
    if (separator <= 0) continue
    const key = decodeURIComponent(trimmed.slice(0, separator).trim())
    const raw = trimmed.slice(separator + 1).trim()
    try {
      headers[key] = decodeURIComponent(raw)
    } catch {
      headers[key] = raw
    }
  }
  return headers
}

/** Parse a `Retry-After` header (seconds or HTTP date) into milliseconds. */
export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | null {
  if (!value) return null
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000
  const date = Date.parse(trimmed)
  if (Number.isNaN(date)) return null
  return Math.max(0, date - now)
}

async function gzip(body: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

interface PartialSuccess {
  rejected: number
  message?: string
}

function readPartialSuccess(payload: unknown): PartialSuccess | null {
  if (!payload || typeof payload !== 'object') return null
  const record = payload as Record<string, unknown>
  for (const key of ['partialSuccess', 'partial_success']) {
    const value = record[key]
    if (!value || typeof value !== 'object') continue
    const partial = value as Record<string, unknown>
    const rejected =
      Number(partial.rejectedSpans ?? partial.rejected_spans ?? partial.rejectedLogRecords ?? partial.rejected_log_records ?? partial.rejectedDataPoints ?? partial.rejected_data_points ?? 0) || 0
    const message = (partial.errorMessage ?? partial.error_message) as string | undefined
    return { rejected, ...(message ? { message } : {}) }
  }
  return null
}

/** Shared HTTP transport: retries, compression, timeouts and metrics. */
export class OTLPExporter {
  readonly metrics: OTLPExporterMetrics = {
    requests: 0,
    successes: 0,
    failures: 0,
    retries: 0,
    dropped: 0,
    bytes: 0,
  }
  readonly url: string
  readonly headers: Record<string, string>
  readonly compression: 'none' | 'gzip'
  private readonly config: OTLPExporterConfig
  private readonly retry: Required<RetryConfig>
  private stopped = false

  constructor(config: OTLPExporterConfig = {}) {
    const env = config.env ?? process.env
    this.config = config
    this.url = config.url ?? resolveEndpoint(config.signal ?? 'traces', env)
    this.headers = { ...parseHeaders(env.OTEL_EXPORTER_OTLP_HEADERS), ...(config.headers ?? {}) }
    this.compression = config.compression ?? ((env.OTEL_EXPORTER_OTLP_COMPRESSION === 'gzip' ? 'gzip' : 'none') as 'none' | 'gzip')
    this.retry = {
      maxAttempts: config.retry?.maxAttempts ?? 3,
      initialDelayMillis: config.retry?.initialDelayMillis ?? 50,
      maxDelayMillis: config.retry?.maxDelayMillis ?? 5000,
      jitter: config.retry?.jitter ?? 0.2,
    }
  }

  private sleep(millis: number): Promise<void> {
    if (this.config.sleep) return this.config.sleep(millis)
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, millis)
      timer.unref?.()
    })
  }

  private backoff(attempt: number, retryAfter: number | null): number {
    if (retryAfter !== null) return Math.min(retryAfter, this.retry.maxDelayMillis)
    const base = Math.min(this.retry.initialDelayMillis * 2 ** (attempt - 1), this.retry.maxDelayMillis)
    const jitter = base * this.retry.jitter * (Math.random() * 2 - 1)
    return Math.max(0, Math.round(base + jitter))
  }

  /** POST an encoded OTLP payload. */
  async send(payload: unknown): Promise<ExportResult> {
    if (this.stopped) return { code: ExportResultCode.FAILED, error: new Error('exporter is shut down') }
    let body: Uint8Array<ArrayBuffer> = new TextEncoder().encode(JSON.stringify(payload))
    const headers: Record<string, string> = {
      'content-type': OTLP_HTTP_JSON,
      ...this.headers,
    }
    if (this.compression === 'gzip') {
      body = await gzip(body)
      headers['content-encoding'] = 'gzip'
    }
    const fetchImpl = this.config.fetch ?? fetch
    let attempt = 0
    let lastError: Error = new Error('export failed')

    while (attempt < this.retry.maxAttempts) {
      attempt++
      this.metrics.requests++
      this.metrics.bytes += body.byteLength
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), this.config.timeoutMillis ?? 10_000)
      timeout.unref?.()
      try {
        const response = await fetchImpl(this.url, {
          method: 'POST',
          headers,
          body,
          signal: controller.signal,
        })
        clearTimeout(timeout)
        this.metrics.lastStatus = response.status
        const text = await response.text()
        if (response.ok) {
          let parsed: unknown = null
          try {
            parsed = text ? JSON.parse(text) : null
          } catch {
            parsed = null
          }
          const partial = readPartialSuccess(parsed)
          if (partial && partial.rejected > 0) {
            this.metrics.failures++
            this.metrics.dropped += partial.rejected
            this.metrics.lastError = partial.message ?? `${partial.rejected} items rejected`
            return { code: ExportResultCode.FAILED, error: new Error(this.metrics.lastError) }
          }
          this.metrics.successes++
          return { code: ExportResultCode.SUCCESS }
        }

        lastError = new Error(`OTLP export failed with status ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`)
        const retryable = response.status === 429 || response.status >= 500
        if (!retryable) {
          this.metrics.failures++
          this.metrics.lastError = lastError.message
          return { code: ExportResultCode.FAILED, error: lastError }
        }
        const retryAfter = parseRetryAfter(response.headers.get('retry-after'))
        if (attempt < this.retry.maxAttempts) {
          this.metrics.retries++
          await this.sleep(this.backoff(attempt, retryAfter))
          continue
        }
      } catch (error) {
        clearTimeout(timeout)
        lastError = error as Error
        if (attempt < this.retry.maxAttempts) {
          this.metrics.retries++
          await this.sleep(this.backoff(attempt, null))
          continue
        }
      }
    }

    this.metrics.failures++
    this.metrics.lastError = lastError.message
    return { code: ExportResultCode.FAILED, error: lastError }
  }

  async shutdown(): Promise<void> {
    this.stopped = true
  }

  get isShutdown(): boolean {
    return this.stopped
  }
}

/** Trace exporter compatible with `own-otel-sdk-trace`. */
export function createOTLPTraceExporter(config: OTLPExporterConfig = {}) {
  const exporter = new OTLPExporter({ ...config, signal: 'traces' })
  return {
    exporter,
    metrics: exporter.metrics,
    export(spans: SpanLike[], resultCallback: (result: ExportResult) => void): void {
      const resource = (spans[0] as unknown as { resource?: Resource })?.resource ?? (config as { resource?: Resource }).resource
      if (!resource) {
        resultCallback({ code: ExportResultCode.FAILED, error: new Error('spans must carry a resource') })
        return
      }
      void exporter.send(encodeTraceRequest(spans, resource)).then(resultCallback)
    },
    shutdown: () => exporter.shutdown(),
  }
}

/** Log exporter compatible with `own-otel-sdk-logs`. */
export function createOTLPLogExporter(config: OTLPExporterConfig & { resource?: Resource } = {}) {
  const exporter = new OTLPExporter({ ...config, signal: 'logs' })
  return {
    exporter,
    metrics: exporter.metrics,
    export(records: LogRecordLike[], resultCallback: (result: ExportResult) => void): void {
      const resource =
        (records[0] as unknown as { resource?: Resource })?.resource ?? config.resource
      if (!resource) {
        resultCallback({ code: ExportResultCode.FAILED, error: new Error('records must carry a resource') })
        return
      }
      void exporter.send(encodeLogsRequest(records, resource)).then(resultCallback)
    },
    shutdown: () => exporter.shutdown(),
  }
}

/** Metric exporter compatible with `own-otel-sdk-metrics`. */
export function createOTLPMetricExporter(config: OTLPExporterConfig & { resource?: Resource } = {}) {
  const exporter = new OTLPExporter({ ...config, signal: 'metrics' })
  return {
    exporter,
    metrics: exporter.metrics,
    export(
      resourceMetrics: { resource: Resource; scopeMetrics: MetricScopeLike[] },
      resultCallback: (result: ExportResult) => void,
    ): void {
      void exporter
        .send(encodeMetricsRequest(resourceMetrics.scopeMetrics, resourceMetrics.resource ?? config.resource!))
        .then(resultCallback)
    },
    shutdown: () => exporter.shutdown(),
  }
}
