// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { Resource } from '@zyraxon-ai/own-otel-resources'
import {
  createOTLPLogExporter,
  createOTLPMetricExporter,
  createOTLPTraceExporter,
  DEFAULT_ENDPOINTS,
  encodeAttributes,
  encodeLogsRequest,
  encodeMetricsRequest,
  encodeTraceRequest,
  ExportResultCode,
  OTLPExporter,
  parseHeaders,
  parseRetryAfter,
  resolveEndpoint,
  toUnixNano,
  type LogRecordLike,
  type MetricScopeLike,
  type SpanLike,
} from '../src/index.ts'

const resource = Resource.fromAttributes({ 'service.name': 'otlp-test' })

const span: SpanLike = {
  name: 'GET /users',
  kind: 2,
  spanContext: {
    traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
    spanId: '00f067aa0ba902b7',
    traceFlags: 1,
    traceState: { serialize: () => 'vendor=1' },
  },
  parentSpanContext: { traceId: '4bf92f3577b34da6a3ce929d0e0e4736', spanId: 'a1a2a3a4a5a6a7a8' },
  startTime: 1_700_000_000_000,
  endTime: 1_700_000_000_123,
  attributes: {
    'http.method': 'GET',
    'http.status_code': 200,
    'http.ratio': 0.5,
    cached: false,
    tags: ['a', 'b'],
    nothing: null,
  },
  events: [{ name: 'cache.miss', time: 1_700_000_000_050, attributes: { key: 'user:1' } }],
  links: [
    {
      context: { traceId: 'c'.repeat(32), spanId: 'd'.repeat(16) },
      attributes: { linked: true },
    },
  ],
  status: { code: 2, message: 'boom' },
  droppedAttributesCount: 1,
  droppedEventsCount: 0,
  droppedLinksCount: 0,
  instrumentationScope: { name: 'svc', version: '1.0.0' },
}

const logRecord: LogRecordLike = {
  timestamp: 1_700_000_000_000,
  observedTimestamp: 1_700_000_000_005,
  severityNumber: 17,
  severityText: 'ERROR',
  body: 'request failed',
  attributes: { route: '/users' },
  traceId: 'a'.repeat(32),
  spanId: 'b'.repeat(16),
  eventName: 'exception',
  exception: { type: 'TypeError', message: 'bad', stacktrace: 'stack', code: 'E1' },
  instrumentationScope: { name: 'svc' },
}

const metricScopes: MetricScopeLike[] = [
  {
    scope: { name: 'svc', version: '1.0.0' },
    metrics: [
      {
        name: 'http.requests',
        description: 'requests',
        unit: '1',
        type: 'sum',
        isMonotonic: true,
        aggregationTemporality: 2,
        dataPoints: [{ attributes: { route: '/a' }, startTime: 1000, endTime: 2000, value: 7 }],
      },
      {
        name: 'queue.depth',
        description: '',
        unit: '',
        type: 'gauge',
        isMonotonic: false,
        aggregationTemporality: 2,
        dataPoints: [{ attributes: {}, startTime: 1000, endTime: 2000, value: 3 }],
      },
      {
        name: 'latency',
        description: 'latency',
        unit: 'ms',
        type: 'histogram',
        isMonotonic: false,
        aggregationTemporality: 2,
        dataPoints: [
          {
            attributes: {},
            startTime: 1000,
            endTime: 2000,
            count: 3,
            sum: 42,
            min: 5,
            max: 20,
            buckets: { boundaries: [10, 20], counts: [1, 1, 1] },
          },
        ],
      },
    ],
  },
]

let server: ReturnType<typeof Bun.serve> | null = null

afterEach(() => {
  server?.stop(true)
  server = null
})

function startServer(handler: (request: Request) => Response | Promise<Response>) {
  server = Bun.serve({ port: 0, fetch: handler })
  return `http://localhost:${server.port}`
}

