// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Effect-style telemetry.
 *
 * Effect applications describe work as values that are run later, with
 * services supplied by layers. This package provides the same shape without a
 * dependency on `effect`: typed service tags, layers, span/effect wrappers and
 * metric bridges over the own OpenTelemetry SDK.
 */
import {
  context,
  createContextKey,
  getSpan,
  setSpan,
  SpanKind,
  SpanStatusCode,
  type Attributes,
  type Counter,
  type Histogram,
  type Meter,
  type Span,
  type SpanOptions,
  type Tracer,
} from '@zyraxon-ai/own-otel-api'
import { SeverityNumber, type Logger as ApiLogger, type LogRecordInput } from '@zyraxon-ai/own-otel-api-logs'
import { Resource } from '@zyraxon-ai/own-otel-resources'
import { BasicTracerProvider, SimpleSpanProcessor, type SpanExporter } from '@zyraxon-ai/own-otel-sdk-trace'
import {
  LoggerProvider,
  SimpleLogRecordProcessor,
  type Logger as SdkLogger,
  type LogRecordExporter,
} from '@zyraxon-ai/own-otel-sdk-logs'
import { MeterProvider, PeriodicExportingMetricReader, type MetricExporter } from '@zyraxon-ai/own-otel-sdk-metrics'

/* ------------------------------------------------------------------- services */

export class Tag<A> {
  readonly key: symbol
  constructor(readonly name: string) {
    this.key = Symbol.for(`zyraxon/telemetry/${name}`)
  }

  /** Build a service value carrying this tag. */
  of(value: A): Service<A> {
    return { tag: this, value }
  }
}

export interface Service<A> {
  readonly tag: Tag<A>
  readonly value: A
}

export interface Layer<A> {
  readonly name: string
  build(): A | Promise<A>
}

export function layer<A>(name: string, build: () => A | Promise<A>): Layer<A> {
  return { name, build }
}

/** Provide a layer to a function that consumes it. */
export async function provide<A, R>(source: Layer<A>, use: (service: A) => R | Promise<R>): Promise<R> {
  return use(await source.build())
}

/** Compose layers into a record keyed by layer name. */
export function mergeLayers(layers: Record<string, Layer<unknown>>): Layer<Record<string, unknown>> {
  return {
    name: `merge(${Object.keys(layers).join(',')})`,
    build: async () => {
      const entries = await Promise.all(
        Object.entries(layers).map(async ([key, value]) => [key, await value.build()] as const),
      )
      return Object.fromEntries(entries)
    },
  }
}

/* ------------------------------------------------------------------ telemetry */

export type SdkTracer = ReturnType<BasicTracerProvider['getTracer']>

export interface Telemetry {
  provider: BasicTracerProvider
  meterProvider: MeterProvider
  loggerProvider: LoggerProvider
  tracer: SdkTracer
  meter: Meter
  logger: SdkLogger
  resource: Resource
  shutdown(): Promise<void>
}

export interface CreateTelemetryOptions {
  serviceName: string
  serviceVersion?: string
  resource?: Resource
  /** Exporter for spans; when omitted spans are dropped. */
  spanExporter?: SpanExporter
  /** Exporter for logs. */
  logExporter?: LogRecordExporter
  /** Exporter for metrics (collected every `metricIntervalMillis`). */
  metricExporter?: MetricExporter
  metricIntervalMillis?: number
  attributes?: Attributes
}

/** Build a tracer/meter/logger trio for one service. */
export function createTelemetry(options: CreateTelemetryOptions): Telemetry {
  const resource = (options.resource ?? Resource.empty()).merge(
    Resource.fromAttributes({
      'service.name': options.serviceName,
      ...(options.serviceVersion ? { 'service.version': options.serviceVersion } : {}),
      ...(options.attributes ?? {}),
    }),
  )
  const provider = new BasicTracerProvider({
    resource,
    ...(options.spanExporter ? { spanProcessors: [new SimpleSpanProcessor(options.spanExporter)] } : {}),
  })
  const meterProvider = new MeterProvider({ resource })
  if (options.metricExporter) {
    meterProvider.addMetricReader(
      new PeriodicExportingMetricReader(options.metricExporter, {
        intervalMillis: options.metricIntervalMillis ?? 60_000,
      }),
    )
  }
  const loggerProvider = new LoggerProvider({
    resource,
    ...(options.logExporter ? { processors: [new SimpleLogRecordProcessor(options.logExporter)] } : {}),
  })
  return {
    provider,
    meterProvider,
    loggerProvider,
    tracer: provider.getTracer(options.serviceName, options.serviceVersion),
    meter: meterProvider.getMeter(options.serviceName, options.serviceVersion),
    logger: loggerProvider.getLogger(options.serviceName, options.serviceVersion),
    resource,
    async shutdown() {
      await provider.shutdown()
      await meterProvider.shutdown()
      await loggerProvider.shutdown()
    },
  }
}

