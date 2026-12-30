// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { register, unregister } from '@zyraxon-ai/own-otel-context'
import { context, getSpan, SpanKind, SpanStatusCode } from '@zyraxon-ai/own-otel-api'
import { InMemoryLogRecordExporter } from '@zyraxon-ai/own-otel-sdk-logs'
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
  findMetric,
} from '@zyraxon-ai/own-otel-sdk-metrics'
import { InMemorySpanExporter } from '@zyraxon-ai/own-otel-sdk-trace'
import {
  counted,
  createTelemetry,
  currentSpan,
  getDefaultTelemetry,
  instrumentService,
  layer,
  mergeLayers,
  provide,
  runEffect,
  setDefaultTelemetry,
  spanEffect,
  telemetryLayer,
  timed,
  withSpan,
  withSpanSync,
} from '../src/index.ts'

beforeEach(() => {
  register()
})

afterEach(() => {
  setDefaultTelemetry(null)
  unregister()
})

function telemetry() {
  const spans = new InMemorySpanExporter()
  const metrics = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE)
  const logs = new InMemoryLogRecordExporter()
  const created = createTelemetry({
    serviceName: 'effect-test',
    serviceVersion: '2.0.0',
    spanExporter: spans,
    logExporter: logs,
    metricExporter: metrics,
    metricIntervalMillis: 100_000,
  })
  setDefaultTelemetry(created)
  return { ...created, spans, metrics, logs }
}

describe('createTelemetry', () => {
  test('builds tracer, meter and logger with service resource', async () => {
    const t = telemetry()
    expect(t.resource.getAttributes()['service.name']).toBe('effect-test')
    expect(t.resource.getAttributes()['service.version']).toBe('2.0.0')
    expect(t.provider.getTracer('effect-test', '2.0.0')).toBe(t.tracer)
    t.logger.emit({ body: 'hello' })
    expect(t.logs.getFinishedLogRecords()).toHaveLength(1)
    t.meter.createCounter('c').add(1)
    await t.meterProvider.forceFlush()
    expect(t.metrics.getMetrics().length).toBe(1)
    await t.shutdown()
  })
})

describe('withSpan', () => {
  test('records success, attributes and nesting', async () => {
    const t = telemetry()
    const result = await withSpan(
      'outer',
      async () => {
        expect(currentSpan()).toBeDefined()
        const inner = await withSpan('inner', async () => 21, { kind: SpanKind.CLIENT, attributes: { depth: 2 } })
        return inner * 2
      },
      { attributes: { user: 'u1' } },
    )
    expect(result).toBe(42)
    const finished = t.spans.getFinishedSpans()
    expect(finished.map((span) => span.name)).toEqual(['inner', 'outer'])
    const outer = finished[1]!
    const inner = finished[0]!
    expect(inner.parentSpanContext?.spanId).toBe(outer.spanContext.spanId)
    expect(inner.attributes.depth).toBe(2)
    expect(outer.attributes.user).toBe('u1')
    expect(outer.status.code).toBe(SpanStatusCode.OK)
    expect(getSpan(context.active())).toBeUndefined()
  })

  test('records exceptions and rethrows', async () => {
    const t = telemetry()
    await expect(
      withSpan('failing', async () => {
        throw new RangeError('nope')
      }),
    ).rejects.toThrow('nope')
    const [span] = t.spans.getFinishedSpans()
    expect(span!.status).toEqual({ code: SpanStatusCode.ERROR, message: 'nope' })
    expect(span!.events[0]!.name).toBe('exception')
    expect(span!.events[0]!.attributes['exception.type']).toBe('RangeError')
  })

  test('can skip exception recording', async () => {
    const t = telemetry()
    await expect(
      withSpan('quiet', () => {
        throw new Error('x')
      }, { recordException: false }),
    ).rejects.toThrow('x')
    const [span] = t.spans.getFinishedSpans()
    expect(span!.events).toHaveLength(0)
    expect(span!.status.code).toBe(SpanStatusCode.ERROR)
  })

  test('withSpanSync runs synchronously', () => {
    const t = telemetry()
    expect(withSpanSync('sync', (span) => {
      span.setAttribute('ok', true)
      return 'done'
    })).toBe('done')
    expect(t.spans.getFinishedSpans()[0]!.attributes.ok).toBe(true)
  })

  test('spanEffect and runEffect compose', async () => {
    telemetry()
    const effect = spanEffect('effect-work', async () => 'value')
    expect(effect._tag).toBe('Effect')
    expect(await runEffect(effect)).toBe('value')
    expect(await runEffect(7)).toBe(7)
  })
})

