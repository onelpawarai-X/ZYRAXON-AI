// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import {
  context,
  getSpan,
  INVALID_TRACE_ID,
  NonRecordingSpan,
  ROOT_CONTEXT,
  setSpan,
  SpanKind,
  SpanStatusCode,
  TraceFlags,
  TraceState,
  type Attributes,
  type Span as ApiSpan,
} from '@zyraxon-ai/own-otel-api'
import { register, unregister } from '@zyraxon-ai/own-otel-context'
import { Resource } from '@zyraxon-ai/own-otel-resources'
import {
  AlwaysOffSampler,
  AlwaysOnSampler,
  BasicTracerProvider,
  BatchSpanProcessor,
  CompositeSampler,
  ConsoleSpanExporter,
  ExportResultCode,
  exporterFrom,
  InMemorySpanExporter,
  manualClock,
  MultiSpanProcessor,
  ParentBasedSampler,
  predicateSampler,
  RateLimitingSampler,
  SamplingDecision,
  sequentialIdGenerator,
  SimpleSpanProcessor,
  Span,
  TraceIdRatioBasedSampler,
  type ReadableSpan,
  type SpanExporter,
} from '../src/index.ts'

const resource = Resource.fromAttributes({ 'service.name': 'test' })

function provider(config: ConstructorParameters<typeof BasicTracerProvider>[0] = {}) {
  const exporter = new InMemorySpanExporter()
  const processor = new SimpleSpanProcessor(exporter)
  const instance = new BasicTracerProvider({
    resource,
    spanProcessors: [processor],
    idGenerator: sequentialIdGenerator(1),
    clock: manualClock(1000),
    ...config,
  })
  return { provider: instance, exporter, processor }
}

describe('samplers', () => {
  test('always on/off', () => {
    expect(new AlwaysOnSampler().shouldSample(ROOT_CONTEXT, '', '', 0, {}, []).decision).toBe(
      SamplingDecision.RECORD_AND_SAMPLED,
    )
    expect(new AlwaysOffSampler().shouldSample(ROOT_CONTEXT, '', '', 0, {}, []).decision).toBe(SamplingDecision.NOT_RECORD)
    expect(String(new AlwaysOnSampler())).toBe('AlwaysOnSampler')
  })

  test('ratio sampler is deterministic over the trace id space', () => {
    const sampler = new TraceIdRatioBasedSampler(0.5)
    const low = sampler.shouldSample(ROOT_CONTEXT, '0'.repeat(32), 's', 0, {}, [])
    const high = sampler.shouldSample(ROOT_CONTEXT, 'f'.repeat(32), 's', 0, {}, [])
    expect(low.decision).toBe(SamplingDecision.RECORD_AND_SAMPLED)
    expect(high.decision).toBe(SamplingDecision.NOT_RECORD)
    expect(new TraceIdRatioBasedSampler(1).shouldSample(ROOT_CONTEXT, 'f'.repeat(32), '', 0, {}, []).decision).toBe(
      SamplingDecision.RECORD_AND_SAMPLED,
    )
    expect(new TraceIdRatioBasedSampler(0).shouldSample(ROOT_CONTEXT, '0'.repeat(32), '', 0, {}, []).decision).toBe(
      SamplingDecision.NOT_RECORD,
    )
    expect(String(sampler)).toContain('0.5')
  })

  test('parent based sampler follows the parent decision and remoteness', () => {
    const sampler = new ParentBasedSampler({ root: new AlwaysOnSampler() })
    const localSampled = setSpan(
      ROOT_CONTEXT,
      new NonRecordingSpan({ traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), traceFlags: TraceFlags.SAMPLED }),
    )
    const localNotSampled = setSpan(
      ROOT_CONTEXT,
      new NonRecordingSpan({ traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), traceFlags: TraceFlags.NONE }),
    )
    const remoteSampled = setSpan(
      ROOT_CONTEXT,
      new NonRecordingSpan({
        traceId: 'a'.repeat(32),
        spanId: 'b'.repeat(16),
        traceFlags: TraceFlags.SAMPLED,
        isRemote: true,
      }),
    )
    expect(sampler.shouldSample(ROOT_CONTEXT, '', '', 0, {}, []).decision).toBe(SamplingDecision.RECORD_AND_SAMPLED)
    expect(sampler.shouldSample(localSampled, '', '', 0, {}, []).decision).toBe(SamplingDecision.RECORD_AND_SAMPLED)
    expect(sampler.shouldSample(localNotSampled, '', '', 0, {}, []).decision).toBe(SamplingDecision.NOT_RECORD)
    expect(sampler.shouldSample(remoteSampled, '', '', 0, {}, []).decision).toBe(SamplingDecision.RECORD_AND_SAMPLED)
  })

  test('rate limiting and composite samplers', () => {
    let now = 0
    const limiter = new RateLimitingSampler(2, () => now)
    expect(limiter.shouldSample().decision).toBe(SamplingDecision.RECORD_AND_SAMPLED)
    expect(limiter.shouldSample().decision).toBe(SamplingDecision.RECORD_AND_SAMPLED)
    expect(limiter.shouldSample().decision).toBe(SamplingDecision.RECORD_ONLY)
    now = 1001
    expect(limiter.shouldSample().decision).toBe(SamplingDecision.RECORD_AND_SAMPLED)
    expect(String(limiter)).toContain('2/s')

    const composite = new CompositeSampler([new RateLimitingSampler(0), new AlwaysOnSampler()])
    expect(composite.shouldSample(ROOT_CONTEXT, '', '', 0, {}, []).decision).toBe(SamplingDecision.RECORD_AND_SAMPLED)
    expect(new CompositeSampler([new AlwaysOffSampler(), new AlwaysOnSampler()]).shouldSample(ROOT_CONTEXT, '', '', 0, {}, []).decision).toBe(SamplingDecision.NOT_RECORD)
    expect(new CompositeSampler([new RateLimitingSampler(0)]).shouldSample(ROOT_CONTEXT, '', '', 0, {}, []).decision).toBe(
      SamplingDecision.RECORD_ONLY,
    )
    const predicate = predicateSampler((_traceId, name) => name === 'keep', { forced: true })
    expect(predicate.shouldSample(ROOT_CONTEXT, '', 'keep', 0, {}, [])).toMatchObject({
      decision: SamplingDecision.RECORD_AND_SAMPLED,
      attributes: { forced: true },
    })
  })
})

