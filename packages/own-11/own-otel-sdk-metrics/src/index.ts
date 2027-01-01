// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Metrics SDK.
 *
 * Synchronous instruments (counter, up/down counter, histogram) and
 * asynchronous instruments (observable gauge/counter) aggregate into series
 * keyed by attributes. Collection supports cumulative and delta temporality,
 * enforces a per-instrument cardinality limit with an overflow series and feeds
 * any number of `MetricReader`s.
 */
import type {
  Attributes,
  AttributeValue,
  Counter,
  Histogram,
  InstrumentationScope,
  Meter as ApiMeter,
  MeterProvider as ApiMeterProvider,
  ObservableCallback,
  ObservableCounter,
  ObservableGauge,
  ObservableResult,
  UpDownCounter,
} from '@zyraxon-ai/own-otel-api'
import { Resource } from '@zyraxon-ai/own-otel-resources'

export const AggregationTemporality = { DELTA: 1, CUMULATIVE: 2 } as const
export type AggregationTemporality = (typeof AggregationTemporality)[keyof typeof AggregationTemporality]

export const InstrumentType = {
  COUNTER: 'counter',
  UP_DOWN_COUNTER: 'up_down_counter',
  HISTOGRAM: 'histogram',
  OBSERVABLE_GAUGE: 'observable_gauge',
  OBSERVABLE_COUNTER: 'observable_counter',
} as const
export type InstrumentType = (typeof InstrumentType)[keyof typeof InstrumentType]

export const DEFAULT_HISTOGRAM_BOUNDARIES = [
  0, 5, 10, 25, 50, 75, 100, 250, 500, 750, 1000, 2500, 5000, 7500, 10_000,
]

export const OVERFLOW_ATTRIBUTE = 'otel.metric.overflow'

export interface HistogramBuckets {
  boundaries: number[]
  counts: number[]
}

export interface DataPoint {
  attributes: Attributes
  startTime: number
  endTime: number
  value?: number
  count?: number
  sum?: number
  min?: number
  max?: number
  buckets?: HistogramBuckets
}

export interface MetricData {
  name: string
  description: string
  unit: string
  type: 'sum' | 'gauge' | 'histogram'
  isMonotonic: boolean
  aggregationTemporality: AggregationTemporality
  dataPoints: DataPoint[]
}

export interface ScopeMetrics {
  scope: InstrumentationScope
  metrics: MetricData[]
}

export interface ResourceMetrics {
  resource: Resource
  scopeMetrics: ScopeMetrics[]
}

export interface CollectionResult {
  resourceMetrics: ResourceMetrics
  errors?: Error[]
}

export const ExportResultCode = { SUCCESS: 0, FAILED: 1 } as const
export type ExportResultCode = (typeof ExportResultCode)[keyof typeof ExportResultCode]

export interface ExportResult {
  code: ExportResultCode
  error?: Error
}

export interface MetricExporter {
  export(metrics: ResourceMetrics, resultCallback: (result: ExportResult) => void): void
  shutdown(): Promise<void>
  forceFlush?(): Promise<void>
  selectAggregationTemporality?(instrumentType: InstrumentType): AggregationTemporality
}

export interface MetricReader {
  collect(): Promise<CollectionResult>
  forceFlush(): Promise<void>
  shutdown(): Promise<void>
  selectAggregationTemporality?(instrumentType: InstrumentType): AggregationTemporality
}

/* ------------------------------------------------------------------- series */

interface SeriesState {
  attributes: Attributes
  startTime: number
  lastUpdate: number
  sum: number
  count: number
  min: number
  max: number
  buckets: number[]
  observed: boolean
  reported: { sum: number; count: number; min: number; max: number; buckets: number[] } | null
}

export interface InstrumentMetrics {
  records: number
  series: number
  droppedSeries: number
}

function attributeKey(attributes: Attributes): string {
  const entries = Object.entries(attributes)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return JSON.stringify(entries.map(([key, value]) => [key, Array.isArray(value) ? value : [typeof value, value]]))
}

function emptyBuckets(boundaries: number[]): number[] {
  return new Array(boundaries.length + 1).fill(0) as number[]
}

/** A single instrument (one name/unit/type) with its series. */
export class Instrument implements Counter, UpDownCounter, Histogram, ObservableGauge, ObservableCounter {
  readonly type: 'sum' | 'gauge' | 'histogram'
  readonly isMonotonic: boolean
  readonly metrics: InstrumentMetrics = { records: 0, series: 0, droppedSeries: 0 }
  private readonly series = new Map<string, SeriesState>()
  private readonly callbacks: ObservableCallback[] = []
  private readonly boundaries: number[]