/* --------------------------------------------------------------------- spans */

export interface WithSpanOptions extends SpanOptions {
  tracer?: Tracer
  attributes?: Attributes
  /** Record the error and set ERROR status (default `true`). */
  recordException?: boolean
}

function resolveTracer(options: WithSpanOptions): Tracer {
  if (options.tracer) return options.tracer
  const installed = defaultTelemetry?.tracer ?? context.active().getValue(TELEMETRY_TRACER_KEY)
  if (installed) return installed
  const provider = context.active().getValue(TELEMETRY_PROVIDER_KEY)
  if (provider) return provider.getTracer('effect-otel')
  return fallbackTracer()
}

function resolveMeter(explicit?: Meter): Meter {
  return explicit ?? defaultTelemetry?.meter ?? context.active().getValue(TELEMETRY_METER_KEY) ?? fallbackMeter()
}

const TELEMETRY_TRACER_KEY = createContextKey<Tracer>('telemetry.tracer')
const TELEMETRY_METER_KEY = createContextKey<Meter>('telemetry.meter')
const TELEMETRY_PROVIDER_KEY = createContextKey<BasicTracerProvider>('telemetry.provider')

let defaultTelemetry: Telemetry | null = null

/** Install process-wide telemetry used by `withSpan`/`timed` when no tracer is passed. */
export function setDefaultTelemetry(telemetry: Telemetry | null): void {
  defaultTelemetry = telemetry
}

export function getDefaultTelemetry(): Telemetry | null {
  return defaultTelemetry
}

let fallback: BasicTracerProvider | null = null

function fallbackTracer(): Tracer {
  if (!fallback) fallback = new BasicTracerProvider()
  return fallback.getTracer('effect-otel')
}

/** Run `fn` inside a span, ending it with the right status on success/error. */
export async function withSpan<A>(name: string, fn: (span: Span) => A | Promise<A>, options: WithSpanOptions = {}): Promise<A> {
  const tracer = resolveTracer(options)
  const parent = context.active()
  const span = tracer.startSpan(name, { kind: options.kind ?? SpanKind.INTERNAL, attributes: options.attributes }, parent)
  const activeContext = setSpan(parent, span)
  try {
    const result = await context.with(activeContext, () => fn(span))
    span.setStatus({ code: SpanStatusCode.OK })
    return result
  } catch (error) {
    if (options.recordException !== false) span.recordException(error as Error)
    span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error)?.message ?? 'error' })
    throw error
  } finally {
    span.end()
  }
}

/** Synchronous variant for hot paths. */
export function withSpanSync<A>(name: string, fn: (span: Span) => A, options: WithSpanOptions = {}): A {
  const tracer = resolveTracer(options)
  const parent = context.active()
  const span = tracer.startSpan(name, { kind: options.kind ?? SpanKind.INTERNAL, attributes: options.attributes }, parent)
  try {
    const result = fn(span)
    span.setStatus({ code: SpanStatusCode.OK })
    return result
  } catch (error) {
    if (options.recordException !== false) span.recordException(error as Error)
    span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error)?.message ?? 'error' })
    throw error
  } finally {
    span.end()
  }
}

/** Effect-shaped wrapper: `spanEffect('work', () => ...).run()`. */
export interface Effect<A> {
  readonly _tag: 'Effect'
  run(): Promise<A>
}

export function spanEffect<A>(name: string, fn: (span: Span) => A | Promise<A>, options: WithSpanOptions = {}): Effect<A> {
  return { _tag: 'Effect', run: () => withSpan(name, fn, options) }
}

/** Run a generator of effects sequentially, threading spans through them. */
export async function runEffect<A>(effect: Effect<A> | A): Promise<A> {
  return effect instanceof Promise || (effect && typeof (effect as Effect<A>).run === 'function')
    ? await (effect as Effect<A>).run()
    : (effect as A)
}

/* ------------------------------------------------------------------- metrics */

export interface TimedOptions extends WithSpanOptions {
  meter?: Meter
  metricName?: string
  unit?: string
  attributes?: Attributes
}

export interface TimedResult<A> {
  value: A
  durationMs: number
}

const histogramCache = new WeakMap<Meter, Map<string, Histogram>>()
const counterCache = new WeakMap<Meter, Map<string, Counter>>()

function histogramFor(meter: Meter, name: string, unit: string): Histogram {
  let cache = histogramCache.get(meter)
  if (!cache) {
    cache = new Map()
    histogramCache.set(meter, cache)
  }
  const key = `${name}|${unit}`
  const existing = cache.get(key)
  if (existing) return existing
  const created = meter.createHistogram(name, { unit, description: `Duration of ${name}` })
  cache.set(key, created)
  return created
}

