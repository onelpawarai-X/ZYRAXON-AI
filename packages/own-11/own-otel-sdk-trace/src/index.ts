// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Trace SDK.
 *
 * `BasicTracerProvider` wires a sampler, span processors, resource and id
 * generator into a provider that produces recording spans with enforced
 * limits. `BatchSpanProcessor` and `SimpleSpanProcessor` connect spans to
 * exporters; `InMemorySpanExporter` and `ConsoleSpanExporter` are included.
 */
export {
  DEFAULT_SPAN_LIMITS,
  ExportResultCode,
  SamplingDecision,
  type Clock,
  type ExportResult,
  type IdGenerator,
  type ReadableSpan,
  type Sampler,
  type SamplingResult,
  type SpanEvent,
  type SpanExporter,
  type SpanLimits,
  type SpanLink,
  type SpanMetrics,
  type SpanProcessor,
  type TracerConfig,
} from './types.ts'
export { defaultIdGenerator, hrTimeToMillis, manualClock, millisToHrTime, sequentialIdGenerator, systemClock } from './clock.ts'
export type { ManualClock } from './clock.ts'
export {
  AlwaysOffSampler,
  AlwaysOnSampler,
  CompositeSampler,
  ParentBasedSampler,
  predicateSampler,
  RateLimitingSampler,
  TraceIdRatioBasedSampler,
  withTraceState,
} from './samplers.ts'
export type { ParentBasedOptions } from './samplers.ts'
export { Span } from './span.ts'
export type { SpanConfig } from './span.ts'
export {
  BatchSpanProcessor,
  MultiSpanProcessor,
  SimpleSpanProcessor,
  type BatchConfig,
  type ProcessorMetrics,
} from './processors.ts'
export {
  ConsoleSpanExporter,
  exporterFrom,
  InMemorySpanExporter,
  summarizeSpan,
  type SpanSummary,
} from './exporters.ts'
export { BasicTracerProvider, Tracer, type BasicTracerProviderConfig, type ProviderMetrics } from './provider.ts'
