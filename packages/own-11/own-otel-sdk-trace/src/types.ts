// Copyright (c) 2026 onelpawarai. All rights reserved.

import type {
  Attributes,
  Context,
  InstrumentationScope,
  Link,
  SpanContext,
  SpanKind,
  SpanStatus,
  TraceState,
} from '@zyraxon-ai/own-otel-api'
import type { Resource } from '@zyraxon-ai/own-otel-resources'

export interface SpanEvent {
  name: string
  time: number
  attributes: Attributes
  droppedAttributesCount: number
}

export interface SpanLink {
  context: SpanContext
  attributes: Attributes
  droppedAttributesCount: number
}

/** Immutable snapshot handed to processors and exporters. */
export interface ReadableSpan {
  name: string
  kind: SpanKind
  spanContext: SpanContext
  parentSpanContext?: SpanContext
  startTime: number
  endTime: number
  duration: number
  attributes: Attributes
  events: SpanEvent[]
  links: SpanLink[]
  status: SpanStatus
  droppedAttributesCount: number
  droppedEventsCount: number
  droppedLinksCount: number
  instrumentationScope: InstrumentationScope
  resource: Resource
}

export const ExportResultCode = { SUCCESS: 0, FAILED: 1 } as const
export type ExportResultCode = (typeof ExportResultCode)[keyof typeof ExportResultCode]

export interface ExportResult {
  code: ExportResultCode
  error?: Error
}

export interface SpanExporter {
  export(spans: ReadableSpan[], resultCallback: (result: ExportResult) => void): void
  shutdown(): Promise<void>
  forceFlush?(): Promise<void>
}

export interface SpanProcessor {
  onStart(span: import('./span.ts').Span, parentContext: Context): void
  onEnd(span: ReadableSpan): void
  forceFlush(): Promise<void>
  shutdown(): Promise<void>
}

export const SamplingDecision = { NOT_RECORD: 0, RECORD_ONLY: 1, RECORD_AND_SAMPLED: 2 } as const
export type SamplingDecision = (typeof SamplingDecision)[keyof typeof SamplingDecision]

export interface SamplingResult {
  decision: SamplingDecision
  attributes?: Attributes
  traceState?: TraceState
}

export interface Sampler {
  shouldSample(
    context: Context,
    traceId: string,
    spanName: string,
    spanKind: SpanKind,
    attributes: Attributes,
    links: SpanLink[],
  ): SamplingResult
  toString(): string
}

export interface Clock {
  now(): number
  hrTime(): [number, number]
}

export interface IdGenerator {
  generateTraceId(): string
  generateSpanId(): string
}

export interface SpanLimits {
  attributeCountLimit: number
  attributeValueLengthLimit: number
  eventCountLimit: number
  linkCountLimit: number
  attributePerEventCountLimit: number
}

export const DEFAULT_SPAN_LIMITS: SpanLimits = {
  attributeCountLimit: 128,
  attributeValueLengthLimit: 1024,
  eventCountLimit: 128,
  linkCountLimit: 128,
  attributePerEventCountLimit: 128,
}

export interface TracerConfig {
  sampler?: Sampler
  spanProcessors?: SpanProcessor[]
  idGenerator?: IdGenerator
  spanLimits?: Partial<SpanLimits>
  clock?: Clock
  resource?: Resource
  instrumentationScope?: InstrumentationScope
}

export interface SpanStartOptions {
  kind?: SpanKind
  attributes?: Attributes
  links?: Link[]
  startTime?: number
  root?: boolean
  context?: Context
}

export interface SpanMetrics {
  started: number
  ended: number
  notRecorded: number
  droppedAttributes: number
  droppedEvents: number
  droppedLinks: number
  exportFailures: number
  exportSuccesses: number
}