describe('spans', () => {
  test('records attributes, events, links, status and exceptions', () => {
    const { provider: instance, exporter } = provider()
    const span = instance.getTracer('svc', '1.0.0').startSpan('work', {
      kind: SpanKind.CLIENT,
      attributes: { 'http.method': 'GET', retries: 2 },
      links: [
        {
          context: { traceId: 'c'.repeat(32), spanId: 'd'.repeat(16), traceFlags: TraceFlags.SAMPLED },
          attributes: { linked: true },
        },
      ],
    }) as Span
    expect(span.isRecording()).toBe(true)
    span.setAttribute('empty', '')
    span.setAttribute('nan', Number.NaN)
    span.addEvent('cache.miss', { key: 'user:1' }, 1234)
    span.setStatus({ code: SpanStatusCode.ERROR, message: 'boom' })
    span.recordException(new TypeError('bad input'))
    span.updateName('work.updated')
    span.end(2000)
    span.end(3000)

    const [finished] = exporter.getFinishedSpans()
    expect(finished!.name).toBe('work.updated')
    expect(finished!.kind).toBe(SpanKind.CLIENT)
    expect(finished!.attributes).toEqual({ 'http.method': 'GET', retries: 2, empty: '' })
    expect(finished!.events.map((event) => event.name)).toEqual(['cache.miss', 'exception'])
    expect(finished!.events[0]!.time).toBe(1234)
    expect(finished!.events[1]!.attributes['exception.type']).toBe('TypeError')
    expect(finished!.events[1]!.attributes['exception.message']).toBe('bad input')
    expect(finished!.links).toHaveLength(1)
    expect(finished!.status).toEqual({ code: SpanStatusCode.ERROR, message: 'boom' })
    expect(finished!.startTime).toBe(1000)
    expect(finished!.endTime).toBe(2000)
    expect(finished!.duration).toBe(1000)
    expect(span.isRecording()).toBe(false)
    expect(finished!.instrumentationScope).toMatchObject({ name: 'svc', version: '1.0.0' })
    expect(finished!.resource.getAttributes()['service.name']).toBe('test')
  })

  test('enforces attribute, event and link limits', () => {
    const { provider: instance, exporter } = provider({
      spanLimits: {
        attributeCountLimit: 2,
        attributeValueLengthLimit: 4,
        eventCountLimit: 1,
        linkCountLimit: 1,
        attributePerEventCountLimit: 1,
      },
    })
    const span = instance.getTracer('limits').startSpan('limited', {
      attributes: { a: 'long-value', b: 'x', c: 'dropped' },
      links: [
        { context: { traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), traceFlags: 0 } },
        { context: { traceId: 'a'.repeat(32), spanId: 'c'.repeat(16), traceFlags: 0 } },
      ],
    })
    span.addEvent('one', { first: 'value', second: 'value' })
    span.addEvent('two')
    span.end()
    const [finished] = exporter.getFinishedSpans()
    expect(finished!.attributes).toEqual({ a: 'long', b: 'x' })
    expect(finished!.droppedAttributesCount).toBe(1)
    expect(finished!.events).toHaveLength(1)
    expect(finished!.events[0]!.droppedAttributesCount).toBe(1)
    expect(finished!.droppedEventsCount).toBe(1)
    expect(finished!.links).toHaveLength(1)
    expect(finished!.droppedLinksCount).toBe(1)
    expect(instance.metrics.droppedAttributes).toBe(1)
    expect(instance.metrics.droppedEvents).toBe(1)
    expect(instance.metrics.droppedLinks).toBe(1)
  })

  test('ignores writes after end', () => {
    const { provider: instance, exporter } = provider()
    const span = instance.getTracer('late').startSpan('done')
    span.end()
    span.setAttribute('late', true)
    span.addEvent('late')
    span.setStatus({ code: SpanStatusCode.OK })
    expect(exporter.getFinishedSpans()[0]!.attributes).toEqual({})
    expect(exporter.getFinishedSpans()[0]!.events).toEqual([])
  })
})

