// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { Resource } from '@zyraxon-ai/own-otel-resources'
import {
  AggregationTemporality,
  ConsoleMetricExporter,
  dataPointKey,
  ExportResultCode,
  findMetric,
  InMemoryMetricExporter,
  Instrument,
  InstrumentType,
  MeterProvider,
  OVERFLOW_ATTRIBUTE,
  PeriodicExportingMetricReader,
  type MetricExporter,
} from '../src/index.ts'

const resource = Resource.fromAttributes({ 'service.name': 'metrics-test' })

function setup(config: ConstructorParameters<typeof MeterProvider>[0] = {}) {
  let now = 1000
  const provider = new MeterProvider({ resource, now: () => now, ...config })
  return {
    provider,
    meter: provider.getMeter('svc', '1.0.0'),
    advance: (millis: number) => {
      now += millis
    },
  }
}

describe('counters', () => {
  test('aggregates cumulative sums per attribute set', async () => {
    const { provider, meter } = setup()
    const counter = meter.createCounter('http.requests', { description: 'requests', unit: '1' })
    counter.add(2, { route: '/a' })
    counter.add(3, { route: '/a' })
    counter.add(1, { route: '/b' })
    counter.add(Number.NaN)
    const result = await provider.collectFor()
    const metric = findMetric(result, 'http.requests')!
    expect(metric.type).toBe('sum')
    expect(metric.isMonotonic).toBe(true)
    expect(metric.unit).toBe('1')
    expect(metric.description).toBe('requests')
    expect(metric.aggregationTemporality).toBe(AggregationTemporality.CUMULATIVE)
    expect(metric.dataPoints).toHaveLength(2)
    const a = metric.dataPoints.find((point) => point.attributes.route === '/a')!
    expect(a.value).toBe(5)
    expect(a.startTime).toBe(1000)
    expect(a.endTime).toBe(1000)
  })

  test('delta temporality reports the change since the last collection', async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.DELTA)
    const reader = new PeriodicExportingMetricReader(exporter, { intervalMillis: 100_000 })
    const { provider, meter } = setup({ readers: [reader] })
    const counter = meter.createCounter('jobs')
    counter.add(2)
    const first = await reader.collect()
    expect(findMetric(first, 'jobs')!.dataPoints[0]!.value).toBe(2)
    counter.add(5)
    const second = await reader.collect()
    expect(findMetric(second, 'jobs')!.dataPoints[0]!.value).toBe(5)
    const third = await reader.collect()
    expect(findMetric(third, 'jobs')!.dataPoints[0]!.value).toBe(0)
    expect(findMetric(third, 'jobs')!.aggregationTemporality).toBe(AggregationTemporality.DELTA)
    await provider.shutdown()
  })

  test('up/down counters accept negative deltas', async () => {
    const { provider, meter } = setup()
    const gauge = meter.createUpDownCounter('queue.depth')
    gauge.add(10)
    gauge.add(-4)
    const metric = findMetric(await provider.collectFor(), 'queue.depth')!
    expect(metric.isMonotonic).toBe(false)
    expect(metric.dataPoints[0]!.value).toBe(6)
  })
})

