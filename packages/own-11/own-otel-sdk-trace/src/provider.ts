// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  context,
  getSpan,
  INVALID_SPAN,
  isSpanContextValid,
  NonRecordingSpan,
  ROOT_CONTEXT,
  setSpan,
  SpanKind,
  TraceFlags,
  type Attributes,
  type Context,
  type InstrumentationScope,
  type Span as ApiSpan,
  type SpanContext,
  type SpanOptions,
  type Tracer as ApiTracer,
  type TracerProvider,
} from '@zyraxon-ai/own-otel-api'
import { Resource } from '@zyraxon-ai/own-otel-resources'
import { defaultIdGenerator, systemClock } from './clock.ts'
import { Span } from './span.ts'
import { AlwaysOnSampler, ParentBasedSampler } from './samplers.ts'
import { MultiSpanProcessor } from './processors.ts'
import {
  DEFAULT_SPAN_LIMITS,
  SamplingDecision,
  type Clock,
  type IdGenerator,
  type ReadableSpan,
  type Sampler,
  type SpanLimits,
  type SpanMetrics,
  type SpanProcessor,
  type TracerConfig,
} from './types.ts'

export interface ProviderMetrics extends SpanMetrics {
  tracers: number
  forceFlushes: number
  shutdowns: number
}

function createMetrics(): SpanMetrics {
  return {
    started: 0,
    ended: 0,
    notRecorded: 0,
    droppedAttributes: 0,
    droppedEvents: 0,
    droppedLinks: 0,
    exportFailures: 0,
    exportSuccesses: 0,
  }
}

export class Tracer implements ApiTracer {
  constructor(
    private readonly provider: BasicTracerProvider,
    readonly scope: InstrumentationScope,
  ) {}

  startSpan(name: string, options: SpanOptions = {}, ctx?: Context): ApiSpan {
    const provider = this.provider
    const parentContext = options.root ? ROOT_CONTEXT : (options.context ?? ctx ?? context.active())
    const parentSpanContext = options.root ? undefined : getSpan(parentContext)?.spanContext()
    const traceId =
      parentSpanContext && isSpanContextValid(parentSpanContext)
        ? parentSpanContext.traceId
        : provider.idGenerator.generateTraceId()
    const spanId = provider.idGenerator.generateSpanId()
    const kind = options.kind ?? SpanKind.INTERNAL
    const attributes: Attributes = { ...(options.attributes ?? {}) }
    const links = options.links ?? []
    const spanLinks = links.map((link) => ({
      context: link.context,
      attributes: link.attributes ?? {},
      droppedAttributesCount: 0,
    }))

    const sampling = provider.sampler.shouldSample(parentContext, traceId, name, kind, attributes, spanLinks)
    provider.metrics.started++
    if (sampling.decision === SamplingDecision.NOT_RECORD) {
      provider.metrics.notRecorded++
      return new NonRecordingSpan({
        traceId,
        spanId,
        traceFlags: parentSpanContext?.traceFlags ?? TraceFlags.NONE,
        traceState: sampling.traceState ?? parentSpanContext?.traceState,
      })
    }

    const sampled = sampling.decision === SamplingDecision.RECORD_AND_SAMPLED
    const spanContext: SpanContext = {
      traceId,
      spanId,
      traceFlags: sampled ? TraceFlags.SAMPLED : TraceFlags.NONE,
      traceState: sampling.traceState ?? parentSpanContext?.traceState,
    }

    const span = new Span({
      name,
      kind,
      spanContext,
      parentSpanContext,
      attributes: sampling.attributes ? { ...sampling.attributes, ...attributes } : attributes,
      links,
      startTime: options.startTime,
      resource: provider.resource,
      instrumentationScope: this.scope,
      spanLimits: provider.spanLimits,
      clock: provider.clock,
      metrics: provider.metrics,
      onEnd: (readable) => provider.onEnd(readable),
    })
    provider.onStart(span, parentContext)
    return span
  }