describe('encoding', () => {
  test('encodes attribute value types', () => {
    expect(
      encodeAttributes({
        s: 'x',
        i: 3,
        d: 1.5,
        b: true,
        arr: ['a', 1],
        nested: { k: 'v' },
        skip: null,
        nan: Number.NaN,
      }),
    ).toEqual([
      { key: 's', value: { stringValue: 'x' } },
      { key: 'i', value: { intValue: '3' } },
      { key: 'd', value: { doubleValue: 1.5 } },
      { key: 'b', value: { boolValue: true } },
      { key: 'arr', value: { arrayValue: { values: [{ stringValue: 'a' }, { intValue: '1' }] } } },
      { key: 'nested', value: { kvlistValue: { values: [{ key: 'k', value: { stringValue: 'v' } }] } } },
    ])
    expect(encodeAttributes(undefined)).toEqual([])
  })

  test('encodes trace requests with base64 ids and nanos', () => {
    const request = encodeTraceRequest([span], resource)
    const [resourceSpan] = request.resourceSpans
    expect(resourceSpan!.resource.attributes).toEqual([
      { key: 'service.name', value: { stringValue: 'otlp-test' } },
    ])
    const scopeSpan = resourceSpan!.scopeSpans[0]!
    expect(scopeSpan.scope).toEqual({ name: 'svc', version: '1.0.0' })
    const encoded = scopeSpan.spans[0]!
    expect(encoded.traceId).toBe(Buffer.from(span.spanContext.traceId, 'hex').toString('base64'))
    expect(encoded.spanId).toBe(Buffer.from(span.spanContext.spanId, 'hex').toString('base64'))
    expect(encoded.parentSpanId).toBe(Buffer.from('a1a2a3a4a5a6a7a8', 'hex').toString('base64'))
    expect(encoded.startTimeUnixNano).toBe('1700000000000000000')
    expect(encoded.endTimeUnixNano).toBe('1700000000123000000')
    expect(encoded.kind).toBe(2)
    expect(encoded.status).toEqual({ code: 2, message: 'boom' })
    expect(encoded.droppedAttributesCount).toBe(1)
    expect(encoded.traceState).toBe('vendor=1')
    const events = encoded.events as Array<Record<string, unknown>>
    expect(events[0]!.name).toBe('cache.miss')
    const links = encoded.links as Array<Record<string, unknown>>
    expect(links[0]!.traceId).toBe(Buffer.from('c'.repeat(32), 'hex').toString('base64'))
    expect(toUnixNano(1000)).toBe('1000000000')
  })

  test('groups spans by scope and omits empty optional fields', () => {
    const second = { ...span, instrumentationScope: { name: 'other' }, status: { code: 0 }, parentSpanContext: undefined }
    const request = encodeTraceRequest([span, second], resource)
    const scopeSpans = request.resourceSpans[0]!.scopeSpans
    expect(scopeSpans).toHaveLength(2)
    const minimal = scopeSpans[1]!.spans[0]!
    expect(minimal.parentSpanId).toBeUndefined()
    expect(minimal.status).toEqual({ code: 0 })
  })

  test('encodes log records with exception attributes', () => {
    const request = encodeLogsRequest([logRecord], resource)
    const encoded = request.resourceLogs[0]!.scopeLogs[0]!.logRecords[0]!
    expect(encoded.severityNumber).toBe(17)
    expect(encoded.severityText).toBe('ERROR')
    expect(encoded.body).toEqual({ stringValue: 'request failed' })
    expect(encoded.traceId).toBe(Buffer.from('a'.repeat(32), 'hex').toString('base64'))
    const attributes = encoded.attributes as Array<{ key: string }>
    expect(attributes.map((attribute) => attribute.key)).toContain('exception.type')
    expect(attributes.map((attribute) => attribute.key)).toContain('route')
    expect(encoded.eventName).toBe('exception')
  })

  test('encodes structured log bodies', () => {
    const request = encodeLogsRequest(
      [{ ...logRecord, body: { message: 'x', count: 2 }, exception: undefined }],
      resource,
    )
    const encoded = request.resourceLogs[0]!.scopeLogs[0]!.logRecords[0]!
    expect(encoded.body).toEqual({
      kvlistValue: {
        values: [
          { key: 'message', value: { stringValue: 'x' } },
          { key: 'count', value: { intValue: '2' } },
        ],
      },
    })
  })

  test('encodes sum, gauge and histogram metrics', () => {
    const request = encodeMetricsRequest(metricScopes, resource)
    const metrics = request.resourceMetrics[0]!.scopeMetrics[0]!.metrics
    expect(metrics[0]!.sum).toEqual({
      aggregationTemporality: 2,
      isMonotonic: true,
      dataPoints: [
        {
          attributes: [{ key: 'route', value: { stringValue: '/a' } }],
          startTimeUnixNano: '1000000000',
          timeUnixNano: '2000000000',
          asDouble: 7,
        },
      ],
    })
    expect(metrics[1]!.gauge).toBeDefined()
    expect(metrics[2]!.histogram).toEqual({
      aggregationTemporality: 2,
      dataPoints: [
        {
          attributes: [],
          startTimeUnixNano: '1000000000',
          timeUnixNano: '2000000000',
          count: '3',
          sum: 42,
          min: 5,
          max: 20,
          bucketCounts: ['1', '1', '1'],
          explicitBounds: [10, 20],
        },
      ],
    })
  })
})

