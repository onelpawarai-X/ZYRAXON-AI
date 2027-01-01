// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Logs SDK.
 *
 * `LoggerProvider` turns log records into `ReadableLogRecord`s (adding resource
 * and scope) and hands them to processors. Included processors cover batching,
 * severity filtering, deterministic sampling and recursive redaction.
 */
import type { Attributes, InstrumentationScope } from '@zyraxon-ai/own-otel-api'
import {
  createLogRecord,
  logRecordFromError,
  severityFromLevel,
  SeverityNumber,
  type AnyValue,
  type Logger as ApiLogger,
  type LoggerProvider as ApiLoggerProvider,
  type LogRecord,
  type LogRecordInput,
  type SeverityText,
} from '@zyraxon-ai/own-otel-api-logs'
import { Resource } from '@zyraxon-ai/own-otel-resources'

export const ExportResultCode = { SUCCESS: 0, FAILED: 1 } as const
export type ExportResultCode = (typeof ExportResultCode)[keyof typeof ExportResultCode]

export interface ExportResult {
  code: ExportResultCode
  error?: Error
}

export interface ReadableLogRecord extends LogRecord {
  resource: Resource
  instrumentationScope: InstrumentationScope
}

export interface LogRecordExporter {
  export(records: ReadableLogRecord[], resultCallback: (result: ExportResult) => void): void
  shutdown(): Promise<void>
  forceFlush?(): Promise<void>
}

export interface LogRecordProcessor {
  onEmit(record: ReadableLogRecord): void
  forceFlush(): Promise<void>
  shutdown(): Promise<void>
}

/* ----------------------------------------------------------------- exporters */

export class InMemoryLogRecordExporter implements LogRecordExporter {
  private records: ReadableLogRecord[] = []
  private stopped = false

  export(records: ReadableLogRecord[], resultCallback: (result: ExportResult) => void): void {
    if (this.stopped) {
      resultCallback({ code: ExportResultCode.FAILED, error: new Error('exporter is shut down') })
      return
    }
    this.records.push(...records)
    resultCallback({ code: ExportResultCode.SUCCESS })
  }

  getFinishedLogRecords(): ReadableLogRecord[] {
    return [...this.records]
  }

  reset(): void {
    this.records = []
  }

  async shutdown(): Promise<void> {
    this.stopped = true
  }

  async forceFlush(): Promise<void> {}
}

export function summarizeLogRecord(record: ReadableLogRecord): Record<string, unknown> {
  return {
    time: new Date(record.timestamp).toISOString(),
    severityNumber: record.severityNumber,
    severityText: record.severityText,
    body: record.body,
    attributes: record.attributes,
    ...(record.traceId ? { traceId: record.traceId } : {}),
    ...(record.spanId ? { spanId: record.spanId } : {}),
    ...(record.eventName ? { eventName: record.eventName } : {}),
    ...(record.exception ? { exception: record.exception } : {}),
    scope: record.instrumentationScope.version
      ? `${record.instrumentationScope.name}@${record.instrumentationScope.version}`
      : record.instrumentationScope.name,
    resource: record.resource.getAttributes(),
  }
}

export class ConsoleLogRecordExporter implements LogRecordExporter {
  constructor(
    private readonly stream: { write(chunk: string): unknown } = { write: (chunk) => process.stdout.write(chunk) },
    private readonly format: (record: ReadableLogRecord) => unknown = summarizeLogRecord,
  ) {}

  export(records: ReadableLogRecord[], resultCallback: (result: ExportResult) => void): void {
    try {
      for (const record of records) this.stream.write(`${JSON.stringify(this.format(record))}\n`)
      resultCallback({ code: ExportResultCode.SUCCESS })
    } catch (error) {
      resultCallback({ code: ExportResultCode.FAILED, error: error as Error })
    }
  }

  async shutdown(): Promise<void> {}
  async forceFlush(): Promise<void> {}
}

export function logExporterFrom(
  handler: (records: ReadableLogRecord[]) => void | Promise<void>,
  options: { onShutdown?: () => void | Promise<void> } = {},
): LogRecordExporter {
  return {
    export: (records, resultCallback) => {
      Promise.resolve()
        .then(() => handler(records))
        .then(
          () => resultCallback({ code: ExportResultCode.SUCCESS }),
          (error: Error) => resultCallback({ code: ExportResultCode.FAILED, error }),
        )
    },
    shutdown: async () => {
      await options.onShutdown?.()
    },
  }
}