  startActiveSpan<A>(
    name: string,
    arg1?: SpanOptions | ((span: ApiSpan) => A),
    arg2?: Context | ((span: ApiSpan) => A),
    arg3?: (span: ApiSpan) => A,
  ): A {
    let options: SpanOptions = {}
    let ctx: Context | undefined
    let fn: (span: ApiSpan) => A
    if (typeof arg1 === 'function') {
      fn = arg1
    } else if (typeof arg2 === 'function') {
      options = arg1 ?? {}
      fn = arg2
    } else {
      options = arg1 ?? {}
      ctx = arg2 as Context | undefined
      fn = arg3!
    }

    const span = this.startSpan(name, options, ctx)
    const base = options.root ? ROOT_CONTEXT : (ctx ?? context.active())
    const activeContext = setSpan(base, span)
    try {
      return context.with(activeContext, () => fn(span))
    } finally {
      span.end()
    }
  }
}

export interface BasicTracerProviderConfig extends TracerConfig {}

/** Tracer provider: owns the sampler, processors, resource and metrics. */
export class BasicTracerProvider implements TracerProvider {
  readonly resource: Resource
  readonly sampler: Sampler
  readonly idGenerator: IdGenerator
  readonly spanLimits: SpanLimits
  readonly clock: Clock
  readonly metrics: ProviderMetrics = { ...createMetrics(), tracers: 0, forceFlushes: 0, shutdowns: 0 }
  private readonly tracers = new Map<string, Tracer>()
  private readonly processors: SpanProcessor[]

  constructor(config: BasicTracerProviderConfig = {}) {
    this.resource = config.resource ?? Resource.empty()
    this.sampler = config.sampler ?? new ParentBasedSampler({ root: new AlwaysOnSampler() })
    this.idGenerator = config.idGenerator ?? defaultIdGenerator
    this.spanLimits = { ...DEFAULT_SPAN_LIMITS, ...config.spanLimits }
    this.clock = config.clock ?? systemClock
    this.processors = [...(config.spanProcessors ?? [])]
  }

  getTracer(name: string, version?: string, options?: { schemaUrl?: string; attributes?: Attributes }): Tracer {
    const key = `${name}@${version ?? ''}#${options?.schemaUrl ?? ''}`
    const cached = this.tracers.get(key)
    if (cached) return cached
    const tracer = new Tracer(this, {
      name,
      ...(version ? { version } : {}),
      ...(options?.schemaUrl ? { schemaUrl: options.schemaUrl } : {}),
      ...(options?.attributes ? { attributes: options.attributes } : {}),
    })
    this.tracers.set(key, tracer)
    this.metrics.tracers = this.tracers.size
    return tracer
  }

  addSpanProcessor(processor: SpanProcessor): void {
    this.processors.push(processor)
  }

  getSpanProcessors(): SpanProcessor[] {
    return [...this.processors]
  }

  getActiveSpanProcessor(): SpanProcessor {
    return new MultiSpanProcessor([...this.processors])
  }

  onStart(span: Span, parentContext: Context): void {
    for (const processor of this.processors) {
      try {
        processor.onStart(span, parentContext)
      } catch {
        // processors are isolated from each other
      }
    }
  }

  onEnd(span: ReadableSpan): void {
    for (const processor of this.processors) {
      try {
        processor.onEnd(span)
      } catch {
        this.metrics.exportFailures++
      }
    }
  }

  async forceFlush(): Promise<void> {
    this.metrics.forceFlushes++
    await Promise.allSettled(this.processors.map((processor) => processor.forceFlush()))
  }

  async shutdown(): Promise<void> {
    this.metrics.shutdowns++
    await Promise.allSettled(this.processors.map((processor) => processor.shutdown()))
  }

  /** Convenience: a span that is already ended (never recorded). */
  get invalidSpan(): ApiSpan {
    return INVALID_SPAN
  }
}