  constructor(
    readonly name: string,
    readonly instrumentType: InstrumentType,
    readonly description: string,
    readonly unit: string,
    readonly maxSeries: number,
    boundaries?: number[],
    private readonly now: () => number = Date.now,
  ) {
    this.isMonotonic = instrumentType === InstrumentType.COUNTER || instrumentType === InstrumentType.OBSERVABLE_COUNTER
    this.type =
      instrumentType === InstrumentType.HISTOGRAM
        ? 'histogram'
        : instrumentType === InstrumentType.OBSERVABLE_GAUGE
          ? 'gauge'
          : 'sum'
    this.boundaries = [...(boundaries ?? DEFAULT_HISTOGRAM_BOUNDARIES)].sort((a, b) => a - b)
  }

  private get isObservable(): boolean {
    return this.instrumentType === InstrumentType.OBSERVABLE_GAUGE || this.instrumentType === InstrumentType.OBSERVABLE_COUNTER
  }

  private seriesFor(attributes: Attributes): SeriesState {
    const key = attributeKey(attributes)
    const existing = this.series.get(key)
    if (existing) return existing
    if (this.series.size >= this.maxSeries) {
      this.metrics.droppedSeries++
      const overflowKey = attributeKey({ [OVERFLOW_ATTRIBUTE]: true })
      const overflow = this.series.get(overflowKey)
      if (overflow) return overflow
      const created: SeriesState = {
        attributes: { [OVERFLOW_ATTRIBUTE]: true },
        startTime: this.now(),
        lastUpdate: this.now(),
        sum: 0,
        count: 0,
        min: Number.POSITIVE_INFINITY,
        max: Number.NEGATIVE_INFINITY,
        buckets: emptyBuckets(this.boundaries),
        observed: false,
        reported: null,
      }
      this.series.set(overflowKey, created)
      this.metrics.series = this.series.size
      return created
    }
    const created: SeriesState = {
      attributes: { ...attributes },
      startTime: this.now(),
      lastUpdate: this.now(),
      sum: 0,
      count: 0,
      min: Number.POSITIVE_INFINITY,
      max: Number.NEGATIVE_INFINITY,
      buckets: emptyBuckets(this.boundaries),
      observed: false,
      reported: null,
    }
    this.series.set(key, created)
    this.metrics.series = this.series.size
    return created
  }

  /** Counter/up-down-counter/histogram entry point. */
  add(value: number, attributes: Attributes = {}): void {
    if (!Number.isFinite(value)) return
    this.record(value, attributes)
  }

  record(value: number, attributes: Attributes = {}): void {
    if (!Number.isFinite(value) || this.isObservable) return
    this.metrics.records++
    const series = this.seriesFor(attributes)
    series.lastUpdate = this.now()
    if (this.type === 'histogram') {
      series.count++
      series.sum += value
      series.min = Math.min(series.min, value)
      series.max = Math.max(series.max, value)
      let index = this.boundaries.findIndex((boundary) => value <= boundary)
      if (index < 0) index = this.boundaries.length
      series.buckets[index] = (series.buckets[index] ?? 0) + 1
      return
    }
    series.sum += value
    series.count++
  }

  addCallback(callback: ObservableCallback): void {
    this.callbacks.push(callback)
  }

  removeCallback(callback: ObservableCallback): void {
    const index = this.callbacks.indexOf(callback)
    if (index >= 0) this.callbacks.splice(index, 1)
  }

  get callbackCount(): number {
    return this.callbacks.length
  }

  /** Run observable callbacks; returns the errors they raised. */
  async observe(): Promise<Error[]> {
    if (!this.isObservable) return []
    for (const series of this.series.values()) series.observed = false
    const errors: Error[] = []
    const result: ObservableResult = {
      observe: (value, attributes = {}) => {
        if (!Number.isFinite(value)) return
        const series = this.seriesFor(attributes)
        series.observed = true
        series.lastUpdate = this.now()
        if (this.type === 'gauge') {
          series.sum = value
          series.count = 1
        } else {
          series.sum += value
          series.count++
        }
      },
    }
    if (this.callbacks.length > 0) {
      for (const callback of [...this.callbacks]) {
        try {
          await callback(result)
        } catch (error) {
          errors.push(error as Error)
        }
      }
    }
    for (const [key, series] of this.series) {
      if (!series.observed) this.series.delete(key)
    }
    this.metrics.series = this.series.size
    return errors
  }