/* ---------------------------------------------------------------- processors */

export interface LogProcessorMetrics {
  emitted: number
  exportSuccesses: number
  exportFailures: number
  dropped: number
  batches: number
  lastError?: string
}

export class SimpleLogRecordProcessor implements LogRecordProcessor {
  readonly metrics: LogProcessorMetrics = {
    emitted: 0,
    exportSuccesses: 0,
    exportFailures: 0,
    dropped: 0,
    batches: 0,
  }
  private stopped = false

  constructor(readonly exporter: LogRecordExporter) {}

  onEmit(record: ReadableLogRecord): void {
    if (this.stopped) {
      this.metrics.dropped++
      return
    }
    this.metrics.emitted++
    this.exporter.export([record], (result) => {
      if (result.code === ExportResultCode.SUCCESS) this.metrics.exportSuccesses++
      else {
        this.metrics.exportFailures++
        this.metrics.lastError = result.error?.message
      }
    })
  }

  async forceFlush(): Promise<void> {
    await this.exporter.forceFlush?.()
  }

  async shutdown(): Promise<void> {
    this.stopped = true
    await this.exporter.shutdown()
  }
}

export interface BatchLogConfig {
  scheduledDelayMillis?: number
  maxQueueSize?: number
  maxExportBatchSize?: number
  exportTimeoutMillis?: number
}

export class BatchLogRecordProcessor implements LogRecordProcessor {
  readonly metrics: LogProcessorMetrics = {
    emitted: 0,
    exportSuccesses: 0,
    exportFailures: 0,
    dropped: 0,
    batches: 0,
  }
  private readonly queue: ReadableLogRecord[] = []
  private readonly config: Required<BatchLogConfig>
  private timer: ReturnType<typeof setTimeout> | null = null
  private flushing: Promise<void> | null = null
  private stopped = false

  constructor(
    readonly exporter: LogRecordExporter,
    config: BatchLogConfig = {},
  ) {
    this.config = {
      scheduledDelayMillis: config.scheduledDelayMillis ?? 5000,
      maxQueueSize: config.maxQueueSize ?? 2048,
      maxExportBatchSize: config.maxExportBatchSize ?? 512,
      exportTimeoutMillis: config.exportTimeoutMillis ?? 30_000,
    }
    this.schedule()
  }

  private schedule(): void {
    if (this.timer !== null || this.stopped) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.flush()
    }, this.config.scheduledDelayMillis)
    this.timer.unref?.()
  }

  private clearTimer(): void {
    if (this.timer === null) return
    clearTimeout(this.timer)
    this.timer = null
  }

  onEmit(record: ReadableLogRecord): void {
    if (this.stopped || this.queue.length >= this.config.maxQueueSize) {
      this.metrics.dropped++
      return
    }
    this.metrics.emitted++
    this.queue.push(record)
    if (this.queue.length >= this.config.maxExportBatchSize) void this.flush()
    else this.schedule()
  }

  async flush(): Promise<void> {
    if (this.flushing) return this.flushing
    this.flushing = (async () => {
      this.clearTimer()
      while (this.queue.length > 0) {
        const batch = this.queue.splice(0, this.config.maxExportBatchSize)
        this.metrics.batches++
        await this.exportBatch(batch)
      }
    })()
    try {
      await this.flushing
    } finally {
      this.flushing = null
      this.schedule()
    }
  }

  private exportBatch(batch: ReadableLogRecord[]): Promise<void> {
    return new Promise<void>((resolve) => {
      let settled = false
      const finish = (result: ExportResult) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (result.code === ExportResultCode.SUCCESS) this.metrics.exportSuccesses++
        else {
          this.metrics.exportFailures++
          this.metrics.lastError = result.error?.message ?? 'export failed'
        }
        resolve()
      }
      const timer = setTimeout(
        () => finish({ code: ExportResultCode.FAILED, error: new Error('export timeout') }),
        this.config.exportTimeoutMillis,
      )
      timer.unref?.()
      try {
        this.exporter.export(batch, finish)
      } catch (error) {
        finish({ code: ExportResultCode.FAILED, error: error as Error })
      }
    })
  }

  async forceFlush(): Promise<void> {
    await this.flush()
    await this.exporter.forceFlush?.()
  }

  async shutdown(): Promise<void> {
    this.stopped = true
    this.clearTimer()
    await this.flush()
    await this.exporter.shutdown()
  }

  get queueLength(): number {
    return this.queue.length
  }
}

