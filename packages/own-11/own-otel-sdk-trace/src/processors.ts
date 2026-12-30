// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { Context } from '@zyraxon-ai/own-otel-api'
import type { Span } from './span.ts'
import { ExportResultCode, type ExportResult, type ReadableSpan, type SpanExporter, type SpanProcessor } from './types.ts'

export interface ProcessorMetrics {
  spansProcessed: number
  exportSuccesses: number
  exportFailures: number
  dropped: number
  batches: number
  lastError?: string
}

/** Exports every span synchronously through the exporter callback. */
export class SimpleSpanProcessor implements SpanProcessor {
  readonly metrics: ProcessorMetrics = { spansProcessed: 0, exportSuccesses: 0, exportFailures: 0, dropped: 0, batches: 0 }
  private shutdownState = false

  constructor(readonly exporter: SpanExporter) {}

  onStart(): void {}

  onEnd(span: ReadableSpan): void {
    if (this.shutdownState) {
      this.metrics.dropped++
      return
    }
    this.metrics.spansProcessed++
    this.exporter.export([span], (result: ExportResult) => {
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
    this.shutdownState = true
    await this.exporter.shutdown()
  }
}

export interface BatchConfig {
  /** Delay before a partial batch is exported (default `5000`). */
  scheduledDelayMillis?: number
  /** Maximum queued spans before dropping (default `2048`). */
  maxQueueSize?: number
  /** Spans per export request (default `512`). */
  maxExportBatchSize?: number
  /** Export timeout (default `30000`). */
  exportTimeoutMillis?: number
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

/** Queues spans and exports them in batches on a timer or when full. */
export class BatchSpanProcessor implements SpanProcessor {
  readonly metrics: ProcessorMetrics = { spansProcessed: 0, exportSuccesses: 0, exportFailures: 0, dropped: 0, batches: 0 }
  private readonly queue: ReadableSpan[] = []
  private readonly config: Required<Omit<BatchConfig, 'now' | 'setTimer' | 'clearTimer'>> & BatchConfig
  private timer: unknown = null
  private flushing: Promise<void> | null = null
  private shutdownState = false

  constructor(
    readonly exporter: SpanExporter,
    config: BatchConfig = {},
  ) {
    this.config = {
      scheduledDelayMillis: config.scheduledDelayMillis ?? 5000,
      maxQueueSize: config.maxQueueSize ?? 2048,
      maxExportBatchSize: config.maxExportBatchSize ?? 512,
      exportTimeoutMillis: config.exportTimeoutMillis ?? 30_000,
      ...config,
    }
    this.schedule()
  }

  private schedule(): void {
    if (this.timer !== null || this.shutdownState) return
    const setTimer = this.config.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
    this.timer = setTimer(() => {
      this.timer = null
      void this.flush()
    }, this.config.scheduledDelayMillis)
    ;(this.timer as { unref?: () => void })?.unref?.()
  }

  private clearTimer(): void {
    if (this.timer === null) return
    const clearTimer = this.config.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
    clearTimer(this.timer)
    this.timer = null
  }

  onStart(): void {}

  onEnd(span: ReadableSpan): void {
    if (this.shutdownState) {
      this.metrics.dropped++
      return
    }
    if (this.queue.length >= this.config.maxQueueSize) {
      this.metrics.dropped++
      return
    }
    this.metrics.spansProcessed++
    this.queue.push(span)
    if (this.queue.length >= this.config.maxExportBatchSize) {
      void this.flush()
    } else {
      this.schedule()
    }
  }

  /** Export every queued span in batches, respecting the export timeout. */
  async flush(): Promise<void> {
    if (this.flushing) return this.flushing
    this.flushing = (async () => {
      this.clearTimer()
      while (this.queue.length > 0) {
        const batch = this.queue.splice(0, this.config.maxExportBatchSize)
        this.metrics.batches++
        await this.exportWithTimeout(batch)
      }
    })()
    try {
      await this.flushing
    } finally {
      this.flushing = null
      this.schedule()
    }
  }

  private exportWithTimeout(batch: ReadableSpan[]): Promise<void> {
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
      const timer = setTimeout(() => finish({ code: ExportResultCode.FAILED, error: new Error('export timeout') }), this.config.exportTimeoutMillis)
      ;(timer as { unref?: () => void }).unref?.()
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
    this.shutdownState = true
    this.clearTimer()
    await this.flush()
    await this.exporter.shutdown()
  }

  get queueLength(): number {
    return this.queue.length
  }
}

/** Fan-out to several processors, isolating failures. */
export class MultiSpanProcessor implements SpanProcessor {
  constructor(readonly processors: SpanProcessor[]) {}

  onStart(span: Span, parentContext: Context): void {
    for (const processor of this.processors) {
      try {
        processor.onStart(span, parentContext)
      } catch {
        // a broken processor must not break the pipeline
      }
    }
  }

  onEnd(span: ReadableSpan): void {
    for (const processor of this.processors) {
      try {
        processor.onEnd(span)
      } catch {
        // ignored on purpose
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