describe('configuration', () => {
  test('resolves endpoints from the environment', () => {
    expect(resolveEndpoint('traces', {})).toBe(DEFAULT_ENDPOINTS.traces)
    expect(resolveEndpoint('logs', { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318/' })).toBe(
      'http://collector:4318/v1/logs',
    )
    expect(resolveEndpoint('metrics', { OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: 'http://custom/v1/metrics' })).toBe(
      'http://custom/v1/metrics',
    )
  })

  test('parses headers and retry-after', () => {
    expect(parseHeaders('api-key=abc,tenant=a%20b,bad,=x')).toEqual({ 'api-key': 'abc', tenant: 'a b' })
    expect(parseHeaders(undefined)).toEqual({})
    expect(parseRetryAfter('2')).toBe(2000)
    expect(parseRetryAfter(null)).toBeNull()
    expect(parseRetryAfter('not a date')).toBeNull()
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4000)).toBe(6000)
  })
})

describe('OTLPExporter', () => {
  test('posts json payloads with headers and counts bytes', async () => {
    const requests: Array<{ headers: Headers; body: unknown; url: string }> = []
    const url = startServer(async (request) => {
      requests.push({ headers: request.headers, body: await request.json(), url: request.url })
      return new Response('{}', { status: 200 })
    })
    const exporter = new OTLPExporter({ url, headers: { 'x-api-key': 'secret' }, env: {} })
    const result = await exporter.send({ resourceSpans: [] })
    expect(result.code).toBe(ExportResultCode.SUCCESS)
    expect(requests).toHaveLength(1)
    expect(requests[0]!.url).toBe(`${url}/`)
    expect(requests[0]!.headers.get('content-type')).toBe('application/json')
    expect(requests[0]!.headers.get('x-api-key')).toBe('secret')
    expect(requests[0]!.body).toEqual({ resourceSpans: [] })
    expect(exporter.metrics.successes).toBe(1)
    expect(exporter.metrics.bytes).toBeGreaterThan(0)
    expect(exporter.metrics.lastStatus).toBe(200)
  })

  test('retries 5xx and 429 responses before succeeding', async () => {
    let attempts = 0
    const url = startServer(() => {
      attempts++
      if (attempts === 1) return new Response('busy', { status: 503 })
      if (attempts === 2) return new Response('slow down', { status: 429, headers: { 'retry-after': '0' } })
      return new Response('{}', { status: 200 })
    })
    const delays: number[] = []
    const exporter = new OTLPExporter({
      url,
      env: {},
      retry: { maxAttempts: 4, initialDelayMillis: 10, jitter: 0 },
      sleep: async (millis) => void delays.push(millis),
    })
    const result = await exporter.send({ ok: true })
    expect(result.code).toBe(ExportResultCode.SUCCESS)
    expect(attempts).toBe(3)
    expect(exporter.metrics.retries).toBe(2)
    expect(delays[0]).toBe(10)
    expect(delays[1]).toBe(0)
  })

  test('does not retry client errors', async () => {
    let attempts = 0
    const url = startServer(() => {
      attempts++
      return new Response('bad request', { status: 400 })
    })
    const exporter = new OTLPExporter({ url, env: {}, retry: { maxAttempts: 3, initialDelayMillis: 1 } })
    const result = await exporter.send({})
    expect(result.code).toBe(ExportResultCode.FAILED)
    expect(attempts).toBe(1)
    expect(exporter.metrics.failures).toBe(1)
    expect(exporter.metrics.lastError).toContain('400')
  })

  test('gives up after the attempt budget', async () => {
    let attempts = 0
    const url = startServer(() => {
      attempts++
      return new Response('boom', { status: 500 })
    })
    const exporter = new OTLPExporter({
      url,
      env: {},
      retry: { maxAttempts: 2, initialDelayMillis: 1, jitter: 0 },
      sleep: async () => {},
    })
    const result = await exporter.send({})
    expect(result.code).toBe(ExportResultCode.FAILED)
    expect(attempts).toBe(2)
    expect(exporter.metrics.failures).toBe(1)
  })

  test('treats partial success as a non-retryable failure', async () => {
    let attempts = 0
    const url = startServer(() => {
      attempts++
      return Response.json({ partialSuccess: { rejectedSpans: '2', errorMessage: 'too many attributes' } })
    })
    const exporter = new OTLPExporter({ url, env: {}, retry: { maxAttempts: 3, initialDelayMillis: 1 } })
    const result = await exporter.send({})
    expect(result.code).toBe(ExportResultCode.FAILED)
    expect(attempts).toBe(1)
    expect(exporter.metrics.dropped).toBe(2)
    expect(exporter.metrics.lastError).toBe('too many attributes')
  })

  test('aborts on timeout and retries network failures', async () => {
    let attempts = 0
    const url = startServer(async () => {
      attempts++
      await new Promise((resolve) => setTimeout(resolve, 50))
      return new Response('{}')
    })
    const exporter = new OTLPExporter({
      url,
      env: {},
      timeoutMillis: 5,
      retry: { maxAttempts: 2, initialDelayMillis: 1, jitter: 0 },
      sleep: async () => {},
    })
    const result = await exporter.send({})
    expect(result.code).toBe(ExportResultCode.FAILED)
    expect(attempts).toBe(2)
    expect(exporter.metrics.retries).toBe(1)
  })

  test('compresses payloads with gzip', async () => {
    let decoded: unknown = null
    const url = startServer(async (request) => {
      const compressed = await request.arrayBuffer()
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
      decoded = JSON.parse(await new Response(stream).text())
      return new Response('{}')
    })
    const exporter = new OTLPExporter({ url, env: {}, compression: 'gzip' })
    await exporter.send({ hello: 'world' })
    expect(decoded).toEqual({ hello: 'world' })
  })

  test('refuses to send after shutdown', async () => {
    const exporter = new OTLPExporter({ url: 'http://127.0.0.1:1', env: {} })
    await exporter.shutdown()
    expect(exporter.isShutdown).toBe(true)
    const result = await exporter.send({})
    expect(result.code).toBe(ExportResultCode.FAILED)
  })
})