export class MultiLogRecordProcessor implements LogRecordProcessor {
  constructor(readonly processors: LogRecordProcessor[]) {}

  onEmit(record: ReadableLogRecord): void {
    for (const processor of this.processors) {
      try {
        processor.onEmit(record)
      } catch {
        // isolate processors
      }
    }
  }

  async forceFlush(): Promise<void> {
    await Promise.allSettled(this.processors.map((processor) => processor.forceFlush()))
  }

  async shutdown(): Promise<void> {
    await Promise.allSettled(this.processors.map((processor) => processor.shutdown()))
  }
}

/** Drop records that do not match `predicate` before they reach `downstream`. */
export interface FilteringProcessor extends LogRecordProcessor {
  readonly dropped: number
  readonly kept: number
}

export function filteringProcessor(
  downstream: LogRecordProcessor,
  predicate: (record: ReadableLogRecord) => boolean,
): FilteringProcessor {
  let dropped = 0
  let kept = 0
  return {
    onEmit: (record) => {
      if (predicate(record)) {
        kept++
        downstream.onEmit(record)
      } else {
        dropped++
      }
    },
    forceFlush: () => downstream.forceFlush(),
    shutdown: () => downstream.shutdown(),
    get dropped() {
      return dropped
    },
    get kept() {
      return kept
    },
  }
}

/** Drop records below `minimumSeverity`. */
export function severityFilterProcessor(minimumSeverity: number, downstream: LogRecordProcessor): FilteringProcessor {
  return filteringProcessor(downstream, (record) => record.severityNumber >= minimumSeverity)
}

/** Keep one in `1/rate` records (deterministic counter sampling). */
export function samplingLogProcessor(rate: number, downstream: LogRecordProcessor): FilteringProcessor {
  const keepEvery = Math.max(1, Math.round(1 / Math.min(1, Math.max(0, rate))))
  let seen = 0
  return filteringProcessor(downstream, () => {
    seen++
    return seen % keepEvery === 0 || keepEvery === 1
  })
}

export interface RedactionOptions {
  /** Attribute/body keys (case-insensitive substring) to mask. */
  keys?: string[]
  /** Patterns replaced inside strings. */
  patterns?: Array<string | RegExp>
  /** Replacement text (default `[redacted]`). */
  replacement?: string
  /** Maximum traversal depth (default `6`). */
  maxDepth?: number
}

const DEFAULT_REDACT_PATTERNS = [
  /(bearer\s+)[A-Za-z0-9._~+/=-]+/gi,
  /\b(?:sk|pk|ghp|gho|xox[abp])[-_][A-Za-z0-9]{12,}\b/g,
]

/** Mask secrets in the body, attributes and exception fields. */
export function redactingLogProcessor(options: RedactionOptions = {}): LogRecordProcessor {
  const replacement = options.replacement ?? '[redacted]'
  const maxDepth = options.maxDepth ?? 6
  const keys = (options.keys ?? []).map((key) => key.toLowerCase())
  const patterns = [
    ...DEFAULT_REDACT_PATTERNS,
    ...(options.patterns ?? []).map((pattern) =>
      typeof pattern === 'string' ? new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : pattern,
    ),
  ]

  const redactString = (value: string): string => {
    let output = value
    for (const pattern of patterns) {
      output = output.replace(pattern, (match: string, prefix?: string) =>
        typeof prefix === 'string' ? `${prefix}${replacement}` : replacement,
      )
    }
    return output
  }

  const walk = (value: unknown, depth: number, key?: string): unknown => {
    if (key !== undefined && keys.some((candidate) => key.toLowerCase().includes(candidate))) return replacement
    if (depth > maxDepth) return '[depth-limit]'
    if (typeof value === 'string') return redactString(value)
    if (Array.isArray(value)) return value.map((entry) => walk(entry, depth + 1))
    if (value && typeof value === 'object') {
      const output: Record<string, unknown> = {}
      for (const [entryKey, entryValue] of Object.entries(value)) {
        output[entryKey] = walk(entryValue, depth + 1, entryKey)
      }
      return output
    }
    return value
  }

  return {
    onEmit: (record) => {
      if (record.body !== undefined) record.body = walk(record.body, 0) as AnyValue
      record.attributes = walk(record.attributes, 0) as Attributes
      if (record.exception) record.exception = walk(record.exception, 0) as typeof record.exception
    },
    forceFlush: async () => {},
    shutdown: async () => {},
  }
}

