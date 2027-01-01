// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  Baggage,
  baggage,
  CompositePropagator,
  context,
  createContext,
  createContextKey,
  defaultGetter,
  defaultSetter,
  diag,
  formatTraceParent,
  getSpan,
  hexToBase64,
  INVALID_SPAN,
  INVALID_TRACE_ID,
  isSpanContextValid,
  isValidSpanId,
  isValidTraceId,
  metrics,
  NonRecordingSpan,
  normalizeId,
  parseTraceParent,
  propagation,
  ProxyTracerProvider,
  randomSpanId,
  randomTraceId,
  ROOT_CONTEXT,
  sanitizeAttributes,
  setSpan,
  setGlobalTracerProvider,
  SpanKind,
  SpanStatusCode,
  TraceFlags,
  trace,
  TraceState,
  W3CBaggagePropagator,
  W3CTraceContextPropagator,
  type Context,
  type Span,
  type SpanContext,
  type Tracer,
} from '../src/index.ts'

const validContext: SpanContext = {
  traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
  spanId: '00f067aa0ba902b7',
  traceFlags: TraceFlags.SAMPLED,
}

describe('ids', () => {
  test('generates and validates ids', () => {
    const traceId = randomTraceId()
    const spanId = randomSpanId()
    expect(isValidTraceId(traceId)).toBe(true)
    expect(isValidSpanId(spanId)).toBe(true)
    expect(isValidTraceId(INVALID_TRACE_ID)).toBe(false)
    expect(isValidTraceId('ABCDEF0123456789ABCDEF0123456789')).toBe(false)
    expect(isValidSpanId('00f067aa0ba902b7')).toBe(true)
    expect(isValidSpanId('00f067aa0ba902b')).toBe(false)
    expect(isSpanContextValid(validContext)).toBe(true)
    expect(isSpanContextValid({ ...validContext, traceId: INVALID_TRACE_ID })).toBe(false)
  })

  test('normalizes ids', () => {
    expect(normalizeId('abc', 32)).toBe('0'.repeat(29) + 'abc')
    expect(normalizeId('ABC', 16)).toBe('0'.repeat(13) + 'abc')
    expect(normalizeId('xyz', 16)).toBe('')
    expect(normalizeId('a'.repeat(33), 32)).toBe('')
  })

  test('encodes hex ids as base64', () => {
    for (const hex of ['00f067aa0ba902b7', '4bf92f3577b34da6a3ce929d0e0e4736']) {
      expect(hexToBase64(hex)).toBe(Buffer.from(hex, 'hex').toString('base64'))
    }
    expect(() => hexToBase64('abc')).toThrow('even length')
  })
})

describe('TraceState', () => {
  test('parses, mutates and serializes entries', () => {
    const state = TraceState.fromString('vendor=value, other=1')
    expect(state.size).toBe(2)
    expect(state.get('vendor')).toBe('value')
    expect(state.serialize()).toBe('vendor=value,other=1')
    const updated = state.set('new', 'x')
    expect(updated.serialize()).toBe('new=x,vendor=value,other=1')
    expect(updated.unset('vendor').serialize()).toBe('new=x,other=1')
    expect(state.unset('vendor').size).toBe(1)
  })

  test('drops invalid keys, values and duplicates', () => {
    const state = TraceState.fromString('UPPER=x, ok=1, ok=2, bad key=v, =x, ok=with space')
    expect(state.serialize()).toBe('ok=1')
    expect(TraceState.empty().serialize()).toBe('')
    expect(state.set('bad key', 'v')).toBe(state)
    expect(TraceState.fromEntries([{ key: 'a', value: 'b' }]).serialize()).toBe('a=b')
  })

  test('caps the entry count at 32', () => {
    const entries = Array.from({ length: 40 }, (_, index) => `k${index}=v`).join(',')
    const state = TraceState.fromString(entries)
    expect(state.size).toBe(32)
    const replaced = state.set('extra', 'v')
    expect(replaced.size).toBe(32)
    expect(replaced.get('extra')).toBe('v')
  })
})

describe('context', () => {
  test('contexts are immutable', () => {
    const key = createContextKey<number>('answer')
    const next = ROOT_CONTEXT.setValue(key, 42)
    expect(ROOT_CONTEXT.getValue(key)).toBeUndefined()
    expect(next.getValue(key)).toBe(42)
    expect(next.deleteValue(key).getValue(key)).toBeUndefined()
    const composed = createContext([
      [key, 1],
      [createContextKey<string>('name'), 'x'],
    ])
    expect(composed.getValue(key)).toBe(1)
  })

  test('default context manager is a pass-through', () => {
    const ctx = ROOT_CONTEXT.setValue(createContextKey('x'), 1)
    expect(context.with(ctx, () => context.active())).toBe(ROOT_CONTEXT)
    expect(context.bind(ctx, () => 1)()).toBe(1)
  })

  test('stores the active span under the span key', () => {
    const span = new NonRecordingSpan(validContext)
    const ctx = setSpan(ROOT_CONTEXT, span)
    expect(getSpan(ctx)).toBe(span)
  })
})