  /** Snapshot the series using the requested temporality. */
  collect(temporality: AggregationTemporality): DataPoint[] {
    const now = this.now()
    const points: DataPoint[] = []
    for (const series of this.series.values()) {
      const delta = temporality === AggregationTemporality.DELTA
      const startTime = series.startTime
      if (this.type === 'histogram') {
        const previous = series.reported
        const counts = delta && previous ? series.buckets.map((count, index) => count - (previous.buckets[index] ?? 0)) : series.buckets
        const count = delta && previous ? series.count - previous.count : series.count
        const sum = delta && previous ? series.sum - previous.sum : series.sum
        const min = delta && previous ? (count > 0 ? series.min : Number.POSITIVE_INFINITY) : series.min
        const max = delta && previous ? (count > 0 ? series.max : Number.NEGATIVE_INFINITY) : series.max
        if (count > 0 || !delta) {
          points.push({
            attributes: { ...series.attributes },
            startTime,
            endTime: now,
            count,
            sum,
            ...(count > 0 ? { min, max } : {}),
            buckets: { boundaries: [...this.boundaries], counts: [...counts] },
          })
        }
      } else {
        const previous = series.reported
        const value =
          this.type === 'gauge'
            ? series.sum
            : delta && previous
              ? series.sum - previous.sum
              : series.sum
        points.push({
          attributes: { ...series.attributes },
          startTime,
          endTime: now,
          value,
        })
      }
      series.reported = {
        sum: series.sum,
        count: series.count,
        min: series.min,
        max: series.max,
        buckets: [...series.buckets],
      }
      series.startTime = now
    }
    return points
  }

  toMetricData(temporality: AggregationTemporality): MetricData {
    return {
      name: this.name,
      description: this.description,
      unit: this.unit,
      type: this.type,
      isMonotonic: this.isMonotonic,
      aggregationTemporality: temporality,
      dataPoints: this.collect(temporality),
    }
  }
}

/* --------------------------------------------------------------------- meter */

export class Meter implements ApiMeter {
  readonly instruments: Instrument[] = []

  constructor(
    private readonly provider: MeterProvider,
    readonly instrumentationScope: InstrumentationScope,
  ) {}

  private create(
    name: string,
    instrumentType: InstrumentType,
    options: { description?: string; unit?: string; advice?: { explicitBucketBoundaries?: number[] } } = {},
  ): Instrument {
    const instrument = new Instrument(
      name,
      instrumentType,
      options.description ?? '',
      options.unit ?? '',
      this.provider.maxSeriesPerInstrument,
      options.advice?.explicitBucketBoundaries,
      this.provider.now,
    )
    this.instruments.push(instrument)
    this.provider.metrics.instruments = this.provider.instruments().length
    return instrument
  }

  createCounter(name: string, options: { description?: string; unit?: string } = {}): Counter {
    return this.create(name, InstrumentType.COUNTER, options)
  }

  createUpDownCounter(name: string, options: { description?: string; unit?: string } = {}): UpDownCounter {
    return this.create(name, InstrumentType.UP_DOWN_COUNTER, options)
  }

  createHistogram(
    name: string,
    options: { description?: string; unit?: string; advice?: { explicitBucketBoundaries?: number[] } } = {},
  ): Histogram {
    return this.create(name, InstrumentType.HISTOGRAM, options)
  }

  createObservableGauge(name: string, options: { description?: string; unit?: string } = {}): ObservableGauge {
    return this.create(name, InstrumentType.OBSERVABLE_GAUGE, options)
  }

  createObservableCounter(name: string, options: { description?: string; unit?: string } = {}): ObservableCounter {
    return this.create(name, InstrumentType.OBSERVABLE_COUNTER, options)
  }
}

/* ------------------------------------------------------------------ provider */

export interface MeterProviderConfig {
  resource?: Resource
  readers?: MetricReader[]
  now?: () => number
  /** Series per instrument before overflow aggregation (default `2000`). */
  maxSeriesPerInstrument?: number
}

export interface MeterProviderMetrics {
  meters: number
  instruments: number
  collections: number
  points: number
  forceFlushes: number
  shutdowns: number
}