/* ------------------------------------------------------------------ provider */

export interface LoggerProviderConfig {
  resource?: Resource
  processors?: LogRecordProcessor[]
  now?: () => number
}

export interface LoggerProviderMetrics {
  emitted: number
  dropped: number
  loggers: number
  forceFlushes: number
  shutdowns: number
}

export class Logger implements ApiLogger {
  constructor(
    private readonly provider: LoggerProvider,
    readonly instrumentationScope: InstrumentationScope,
  ) {}

  emit(record: LogRecord | LogRecordInput): void {
    if (this.provider.isShutdown) {
      this.provider.metrics.dropped++
      return
    }
    const normalized = isLogRecord(record) ? record : createLogRecord(record, this.provider.now)
    this.provider.emit({ ...normalized, resource: this.provider.resource, instrumentationScope: this.instrumentationScope })
  }

  /** Emit at a severity inferred from a level name (`info`, `warn`, ...). */
  log(level: string, body: AnyValue, attributes: Attributes = {}): void {
    this.emit(createLogRecord({ severityNumber: severityFromLevel(level), body, attributes }, this.provider.now))
  }

  error(error: unknown, attributes: Attributes = {}): void {
    this.emit(logRecordFromError(error, { attributes }))
  }

  enabled(options: { severityNumber?: number } = {}): boolean {
    return !this.provider.isShutdown && (options.severityNumber === undefined || options.severityNumber > SeverityNumber.UNSPECIFIED)
  }
}

function isLogRecord(value: LogRecord | LogRecordInput): value is LogRecord {
  return 'observedTimestamp' in value && 'severityText' in value
}

export class LoggerProvider implements ApiLoggerProvider {
  readonly resource: Resource
  readonly metrics: LoggerProviderMetrics = {
    emitted: 0,
    dropped: 0,
    loggers: 0,
    forceFlushes: 0,
    shutdowns: 0,
  }
  readonly now: () => number
  private readonly processors: LogRecordProcessor[]
  private readonly loggers = new Map<string, Logger>()
  private shutdownState = false

  constructor(config: LoggerProviderConfig = {}) {
    this.resource = config.resource ?? Resource.empty()
    this.processors = [...(config.processors ?? [])]
    this.now = config.now ?? Date.now
  }

  getLogger(
    name: string,
    version?: string,
    options?: { schemaUrl?: string; attributes?: Attributes },
  ): Logger {
    const key = `${name}@${version ?? ''}#${options?.schemaUrl ?? ''}`
    const cached = this.loggers.get(key)
    if (cached) return cached
    const logger = new Logger(this, {
      name,
      ...(version ? { version } : {}),
      ...(options?.schemaUrl ? { schemaUrl: options.schemaUrl } : {}),
      ...(options?.attributes ? { attributes: options.attributes } : {}),
    })
    this.loggers.set(key, logger)
    this.metrics.loggers = this.loggers.size
    return logger
  }

  addLogRecordProcessor(processor: LogRecordProcessor): void {
    this.processors.push(processor)
  }

  getLogRecordProcessors(): LogRecordProcessor[] {
    return [...this.processors]
  }

  emit(record: ReadableLogRecord): void {
    this.metrics.emitted++
    for (const processor of this.processors) {
      try {
        processor.onEmit(record)
      } catch {
        this.metrics.dropped++
      }
    }
  }

  async forceFlush(): Promise<void> {
    this.metrics.forceFlushes++
    await Promise.allSettled(this.processors.map((processor) => processor.forceFlush()))
  }

  async shutdown(): Promise<void> {
    this.shutdownState = true
    this.metrics.shutdowns++
    await Promise.allSettled(this.processors.map((processor) => processor.shutdown()))
  }

  get isShutdown(): boolean {
    return this.shutdownState
  }
}

export function createLoggerProvider(config: LoggerProviderConfig = {}): LoggerProvider {
  return new LoggerProvider(config)
}

export type { LogRecord, LogRecordInput, SeverityText, AnyValue }
