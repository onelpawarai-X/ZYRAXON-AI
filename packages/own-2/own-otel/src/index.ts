// Copyright (c) 2027 onelpawarai. All rights reserved.

/** OpenTelemetry-compatible tracing and metrics for the own stack. */

export * from "./context.ts"
export * from "./tracer.ts"
export * from "./exporter.ts"
export * from "./effect.ts"

import { ratioSampler } from "./context.ts"
import { BatchSpanProcessor, InMemoryExporter, type TraceExporter } from "./exporter.ts"
import { Tracer } from "./tracer.ts"
import type { AttributeValue } from "./tracer.ts"

export interface TelemetryOptions {
  serviceName: string
  endpoint?: string
  exporter?: TraceExporter
  samplingRatio?: number
  batch?: boolean
  resource?: Record<string, AttributeValue>
}

/** Convenience factory wiring a tracer to an exporter with sane defaults. */
export function makeTelemetry(options: TelemetryOptions): { tracer: Tracer; exporter: TraceExporter } {
  const exporter = options.exporter ?? new InMemoryExporter()
  const processor = new BatchSpanProcessor(exporter, { maxBatchSize: 64, scheduledDelayMs: 50 })
  const tracer = new Tracer({
    serviceName: options.serviceName,
    processor: options.batch === false ? undefined : processor,
    resource: options.resource,
    sampler: options.samplingRatio === undefined ? undefined : ratioSampler(options.samplingRatio),
  })
  return { tracer, exporter }
}