function counterFor(meter: Meter, name: string): Counter {
  let cache = counterCache.get(meter)
  if (!cache) {
    cache = new Map()
    counterCache.set(meter, cache)
  }
  const existing = cache.get(name)
  if (existing) return existing
  const created = meter.createCounter(name)
  cache.set(name, created)
  return created
}

/** Time `fn` into a histogram and a span. */
export async function timed<A>(name: string, fn: () => A | Promise<A>, options: TimedOptions = {}): Promise<A> {
  const meter = resolveMeter(options.meter)
  const histogram = histogramFor(meter, options.metricName ?? `${name}.duration`, options.unit ?? 'ms')
  const start = performance.now()
  try {
    const value = await withSpan(name, () => fn(), options)
    histogram.record(performance.now() - start, { ...(options.attributes ?? {}), outcome: 'success' })
    return value
  } catch (error) {
    histogram.record(performance.now() - start, { ...(options.attributes ?? {}), outcome: 'error' })
    throw error
  }
}

let fallbackMeterProvider: MeterProvider | null = null

function fallbackMeter(): Meter {
  if (!fallbackMeterProvider) fallbackMeterProvider = new MeterProvider()
  return fallbackMeterProvider.getMeter('effect-otel')
}

/** Count invocations and outcomes of `fn`. */
export async function counted<A>(
  name: string,
  fn: () => A | Promise<A>,
  options: { meter?: Meter; attributes?: Attributes; counter?: Counter } = {},
): Promise<A> {
  const meter = resolveMeter(options.meter)
  const counter = options.counter ?? counterFor(meter, `${name}.calls`)
  try {
    const value = await fn()
    counter.add(1, { ...(options.attributes ?? {}), outcome: 'success' })
    return value
  } catch (error) {
    counter.add(1, { ...(options.attributes ?? {}), outcome: 'error' })
    throw error
  }
}

export interface InstrumentOptions {
  tracer?: Tracer
  meter?: Meter
  prefix?: string
  attributes?: Attributes
}

/**
 * Wrap every async method of a service object in a span and a call counter.
 * Synchronous methods are wrapped in spans without metrics.
 */
export function instrumentService<T extends object>(service: T, options: InstrumentOptions = {}): T {
  const tracer = options.tracer ?? resolveTracer({})
  const meter = resolveMeter(options.meter)
  const prefix = options.prefix ?? service.constructor?.name ?? 'service'
  const wrapped = new Map<PropertyKey, unknown>()

  return new Proxy(service, {
    get(target, property, receiver) {
      const original = Reflect.get(target, property, receiver)
      if (typeof original !== 'function' || typeof property === 'symbol') return original
      const cached = wrapped.get(property)
      if (cached) return cached
      const name = `${prefix}.${String(property)}`
      const counter = counterFor(meter, `${name}.calls`)
      const histogram = histogramFor(meter, `${name}.duration`, 'ms')
      const fn = original as (...args: unknown[]) => unknown
      const isAsync = (original as { constructor?: { name?: string } }).constructor?.name === 'AsyncFunction'
      const wrapper = isAsync
        ? async (...args: unknown[]) => {
            const start = performance.now()
            try {
              const result = await withSpan(name, () => fn.apply(target, args) as Promise<unknown>, {
                tracer,
                attributes: options.attributes,
              })
              counter.add(1, { outcome: 'success' })
              return result
            } catch (error) {
              counter.add(1, { outcome: 'error' })
              throw error
            } finally {
              histogram.record(performance.now() - start)
            }
          }
        : (...args: unknown[]) => {
            const start = performance.now()
            try {
              const result = withSpanSync(name, () => fn.apply(target, args), {
                tracer,
                attributes: options.attributes,
              })
              counter.add(1, { outcome: 'success' })
              return result
            } catch (error) {
              counter.add(1, { outcome: 'error' })
              throw error
            } finally {
              histogram.record(performance.now() - start)
            }
          }
      wrapped.set(property, wrapper)
      return wrapper
    },
  })
}

/* -------------------------------------------------------------------- layers */

export interface TelemetryLayerConfig extends CreateTelemetryOptions {
  /** Install the telemetry into the active context for `withSpan`/`timed`. */
  install?: boolean
}

/** Layer that builds telemetry and optionally installs it into the context. */
export function telemetryLayer(config: TelemetryLayerConfig): Layer<Telemetry> {
  return layer(`telemetry(${config.serviceName})`, async () => {
    const telemetry = createTelemetry(config)
    if (config.install !== false) setDefaultTelemetry(telemetry)
    return telemetry
  })
}

/** Convenience: read the current span from the active context. */
export function currentSpan(): Span | undefined {
  return getSpan(context.active())
}

export type { Attributes, Meter, Tracer, Span, LogRecordInput, SeverityNumber }