describe('provider', () => {
  beforeEach(() => register())
  afterAll(() => unregister())

  test('parents child spans and reuses trace ids', () => {
    const { provider: instance, exporter } = provider()
    const tracer = instance.getTracer('parenting')
    const parent = tracer.startSpan('parent') as Span
    const childContext = setSpan(ROOT_CONTEXT, parent)
    const child = tracer.startSpan('child', {}, childContext) as Span
    expect(child.spanContext().traceId).toBe(parent.spanContext().traceId)
    expect(child.parentSpanContext?.spanId).toBe(parent.spanContext().spanId)
    const rootSpan = tracer.startSpan('root', { root: true }, childContext) as Span
    expect(rootSpan.parentSpanContext).toBeUndefined()
    expect(rootSpan.spanContext().traceId).not.toBe(parent.spanContext().traceId)
    parent.end()
    child.end()
    rootSpan.end()
    expect(exporter.getFinishedSpans()).toHaveLength(3)
    expect(instance.metrics.started).toBe(3)
    expect(instance.metrics.ended).toBe(3)
  })

  test('not-recorded spans skip the pipeline', () => {
    const { provider: instance, exporter } = provider({ sampler: new AlwaysOffSampler() })
    const span = instance.getTracer('off').startSpan('dropped')
    expect(span.isRecording()).toBe(false)
    span.end()
    expect(exporter.getFinishedSpans()).toHaveLength(0)
    expect(instance.metrics.notRecorded).toBe(1)
    expect(span.spanContext().traceId).not.toBe(INVALID_TRACE_ID)
    expect(span.spanContext().traceFlags).toBe(TraceFlags.NONE)
  })

  test('record-only spans are recorded but not sampled', () => {
    const { provider: instance, exporter } = provider({ sampler: new RateLimitingSampler(0) })
    const span = instance.getTracer('record-only').startSpan('kept') as Span
    expect(span.isRecording()).toBe(true)
    expect(span.spanContext().traceFlags).toBe(TraceFlags.NONE)
    span.end()
    expect(exporter.getFinishedSpans()).toHaveLength(1)
  })

  test('startActiveSpan manages the active span and ends it', async () => {
    const { provider: instance, exporter } = provider()
    const tracer = instance.getTracer('active')
    const outer = tracer.startSpan('outer')
    const ctx = setSpan(ROOT_CONTEXT, outer)
    const result = context.with(ctx, () =>
      tracer.startActiveSpan('inner', { kind: SpanKind.SERVER }, (active) => {
        expect(getSpan(context.active())).toBe(active)
        expect(active.spanContext().traceId).toBe(outer.spanContext().traceId)
        return 'value'
      }),
    )
    expect(result).toBe('value')
    expect(getSpan(context.active())).toBeUndefined()
    outer.end()
    expect(exporter.getFinishedSpans().map((span) => span.name)).toEqual(['inner', 'outer'])

    const asyncResult = await tracer.startActiveSpan('async', {}, ROOT_CONTEXT, async (active) => {
      await new Promise((resolve) => setTimeout(resolve, 1))
      return active.spanContext().spanId
    })
    expect(asyncResult).toBeTruthy()
    expect(exporter.getFinishedSpans()).toHaveLength(3)
    expect(tracer.startActiveSpan('bare', (active) => active.spanContext().spanId)).toBeTruthy()
  })

  test('caches tracers per scope and tracks metrics', () => {
    const { provider: instance } = provider()
    const a = instance.getTracer('svc', '1.0.0')
    expect(instance.getTracer('svc', '1.0.0')).toBe(a)
    expect(instance.getTracer('svc', '2.0.0')).not.toBe(a)
    expect(instance.metrics.tracers).toBe(2)
    expect(instance.getSpanProcessors()).toHaveLength(1)
    expect(instance.getActiveSpanProcessor()).toBeDefined()
    expect(instance.invalidSpan.isRecording()).toBe(false)
  })
})