describe('metrics bridges', () => {
  test('timed records durations for success and failure', async () => {
    const exporter = new InMemoryMetricExporter()
    const meterProvider = new MeterProvider({ readers: [new PeriodicExportingMetricReader(exporter, { intervalMillis: 100_000 })] })
    const meter = meterProvider.getMeter('timed')
    const spans = new InMemorySpanExporter()
    const t = createTelemetry({ serviceName: 'timed', spanExporter: spans })
    setDefaultTelemetry(t)

    await timed('load', async () => 1, { meter, attributes: { job: 'a' } })
    await expect(
      timed('load', async () => {
        throw new Error('boom')
      }, { meter }),
    ).rejects.toThrow('boom')

    const reader = meterProvider.getMetricReaders()[0] as PeriodicExportingMetricReader
    const result = await reader.collect()
    const metric = findMetric(result, 'load.duration')!
    expect(metric.type).toBe('histogram')
    expect(metric.dataPoints).toHaveLength(2)
    expect(metric.dataPoints.map((point) => point.attributes.outcome).sort()).toEqual(['error', 'success'])
    expect(spans.getFinishedSpans()).toHaveLength(2)
    await meterProvider.shutdown()
  })

  test('counted increments success and error counters', async () => {
    const exporter = new InMemoryMetricExporter()
    const meterProvider = new MeterProvider({ readers: [new PeriodicExportingMetricReader(exporter, { intervalMillis: 100_000 })] })
    const meter = meterProvider.getMeter('counted')
    expect(await counted('work', async () => 'ok', { meter })).toBe('ok')
    await expect(
      counted('work', async () => {
        throw new Error('bad')
      }, { meter }),
    ).rejects.toThrow('bad')
    const reader = meterProvider.getMetricReaders()[0] as PeriodicExportingMetricReader
    const metric = findMetric(await reader.collect(), 'work.calls')!
    expect(metric.dataPoints).toHaveLength(2)
    expect(metric.dataPoints.every((point) => point.value === 1)).toBe(true)
    await meterProvider.shutdown()
  })

  test('instrumentService wraps async methods', async () => {
    const exporter = new InMemoryMetricExporter()
    const meterProvider = new MeterProvider({ readers: [new PeriodicExportingMetricReader(exporter, { intervalMillis: 100_000 })] })
    const meter = meterProvider.getMeter('instrument')
    const spans = new InMemorySpanExporter()
    const t = createTelemetry({ serviceName: 'instrument', spanExporter: spans })
    setDefaultTelemetry(t)

    class Repo {
      readonly value = 7
      async find(id: number) {
        return `item-${id}`
      }
      async fail() {
        throw new Error('db down')
      }
      label() {
        return 'sync'
      }
    }
    const repo = instrumentService(new Repo(), { meter, prefix: 'Repo' })
    expect(repo.value).toBe(7)
    expect(repo.label()).toBe('sync')
    expect(await repo.find(3)).toBe('item-3')
    await expect(repo.fail()).rejects.toThrow('db down')
    expect(spans.getFinishedSpans().map((span) => span.name).sort()).toEqual(['Repo.fail', 'Repo.find', 'Repo.label'])
    expect(spans.getFinishedSpans().find((span) => span.name === 'Repo.fail')!.status.code).toBe(SpanStatusCode.ERROR)

    const reader = meterProvider.getMetricReaders()[0] as PeriodicExportingMetricReader
    const metric = findMetric(await reader.collect(), 'Repo.find.calls')!
    expect(metric.dataPoints[0]!.value).toBe(1)
    await meterProvider.shutdown()
  })
})

describe('layers', () => {
  test('provide builds a layer', async () => {
    const doubled = layer('doubled', () => 21)
    expect(await provide(doubled, (value) => value * 2)).toBe(42)
    const asyncLayer = layer('async', async () => 'later')
    expect(await provide(asyncLayer, (value) => value)).toBe('later')
  })

  test('mergeLayers composes named layers', async () => {
    const merged = mergeLayers({ a: layer('a', () => 1), b: layer('b', async () => 2) })
    expect(merged.name).toBe('merge(a,b)')
    expect(await merged.build()).toEqual({ a: 1, b: 2 })
  })

  test('telemetryLayer installs default telemetry', async () => {
    const spans = new InMemorySpanExporter()
    const telemetry = await telemetryLayer({ serviceName: 'layered', spanExporter: spans }).build()
    expect(getDefaultTelemetry()).toBe(telemetry)
    await withSpan('through-layer', async () => 1)
    expect(spans.getFinishedSpans()).toHaveLength(1)
    setDefaultTelemetry(null)
    const notInstalled = await telemetryLayer({ serviceName: 'quiet', install: false }).build()
    expect(getDefaultTelemetry()).toBeNull()
    await notInstalled.shutdown()
    await telemetry.shutdown()
  })
})