describe('signal exporters', () => {
  test('trace exporter sends encoded spans', async () => {
    let received: any = null
    const url = startServer(async (request) => {
      received = await request.json()
      return new Response('{}')
    })
    const exporter = createOTLPTraceExporter({ url, env: {} })
    const result = await new Promise<number>((resolve) => {
      exporter.export([{ ...span, resource } as never], (outcome) => resolve(outcome.code))
    })
    expect(result).toBe(ExportResultCode.SUCCESS)
    expect(received.resourceSpans[0].scopeSpans[0].spans[0].name).toBe('GET /users')
    await exporter.shutdown()
  })

  test('trace exporter rejects spans without a resource', async () => {
    const exporter = createOTLPTraceExporter({ url: 'http://127.0.0.1:1', env: {} })
    const result = await new Promise<{ code: number; error?: Error }>((resolve) => {
      exporter.export([span], resolve)
    })
    expect(result.code).toBe(ExportResultCode.FAILED)
    expect(result.error?.message).toContain('resource')
  })

  test('log exporter sends encoded records', async () => {
    let received: any = null
    const url = startServer(async (request) => {
      received = await request.json()
      return new Response('{}')
    })
    const exporter = createOTLPLogExporter({ url, env: {}, resource })
    const result = await new Promise<number>((resolve) => {
      exporter.export([logRecord], (outcome) => resolve(outcome.code))
    })
    expect(result).toBe(ExportResultCode.SUCCESS)
    expect(received.resourceLogs[0].scopeLogs[0].logRecords[0].severityText).toBe('ERROR')
    await exporter.shutdown()
  })

  test('metric exporter sends encoded metrics', async () => {
    let received: any = null
    const url = startServer(async (request) => {
      received = await request.json()
      return new Response('{}')
    })
    const exporter = createOTLPMetricExporter({ url, env: {}, resource })
    const result = await new Promise<number>((resolve) => {
      exporter.export({ resource, scopeMetrics: metricScopes }, (outcome) => resolve(outcome.code))
    })
    expect(result).toBe(ExportResultCode.SUCCESS)
    const metrics = received.resourceMetrics[0].scopeMetrics[0].metrics
    expect(metrics.map((metric: { name: string }) => metric.name)).toEqual(['http.requests', 'queue.depth', 'latency'])
    await exporter.shutdown()
  })
})