describe('noop tracer', () => {
  test('returns a non-recording span and still runs the callback', () => {
    const tracer = trace.getTracer('test')
    const span = tracer.startSpan('op')
    expect(span).toBe(INVALID_SPAN)
    expect(span.isRecording()).toBe(false)
    expect(span.spanContext().traceId).toBe(INVALID_TRACE_ID)
    span.setAttribute('a', 1).setStatus({ code: SpanStatusCode.OK }).end()
    expect(tracer.startActiveSpan('op', (active) => active.spanContext().spanId)).toBe('0'.repeat(16))
    expect(tracer.startActiveSpan('op', { kind: SpanKind.CLIENT }, (active) => active.isRecording())).toBe(false)
    expect(tracer.startActiveSpan('op', {}, ROOT_CONTEXT, (active) => active.isRecording())).toBe(false)
  })
})

describe('proxy provider', () => {
  test('upgrades tracers created before the delegate exists', () => {
    const proxy = new ProxyTracerProvider()
    const early = proxy.getTracer('early')
    const span = early.startSpan('before')
    expect(span.isRecording()).toBe(false)

    const calls: string[] = []
    const delegate: Tracer = {
      startSpan: (name) => {
        calls.push(name)
        return new NonRecordingSpan(validContext)
      },
      startActiveSpan: ((name: string, ...rest: unknown[]) => {
        const callback = rest.at(-1) as (span: Span) => unknown
        calls.push(name)
        return callback(new NonRecordingSpan(validContext))
      }) as Tracer['startActiveSpan'],
    }
    proxy.setDelegate({ getTracer: () => delegate })
    expect(early.startSpan('after').spanContext().traceId).toBe(validContext.traceId)
    expect(calls).toEqual(['after'])
  })

  test('global registration routes to the installed provider', () => {
    const seen: string[] = []
    setGlobalTracerProvider({
      getTracer: (name) => ({
        startSpan: (spanName) => {
          seen.push(`${name}:${spanName}`)
          return INVALID_SPAN
        },
        startActiveSpan: () => undefined as never,
      }),
    })
    trace.getTracer('svc').startSpan('op')
    expect(seen).toEqual(['svc:op'])
    trace.disable()
    expect(trace.getTracerProvider()).toBeDefined()
  })
})

describe('propagation', () => {
  test('injects and extracts W3C trace context', () => {
    const propagator = new W3CTraceContextPropagator()
    const ctx = setSpan(ROOT_CONTEXT, new NonRecordingSpan({ ...validContext, traceState: TraceState.fromString('a=b') }))
    const carrier: Record<string, string> = {}
    propagator.inject(ctx, carrier, defaultSetter)
    expect(carrier.traceparent).toBe('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01')
    expect(carrier.tracestate).toBe('a=b')

    const extracted = propagator.extract(ROOT_CONTEXT, carrier, defaultGetter)
    const spanContext = getSpan(extracted)!.spanContext()
    expect(spanContext.traceId).toBe(validContext.traceId)
    expect(spanContext.isRemote).toBe(true)
    expect(spanContext.traceState?.get('a')).toBe('b')
    expect(propagator.fields()).toEqual(['traceparent', 'tracestate'])
  })

  test('ignores invalid traceparent headers', () => {
    expect(parseTraceParent(undefined)).toBeNull()
    expect(parseTraceParent('00-00000000000000000000000000000000-00f067aa0ba902b7-01')).toBeNull()
    expect(parseTraceParent('garbage')).toBeNull()
    expect(parseTraceParent(`00-${validContext.traceId}-00f067aa0ba902b7-00`)?.traceFlags).toBe(TraceFlags.NONE)
    expect(formatTraceParent(validContext)).toBe('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01')
    const propagator = new W3CTraceContextPropagator()
    expect(propagator.extract(ROOT_CONTEXT, { traceparent: 'bad' }, defaultGetter)).toBe(ROOT_CONTEXT)
    const emptyCarrier: Record<string, string> = {}
    propagator.inject(ROOT_CONTEXT, emptyCarrier, defaultSetter)
    expect(emptyCarrier).toEqual({})
  })

  test('round-trips baggage with metadata and encoding', () => {
    const value = Baggage.fromEntries({ 'user id': 'a b', tenant: { value: 'acme', metadata: { source: 'header' } } })
    const ctx = baggage.setBaggage(ROOT_CONTEXT, value)
    const carrier: Record<string, string> = {}
    const propagator = new W3CBaggagePropagator()
    propagator.inject(ctx, carrier, defaultSetter)
    expect(carrier.baggage).toBe('user%20id=a%20b,tenant=acme;source=header')
    const extracted = propagator.extract(ROOT_CONTEXT, carrier, defaultGetter)
    const round = baggage.getBaggage(extracted)!
    expect(round.getEntry('user id')?.value).toBe('a b')
    expect(round.getEntry('tenant')?.metadata?.source).toBe('header')
    expect(propagator.extract(ROOT_CONTEXT, {}, defaultGetter)).toBe(ROOT_CONTEXT)
  })

  test('baggage immutability and helpers', () => {
    const base = baggage.createBaggage({ a: '1' })
    const next = base.setEntry('b', '2').removeEntry('a')
    expect(base.size).toBe(1)
    expect(next.getAllEntries().map(([key]) => key)).toEqual(['b'])
    expect(next.removeEntries('b').size).toBe(0)
    expect(Baggage.fromEntries([['x', 'y']]).serialize()).toBe('x=y')
    expect(baggage.getActiveBaggage()).toBeUndefined()
  })

  test('composite propagator merges fields and contexts', () => {
    const composite = new CompositePropagator([new W3CTraceContextPropagator(), new W3CBaggagePropagator()])
    expect(composite.fields()).toEqual(['traceparent', 'tracestate', 'baggage'])
    const ctx = baggage.setBaggage(
      setSpan(ROOT_CONTEXT, new NonRecordingSpan(validContext)),
      Baggage.fromEntries({ k: 'v' }),
    )
    const carrier: Record<string, string> = {}
    composite.inject(ctx, carrier, defaultSetter)
    const extracted = composite.extract(ROOT_CONTEXT, carrier, defaultGetter)
    expect(getSpan(extracted)?.spanContext().traceId).toBe(validContext.traceId)
    expect(baggage.getBaggage(extracted)?.getEntry('k')?.value).toBe('v')
    expect(propagation.fields()).toContain('traceparent')
    expect(propagation.extract(propagation.getGlobalPropagator() ? ROOT_CONTEXT : ROOT_CONTEXT, carrier)).toBeDefined()
  })
})