describe('processors and exporters', () => {
  let exporter: InMemorySpanExporter
  beforeEach(() => {
    exporter = new InMemorySpanExporter()
  })

  test('simple processor exports each span and counts results', async () => {
    const processor = new SimpleSpanProcessor(exporter)
    const instance = new BasicTracerProvider({ resource, spanProcessors: [processor] })
    instance.getTracer('simple').startSpan('one').end()
    instance.getTracer('simple').startSpan('two').end()
    expect(processor.metrics.spansProcessed).toBe(2)
    expect(processor.metrics.exportSuccesses).toBe(2)
    expect(exporter.getFinishedSpans()).toHaveLength(2)
    await processor.forceFlush()
    await processor.shutdown()
    processor.onEnd(exporter.getFinishedSpans()[0]!)
    expect(processor.metrics.dropped).toBe(1)
  })

  test('batch processor flushes on size, timer and shutdown', async () => {
    const batches: number[] = []
    const batching = exporterFrom((spans) => {
      batches.push(spans.length)
      exporter.export(spans, () => {})
    })
    const processor = new BatchSpanProcessor(batching, {
      maxExportBatchSize: 2,
      scheduledDelayMillis: 10,
      maxQueueSize: 5,
    })
    const instance = new BasicTracerProvider({ resource, spanProcessors: [processor] })
    const tracer = instance.getTracer('batch')
    tracer.startSpan('a').end()
    expect(processor.queueLength).toBe(1)
    tracer.startSpan('b').end()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(batches).toEqual([2])
    expect(processor.metrics.batches).toBe(1)

    tracer.startSpan('c').end()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(batches).toEqual([2, 1])
    expect(processor.metrics.exportSuccesses).toBe(2)
    await processor.shutdown()
    expect(exporter.getFinishedSpans()).toHaveLength(3)
  })

  test('batch processor drops overflow and reports exporter failures', async () => {
    const failing: SpanExporter = {
      export: (_spans, callback) => callback({ code: ExportResultCode.FAILED, error: new Error('network') }),
      shutdown: async () => {},
    }
    const processor = new BatchSpanProcessor(failing, {
      maxQueueSize: 2,
      maxExportBatchSize: 10,
      scheduledDelayMillis: 1000,
    })
    const instance = new BasicTracerProvider({ resource, spanProcessors: [processor] })
    const tracer = instance.getTracer('overflow')
    for (let i = 0; i < 5; i++) tracer.startSpan(`span-${i}`).end()
    expect(processor.metrics.dropped).toBe(3)
    await processor.forceFlush()
    expect(processor.metrics.exportFailures).toBe(1)
    expect(processor.metrics.lastError).toBe('network')
    await processor.shutdown()
  })

  test('batch processor times out slow exporters', async () => {
    const slow: SpanExporter = {
      export: () => {},
      shutdown: async () => {},
    }
    const processor = new BatchSpanProcessor(slow, { exportTimeoutMillis: 5, scheduledDelayMillis: 1000 })
    const instance = new BasicTracerProvider({ resource, spanProcessors: [processor] })
    instance.getTracer('slow').startSpan('s').end()
    await processor.forceFlush()
    expect(processor.metrics.exportFailures).toBe(1)
    expect(processor.metrics.lastError).toBe('export timeout')
    await processor.shutdown()
  })

  test('multi processor isolates failures', async () => {
    const broken = {
      onStart: () => {
        throw new Error('start')
      },
      onEnd: () => {
        throw new Error('end')
      },
      forceFlush: async () => {},
      shutdown: async () => {},
    }
    const simple = new SimpleSpanProcessor(exporter)
    const multi = new MultiSpanProcessor([broken, simple])
    const instance = new BasicTracerProvider({ resource, spanProcessors: [multi] })
    instance.getTracer('multi').startSpan('works').end()
    expect(exporter.getFinishedSpans()).toHaveLength(1)
    await multi.forceFlush()
    await multi.shutdown()
  })

  test('console exporter writes one json line per span', async () => {
    const chunks: string[] = []
    const consoleExporter = new ConsoleSpanExporter({ write: (chunk) => void chunks.push(chunk) })
    const instance = new BasicTracerProvider({
      resource,
      spanProcessors: [new SimpleSpanProcessor(consoleExporter)],
    })
    instance.getTracer('console', '1.0').startSpan('printed', { attributes: { a: 1 } }).end()
    await consoleExporter.forceFlush()
    const payload = JSON.parse(chunks[0]!)
    expect(payload).toMatchObject({ name: 'printed', scope: 'console@1.0', attributes: { a: 1 } })
    expect(payload.resource['service.name']).toBe('test')
    await consoleExporter.shutdown()
  })

  test('in-memory exporter refuses spans after shutdown', async () => {
    await exporter.shutdown()
    const results: number[] = []
    exporter.export([], (result) => void results.push(result.code))
    expect(results).toEqual([ExportResultCode.FAILED])
    exporter.reset()
    expect(exporter.getFinishedSpans()).toEqual([])
  })

  test('provider forceFlush and shutdown reach processors', async () => {
    const { provider: instance } = provider()
    await instance.forceFlush()
    await instance.shutdown()
    expect(instance.metrics.forceFlushes).toBe(1)
    expect(instance.metrics.shutdowns).toBe(1)
  })
})