export class MeterProvider implements ApiMeterProvider {
  readonly resource: Resource
  readonly now: () => number
  readonly maxSeriesPerInstrument: number
  readonly metrics: MeterProviderMetrics = {
    meters: 0,
    instruments: 0,
    collections: 0,
    points: 0,
    forceFlushes: 0,
    shutdowns: 0,
  }
  private readonly meters = new Map<string, Meter>()
  private readonly readers: MetricReader[] = []
  private shutdownState = false

  constructor(config: MeterProviderConfig = {}) {
    this.resource = config.resource ?? Resource.empty()
    this.now = config.now ?? Date.now
    this.maxSeriesPerInstrument = config.maxSeriesPerInstrument ?? 2000
    for (const reader of config.readers ?? []) this.addMetricReader(reader)
  }

  getMeter(name: string, version?: string, options?: { schemaUrl?: string; attributes?: Attributes }): Meter {
    const key = `${name}@${version ?? ''}#${options?.schemaUrl ?? ''}`
    const cached = this.meters.get(key)
    if (cached) return cached
    const meter = new Meter(this, {
      name,
      ...(version ? { version } : {}),
      ...(options?.schemaUrl ? { schemaUrl: options.schemaUrl } : {}),
      ...(options?.attributes ? { attributes: options.attributes } : {}),
    })
    this.meters.set(key, meter)
    this.metrics.meters = this.meters.size
    return meter
  }

  instruments(): Instrument[] {
    return [...this.meters.values()].flatMap((meter) => meter.instruments)
  }

  addMetricReader(reader: MetricReader): void {
    this.readers.push(reader)
    const target = reader as MetricReader & { setProvider?: (provider: MeterProvider) => void }
    target.setProvider?.(this)
  }

  getMetricReaders(): MetricReader[] {
    return [...this.readers]
  }

  /** Collect every instrument once, using the temporality chosen per reader. */
  async collectFor(reader?: MetricReader): Promise<CollectionResult> {
    const errors: Error[] = []
    const scopeMetrics: ScopeMetrics[] = []
    for (const meter of this.meters.values()) {
      const metrics: MetricData[] = []
      for (const instrument of meter.instruments) {
        const callbackErrors = await instrument.observe()
        errors.push(...callbackErrors)
        const temporality =
          reader?.selectAggregationTemporality?.(instrument.instrumentType) ??
          (instrument.type === 'gauge' ? AggregationTemporality.CUMULATIVE : AggregationTemporality.CUMULATIVE)
        const metric = instrument.toMetricData(temporality)
        metrics.push(metric)
        this.metrics.points += metric.dataPoints.length
      }
      scopeMetrics.push({ scope: meter.instrumentationScope, metrics })
    }
    this.metrics.collections++
    return {
      resourceMetrics: { resource: this.resource, scopeMetrics },
      ...(errors.length > 0 ? { errors } : {}),
    }
  }

  async forceFlush(): Promise<void> {
    this.metrics.forceFlushes++
    await Promise.allSettled(this.readers.map((reader) => reader.forceFlush()))
  }

  async shutdown(): Promise<void> {
    this.shutdownState = true
    this.metrics.shutdowns++
    await Promise.allSettled(this.readers.map((reader) => reader.shutdown()))
  }

  get isShutdown(): boolean {
    return this.shutdownState
  }
}

/* ------------------------------------------------------------------- readers */

export interface PeriodicReaderOptions {
  /** Export interval in ms (default `60000`). */
  intervalMillis?: number
  /** Export timeout in ms (default `30000`). */
  timeoutMillis?: number
  temporality?: AggregationTemporality
}

/** Collects on a timer and exports through a `MetricExporter`. */
export class PeriodicExportingMetricReader implements MetricReader {
  readonly metrics = { exports: 0, failures: 0, collections: 0, lastError: undefined as string | undefined }
  private provider: MeterProvider | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private stopped = false
  private readonly options: Required<PeriodicReaderOptions>

  constructor(
    readonly exporter: MetricExporter,
    options: PeriodicReaderOptions = {},
  ) {
    this.options = {
      intervalMillis: options.intervalMillis ?? 60_000,
      timeoutMillis: options.timeoutMillis ?? 30_000,
      temporality: options.temporality ?? AggregationTemporality.CUMULATIVE,
    }
  }

  setProvider(provider: MeterProvider): void {
    this.provider = provider
    if (this.timer === null && !this.stopped) {
      this.timer = setInterval(() => void this.collectAndExport(), this.options.intervalMillis)
      this.timer.unref?.()
    }
  }