describe('sanitizeAttributes', () => {
  test('caps counts, truncates strings and drops invalid values', () => {
    const result = sanitizeAttributes(
      {
        short: 'ok',
        long: 'x'.repeat(50),
        count: 3,
        nan: Number.NaN,
        nothing: null,
        list: ['a', 'b', 'c'],
        empty: [],
        nested: { a: 1 } as never,
      },
      { maxAttributes: 5, maxValueLength: 10, maxArrayLength: 2 },
    )
    expect(result.attributes.short).toBe('ok')
    expect(result.attributes.long).toBe('x'.repeat(10))
    expect(result.attributes.count).toBe(3)
    expect(result.attributes.nan).toBeUndefined()
    expect(result.attributes.nothing).toBeUndefined()
    expect(result.attributes.list).toEqual(['a', 'b'])
    expect(result.attributes.empty).toBeUndefined()
    expect(result.attributes.nested).toBeUndefined()
    expect(result.truncated).toBe(2)
    expect(result.dropped).toBe(0)
  })

  test('counts dropped attributes past the limit', () => {
    const input = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`k${index}`, index]))
    const result = sanitizeAttributes(input, { maxAttributes: 3 })
    expect(Object.keys(result.attributes)).toHaveLength(3)
    expect(result.dropped).toBe(7)
    expect(sanitizeAttributes(undefined).attributes).toEqual({})
  })
})

describe('diag', () => {
  test('filters by level and forwards to the installed logger', () => {
    const lines: string[] = []
    diag.setLogger(
      {
        error: (message) => void lines.push(`error:${message}`),
        warn: (message) => void lines.push(`warn:${message}`),
        info: (message) => void lines.push(`info:${message}`),
        debug: (message) => void lines.push(`debug:${message}`),
        verbose: (message) => void lines.push(`verbose:${message}`),
      },
      'warn',
    )
    diag.debug('d')
    diag.info('i')
    diag.warn('w')
    diag.error('e')
    expect(lines).toEqual(['warn:w', 'error:e'])
    expect(diag.getLogLevel()).toBe('warn')
    diag.setLogLevel('none')
    diag.error('ignored')
    expect(lines).toHaveLength(2)
  })
})

describe('metrics noop', () => {
  test('noop meter instruments accept calls', () => {
    const meter = metrics.getMeter('test')
    const counter = meter.createCounter('c')
    counter.add(1, { a: 'b' })
    const histogram = meter.createHistogram('h')
    histogram.record(2)
    const gauge = meter.createObservableGauge('g')
    gauge.addCallback(() => {})
    gauge.removeCallback(() => {})
    expect(true).toBe(true)
  })
})