describe('trace state propagation', () => {
  test('child spans inherit trace state', () => {
    const { provider: instance, exporter } = provider()
    const tracer = instance.getTracer('state')
    const parent = new NonRecordingSpan({
      traceId: 'a'.repeat(32),
      spanId: 'b'.repeat(16),
      traceFlags: TraceFlags.SAMPLED,
      traceState: TraceState.fromString('vendor=1'),
    })
    const child = tracer.startSpan('child', {}, setSpan(ROOT_CONTEXT, parent))
    expect(child.spanContext().traceState?.get('vendor')).toBe('1')
    child.end()
    expect(exporter.getFinishedSpans()[0]!.spanContext.traceState?.serialize()).toBe('vendor=1')
  })

  test('sampling attributes are merged ahead of span attributes', () => {
    const { provider: instance, exporter } = provider({
      sampler: predicateSampler(() => true, { sampled: true }),
    })
    const span = instance.getTracer('attrs').startSpan('sampled', { attributes: { own: 1 } })
    span.end()
    expect(exporter.getFinishedSpans()[0]!.attributes).toEqual({ sampled: true, own: 1 })
  })
})

describe('typed surface', () => {
  test('readable span snapshots are detached from the live span', () => {
    const { provider: instance } = provider()
    const span = instance.getTracer('snapshot').startSpan('live', { attributes: { a: 1 } }) as Span
    const snapshot: ReadableSpan = span.toReadableSpan()
    span.setAttribute('b', 2)
    expect(snapshot.attributes).toEqual({ a: 1 })
    expect(snapshot.spanContext).toEqual(span.spanContext())
    const apiSpan: ApiSpan = span
    expect(apiSpan.isRecording()).toBe(true)
    const attributes: Attributes = snapshot.attributes
    expect(attributes.a).toBe(1)
  })
})