describe('histograms', () => {
  test('buckets values and tracks count/sum/min/max', async () => {
    const { provider, meter } = setup()
    const histogram = meter.createHistogram('request.duration', { unit: 'ms' })
    for (const value of [3, 7, 12, 120, 99_999]) histogram.record(value)
    const metric = findMetric(await provider.collectFor(), 'request.duration')!
    expect(metric.type).toBe('histogram')
    const point = metric.dataPoints[0]!
    expect(point.count).toBe(5)
    expect(point.sum).toBe(100_141)
    expect(point.min).toBe(3)
    expect(point.max).toBe(99_999)
    const boundaries = point.buckets!.boundaries
    const counts = point.buckets!.counts
    expect(counts).toHaveLength(boundaries.length + 1)
    expect(counts.reduce((total, count) => total + count, 0)).toBe(5)
    expect(counts.at(-1)).toBe(1)
    expect(boundaries[0]).toBe(0)
  })

  test('honours custom boundaries', async () => {
    const { provider, meter } = setup()
    const histogram = meter.createHistogram('custom', { advice: { explicitBucketBoundaries: [10, 20] } })
    histogram.record(5)
    histogram.record(15)
    histogram.record(25)
    const point = findMetric(await provider.collectFor(), 'custom')!.dataPoints[0]!
    expect(point.buckets).toEqual({ boundaries: [10, 20], counts: [1, 1, 1] })
  })

  test('delta histograms subtract previous buckets', async () => {
    const exporter = new InMemoryMetricExporter(AggregationTemporality.DELTA)
    const reader = new PeriodicExportingMetricReader(exporter, { intervalMillis: 100_000 })
    const { provider, meter } = setup({ readers: [reader] })
    const histogram = meter.createHistogram('latency', { advice: { explicitBucketBoundaries: [10] } })
    histogram.record(5)
    const first = findMetric(await reader.collect(), 'latency')!.dataPoints[0]!
    expect(first.count).toBe(1)
    histogram.record(5)
    histogram.record(20)
    const second = findMetric(await reader.collect(), 'latency')!.dataPoints[0]!
    expect(second.count).toBe(2)
    expect(second.buckets!.counts).toEqual([1, 1])
    await provider.shutdown()
  })
})

describe('observable instruments', () => {
  test('gauge callbacks produce last-value points', async () => {
    const { provider, meter } = setup()
    const gauge = meter.createObservableGauge('heap.used', { unit: 'By' })
    gauge.addCallback((result) => {
      result.observe(100, { area: 'old' })
      result.observe(250, { area: 'new' })
    })
    const second = (result: { observe(value: number, attributes?: Record<string, unknown>): void }) => result.observe(42)
    gauge.addCallback(second)
    gauge.removeCallback(second)
    const metric = findMetric(await provider.collectFor(), 'heap.used')!
    expect(metric.type).toBe('gauge')
    expect(metric.dataPoints).toHaveLength(2)
    expect(metric.dataPoints.map((point) => point.value).sort()).toEqual([100, 250])
    expect((gauge as unknown as Instrument).callbackCount).toBe(1)
  })

  test('observable counters accumulate and capture callback errors', async () => {
    const { provider, meter } = setup()
    const counter = meter.createObservableCounter('ticks')
    counter.addCallback((result) => {
      result.observe(5)
      throw new Error('callback failed')
    })
    const result = await provider.collectFor()
    expect(findMetric(result, 'ticks')!.dataPoints[0]!.value).toBe(5)
    expect(result.errors?.[0]?.message).toBe('callback failed')
  })

  test('stale observations are removed on the next collection', async () => {
    const { provider, meter } = setup()
    const gauge = meter.createObservableGauge('stale')
    const callback = (result: { observe(value: number): void }) => result.observe(1)
    gauge.addCallback(callback)
    expect(findMetric(await provider.collectFor(), 'stale')!.dataPoints).toHaveLength(1)
    gauge.removeCallback(callback)
    expect(findMetric(await provider.collectFor(), 'stale')!.dataPoints).toHaveLength(0)
  })
})

describe('cardinality', () => {
  test('overflow series aggregates excess attribute sets', async () => {
    const { provider, meter } = setup({ maxSeriesPerInstrument: 2 })
    const counter = meter.createCounter('series')
    for (let i = 0; i < 5; i++) counter.add(1, { user: `u${i}` })
    const metric = findMetric(await provider.collectFor(), 'series')!
    expect(metric.dataPoints).toHaveLength(3)
    const overflow = metric.dataPoints.find((point) => point.attributes[OVERFLOW_ATTRIBUTE] === true)!
    expect(overflow.value).toBe(3)
    expect(provider.metrics.points).toBeGreaterThan(0)
  })
})

