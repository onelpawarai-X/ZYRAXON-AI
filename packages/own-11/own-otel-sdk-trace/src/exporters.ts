// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { Attributes } from '@zyraxon-ai/own-otel-api'
import { ExportResultCode, type ExportResult, type ReadableSpan, type SpanExporter } from './types.ts'

export interface SpanSummary {
  name: string
  traceId: string
  spanId: string
  parentSpanId?: string
  kind: number
  startTime: string
  durationMs: number
  status: { code: number; message?: string }
  attributes: Attributes
  events: Array<{ name: string; time: string; attributes: Attributes }>
  resource: Attributes
  scope: string
}

export function summarizeSpan(span: ReadableSpan): SpanSummary {
  return {
    name: span.name,
    traceId: span.spanContext.traceId,
    spanId: span.spanContext.spanId,
    ...(span.parentSpanContext ? { parentSpanId: span.parentSpanContext.spanId } : {}),
    kind: span.kind,
    startTime: new Date(span.startTime).toISOString(),
    durationMs: Math.round(span.duration * 1000) / 1000,
    status: span.status,
    attributes: span.attributes,
    events: span.events.map((event) => ({
      name: event.name,
      time: new Date(event.time).toISOString(),
      attributes: event.attributes,
    })),
    resource: span.resource.getAttributes(),
    scope: span.instrumentationScope.version
      ? `${span.instrumentationScope.name}@${span.instrumentationScope.version}`
      : span.instrumentationScope.name,
  }
}

/** Keeps finished spans in memory (tests, assertions, dev tooling). */
export class InMemorySpanExporter implements SpanExporter {
  private spans: ReadableSpan[] = []
  private stopped = false

  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    if (this.stopped) {
      resultCallback({ code: ExportResultCode.FAILED, error: new Error('exporter is shut down') })
      return
    }
    this.spans.push(...spans)
    resultCallback({ code: ExportResultCode.SUCCESS })
  }

  getFinishedSpans(): ReadableSpan[] {
    return [...this.spans]
  }

  reset(): void {
    this.spans = []
  }

  async shutdown(): Promise<void> {
    this.stopped = true
  }

  async forceFlush(): Promise<void> {}
}

/** Writes one JSON line per span. */
export class ConsoleSpanExporter implements SpanExporter {
  constructor(
    private readonly stream: { write(chunk: string): unknown } = { write: (chunk) => process.stdout.write(chunk) },
    private readonly format: (span: ReadableSpan) => unknown = summarizeSpan,
  ) {}

  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void {
    try {
      for (const span of spans) this.stream.write(`${JSON.stringify(this.format(span))}\n`)
      resultCallback({ code: ExportResultCode.SUCCESS })
    } catch (error) {
      resultCallback({ code: ExportResultCode.FAILED, error: error as Error })
    }
  }

  async shutdown(): Promise<void> {}

  async forceFlush(): Promise<void> {}
}

/** Wrap a plain function as an exporter (handy for adapters). */
export function exporterFrom(
  handler: (spans: ReadableSpan[]) => void | Promise<void>,
  options: { onShutdown?: () => void | Promise<void> } = {},
): SpanExporter {
  return {
    export: (spans, resultCallback) => {
      Promise.resolve()
        .then(() => handler(spans))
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