  selectAggregationTemporality(instrumentType: InstrumentType): AggregationTemporality {
    const selected = this.exporter.selectAggregationTemporality?.(instrumentType)
    return selected ?? this.options.temporality
  }

  async collect(): Promise<CollectionResult> {
    if (!this.provider) throw new Error('reader is not attached to a MeterProvider')
    this.metrics.collections++
    return this.provider.collectFor(this)
  }

  async collectAndExport(): Promise<void> {
    if (this.stopped) return
    try {
      const result = await this.collect()
      await this.export(result.resourceMetrics)
    } catch (error) {
      this.metrics.failures++
      this.metrics.lastError = (error as Error).message
    }
  }

  private export(resourceMetrics: ResourceMetrics): Promise<void> {
    return new Promise<void>((resolve) => {
      let settled = false
      const finish = (result: ExportResult) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (result.code === ExportResultCode.SUCCESS) this.metrics.exports++
        else {
          this.metrics.failures++
          this.metrics.lastError = result.error?.message ?? 'export failed'
        }
        resolve()
      }
      const timer = setTimeout(
        () => finish({ code: ExportResultCode.FAILED, error: new Error('export timeout') }),
        this.options.timeoutMillis,
      )
      timer.unref?.()
      try {
        this.exporter.export(resourceMetrics, finish)
      } catch (error) {
        finish({ code: ExportResultCode.FAILED, error: error as Error })
      }
    })
  }

  async forceFlush(): Promise<void> {
    await this.collectAndExport()
    await this.exporter.forceFlush?.()
  }

  async shutdown(): Promise<void> {
    this.stopped = true
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    await this.collectAndExport()
    await this.exporter.shutdown()
  }
}

/* ----------------------------------------------------------------- exporters */

export class InMemoryMetricExporter implements MetricExporter {
  private collected: ResourceMetrics[] = []
  private stopped = false
  readonly metrics = { exports: 0, failures: 0 }

  constructor(readonly temporality: AggregationTemporality = AggregationTemporality.CUMULATIVE) {}

  selectAggregationTemporality(): AggregationTemporality {
    return this.temporality
  }

  export(resourceMetrics: ResourceMetrics, resultCallback: (result: ExportResult) => void): void {
    if (this.stopped) {
      this.metrics.failures++
      resultCallback({ code: ExportResultCode.FAILED, error: new Error('exporter is shut down') })
      return
    }
    this.collected.push(resourceMetrics)
    this.metrics.exports++
    resultCallback({ code: ExportResultCode.SUCCESS })
  }

  getMetrics(): ResourceMetrics[] {
    return [...this.collected]
  }

  reset(): void {
    this.collected = []
  }

  async shutdown(): Promise<void> {
    this.stopped = true
  }

  async forceFlush(): Promise<void> {}
}

export class ConsoleMetricExporter implements MetricExporter {
  constructor(
    private readonly stream: { write(chunk: string): unknown } = { write: (chunk) => process.stdout.write(chunk) },
  ) {}

  export(resourceMetrics: ResourceMetrics, resultCallback: (result: ExportResult) => void): void {
    try {
      for (const scope of resourceMetrics.scopeMetrics) {
        for (const metric of scope.metrics) {
          this.stream.write(
            `${JSON.stringify({
              scope: scope.scope.name,
              name: metric.name,
              type: metric.type,
              unit: metric.unit,
              temporality: metric.aggregationTemporality,
              points: metric.dataPoints,
              resource: resourceMetrics.resource.getAttributes(),
            })}\n`,
          )
        }
      }
      resultCallback({ code: ExportResultCode.SUCCESS })
    } catch (error) {
      resultCallback({ code: ExportResultCode.FAILED, error: error as Error })
    }
  }

  async shutdown(): Promise<void> {}
  async forceFlush(): Promise<void> {}
}

/** Find a metric by name in a collection result. */
export function findMetric(result: CollectionResult, name: string): MetricData | undefined {
  for (const scope of result.resourceMetrics.scopeMetrics) {
    const found = scope.metrics.find((metric) => metric.name === name)
    if (found) return found
  }
  return undefined
}

/** Flatten attributes of a data point into a stable string key. */
export function dataPointKey(point: DataPoint): string {
  return attributeKey(point.attributes)
}

export type { Attributes, AttributeValue }