describe('readers and exporters', () => {
  test('periodic reader exports on interval and flushes on shutdown', async () => {
    const exporter = new InMemoryMetricExporter()
    const reader = new PeriodicExportingMetricReader(exporter, { intervalMillis: 10 })
    const { provider, meter } = setup({ readers: [reader] })
    meter.createCounter('timer.counter').add(1)
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(exporter.getMetrics().length).toBeGreaterThan(0)
    expect(reader.metrics.exports).toBeGreaterThan(0)
    await provider.forceFlush()
    expect(reader.metrics.exports).toBeGreaterThan(1)
    await provider.shutdown()
    expect(provider.isShutdown).toBe(true)
    expect(provider.metrics.shutdowns).toBe(1)
  })

  test('reader failures and timeouts are counted', async () => {
    const failing: MetricExporter = {
      export: (_metrics, callback) => callback({ code: ExportResultCode.FAILED, error: new Error('offline') }),
      shutdown: async () => {},
    }
    const reader = new PeriodicExportingMetricReader(failing, { intervalMillis: 100_000 })
    const { provider, meter } = setup({ readers: [reader] })
    meter.createCounter('fail').add(1)
    await reader.collectAndExport()
    expect(reader.metrics.failures).toBe(1)
    expect(reader.metrics.lastError).toBe('offline')

    const slow: MetricExporter = { export: () => {}, shutdown: async () => {} }
    const slowReader = new PeriodicExportingMetricReader(slow, { intervalMillis: 100_000, timeoutMillis: 5 })
    const second = setup({ readers: [slowReader] })
    second.meter.createCounter('slow').add(1)
    await slowReader.collectAndExport()
    expect(slowReader.metrics.lastError).toBe('export timeout')
    await provider.shutdown()
    await second.provider.shutdown()
  })

  test('reader requires a provider', async () => {
    const reader = new PeriodicExportingMetricReader(new InMemoryMetricExporter())
    await expect(reader.collect()).rejects.toThrow('not attached')
  })

  test('in-memory exporter refuses metrics after shutdown', async () => {
    const exporter = new InMemoryMetricExporter()
    await exporter.shutdown()
    const results: number[] = []
    exporter.export({ resource, scopeMetrics: [] }, (result) => void results.push(result.code))
    expect(results).toEqual([ExportResultCode.FAILED])
    exporter.reset()
    expect(exporter.getMetrics()).toEqual([])
  })

  test('console exporter writes one line per metric', async () => {
    const chunks: string[] = []
    const exporter = new ConsoleMetricExporter({ write: (chunk) => void chunks.push(chunk) })
    const reader = new PeriodicExportingMetricReader(exporter, { intervalMillis: 100_000 })
    const { provider, meter } = setup({ readers: [reader] })
    meter.createCounter('printed', { unit: '1' }).add(3)
    await reader.forceFlush()
    const payload = JSON.parse(chunks[0]!)
    expect(payload).toMatchObject({ name: 'printed', scope: 'svc', type: 'sum', unit: '1' })
    expect(payload.points[0].value).toBe(3)
    expect(payload.resource['service.name']).toBe('metrics-test')
    await provider.shutdown()
  })
})

describe('helpers', () => {
  test('findMetric and dataPointKey', async () => {
    const { provider, meter } = setup()
    meter.createCounter('one').add(1, { b: 2, a: 1 })
    const result = await provider.collectFor()
    expect(findMetric(result, 'missing')).toBeUndefined()
    const point = findMetric(result, 'one')!.dataPoints[0]!
    expect(dataPointKey(point)).toBe(dataPointKey({ ...point, attributes: { a: 1, b: 2 } }))
    expect(dataPointKey(point)).not.toBe(dataPointKey({ ...point, attributes: { a: '1', b: 2 } }))
  })

  test('instrument metrics and provider bookkeeping', async () => {
    const { provider, meter } = setup()
    const counter = meter.createCounter('counted') as unknown as Instrument
    counter.add(1)
    counter.add(2, { a: 1 })
    expect(counter.metrics.records).toBe(2)
    expect(counter.metrics.series).toBe(2)
    expect(provider.getMeter('svc', '1.0.0')).toBe(meter)
    expect(provider.metrics.meters).toBe(1)
    expect(provider.instruments()).toHaveLength(1)
    expect(provider.getMetricReaders()).toEqual([])
    expect(provider.metrics.collections).toBe(0)
    expect(InstrumentType.COUNTER).toBe('counter')
  })
})
