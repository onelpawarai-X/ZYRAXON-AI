// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import {
  addBreadcrumb,
  captureException,
  captureMessage,
  captureUnhandled,
  Client,
  createErrorBoundaryHandler,
  createErrorTracker,
  createFallbackRuntime,
  dsnToEnvelopeUrl,
  getClient,
  init,
  parseDsn,
  parseRateLimits,
  parseRetryAfterHeader,
  redactKeysIn,
  setClient,
  trackErrors,
  Transport,
  withErrorTracking,
  type SentryEvent,
} from '../src/index.ts'

const DSN = 'https://public-key@example.com:8443/ingest/42'

let server: ReturnType<typeof Bun.serve> | null = null

afterEach(() => {
  server?.stop(true)
  server = null
  setClient(null)
})

function startServer(handler: (request: Request) => Response | Promise<Response>) {
  server = Bun.serve({ port: 0, fetch: handler })
  return `http://localhost:${server.port}`
}

function dsnFor(url: string) {
  const port = new URL(url).port
  return `http://public-key@localhost:${port}/ingest/42`
}

describe('dsn', () => {
  test('parses valid DSNs', () => {
    expect(parseDsn(DSN)).toEqual({
      protocol: 'https',
      publicKey: 'public-key',
      host: 'example.com',
      port: 8443,
      path: '/ingest',
      projectId: '42',
    })
    expect(parseDsn('http://key@host/1')).toEqual({
      protocol: 'http',
      publicKey: 'key',
      host: 'host',
      port: null,
      path: '',
      projectId: '1',
    })
    expect(dsnToEnvelopeUrl(parseDsn(DSN))).toBe('https://example.com:8443/ingest/api/42/envelope/')
  })

  test('rejects invalid DSNs', () => {
    expect(() => parseDsn('not-a-dsn')).toThrow('invalid DSN')
    expect(() => parseDsn('https://example.com/42')).toThrow('invalid DSN')
  })
})

describe('transport', () => {
  test('builds envelopes with auth headers and sends them', async () => {
    let received: { auth: string | null; contentType: string | null; body: string } | null = null
    const url = startServer(async (request) => {
      received = {
        auth: request.headers.get('x-sentry-auth'),
        contentType: request.headers.get('content-type'),
        body: await request.text(),
      }
      return new Response('{}', { status: 200 })
    })
    const transport = new Transport({ dsn: parseDsn(dsnFor(url)) })
    const event: SentryEvent = {
      event_id: 'a'.repeat(32),
      timestamp: 1000,
      platform: 'javascript',
      level: 'error',
      message: 'boom',
      sdk: { name: 'test', version: '1.0.0' },
    }
    const result = await transport.send(event)
    expect(result).toEqual({ status: 'success', statusCode: 200 })
    expect(received!.contentType).toBe('application/x-sentry-envelope')
    expect(received!.auth).toContain('sentry_key=public-key')
    const [header, item, body] = received!.body.trim().split('\n')
    expect(JSON.parse(header!).event_id).toBe('a'.repeat(32))
    expect(JSON.parse(item!).type).toBe('event')
    expect(JSON.parse(body!).message).toBe('boom')
    expect(transport.metrics.sent).toBe(1)
    expect(transport.metrics.bytes).toBeGreaterThan(0)
  })

  test('reports rate limiting and failures', async () => {
    const url = startServer((request) => {
      if (request.headers.get('x-test') === '429') {
        return new Response('rate limited', { status: 429, headers: { 'retry-after': '2' } })
      }
      return new Response('nope', { status: 400 })
    })
    const transport = new Transport({ dsn: parseDsn(dsnFor(url)) })
    const event: SentryEvent = {
      event_id: 'b'.repeat(32),
      timestamp: 1,
      platform: 'javascript',
      level: 'error',
      sdk: { name: 'test', version: '1' },
    }
    const failure = await transport.send(event)
    expect(failure.status).toBe('failed')
    expect(transport.metrics.failures).toBe(1)

    const customFetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      headers.set('x-test', '429')
      return fetch(input, { ...init, headers })
    }) as unknown as typeof fetch
    const limited = await new Transport({ dsn: parseDsn(dsnFor(url)), fetch: customFetch }).send(event)
    expect(limited.status).toBe('rate_limited')
    expect(limited.status === 'rate_limited' ? limited.retryAfterMs : 0).toBe(2000)
  })

  test('parses retry headers and rate limit payloads', () => {
    expect(parseRetryAfterHeader('5')).toBe(5000)
    expect(parseRetryAfterHeader(null)).toBeNull()
    expect(parseRateLimits('60:organization:quota_exceeded,10:error;transaction:reason')).toEqual([
      { retryAfterMs: 60_000, categories: ['organization'] },
      { retryAfterMs: 10_000, categories: ['error', 'transaction'] },
    ])
    expect(parseRateLimits(null)).toEqual([])
  })
})

describe('client', () => {
  function client(options: ConstructorParameters<typeof Client>[0] = {}) {
    let now = 1000
    const client = new Client({ now: () => now, random: () => 0, ...options })
    return { client, advance: (millis: number) => void (now += millis) }
  }

  test('captures exceptions with scope, breadcrumbs and stack frames', () => {
    const sent: SentryEvent[] = []
    const { client: instance } = client()
    instance.setUser({ id: 'u1', email: 'a@b.c' })
    instance.setTag('route', '/users')
    instance.setExtra('payload', { ok: true })
    instance.setFingerprint(['custom', 'fingerprint'])
    instance.setContext('request', { method: 'GET' })
    instance.addBreadcrumb({ category: 'http', message: 'GET /users', level: 'info' })
    const event = instance.captureException(new TypeError('bad input'))!
    expect(event.level).toBe('error')
    expect(event.exception?.values[0]?.type).toBe('TypeError')
    expect(event.exception?.values[0]?.value).toBe('bad input')
    expect(event.exception?.values[0]?.stacktrace?.frames.length).toBeGreaterThan(0)
    expect(event.tags).toEqual({ route: '/users' })
    expect(event.extra).toEqual({ payload: { ok: true } })
    expect(event.user).toEqual({ id: 'u1', email: 'a@b.c' })
    expect(event.fingerprint).toEqual(['custom', 'fingerprint'])
    expect(event.contexts?.request).toEqual({ method: 'GET' })
    expect(event.breadcrumbs).toHaveLength(1)
    expect(instance.metrics.captured).toBe(1)
    expect(sent).toHaveLength(0)
  })

  test('honours sample rate, ignoreErrors and beforeSend', () => {
    let random = 0.9
    const { client: instance } = client({ sampleRate: 0.5, random: () => random, ignoreErrors: [/ignore me/] })
    expect(instance.captureMessage('please ignore me')).toBeNull()
    expect(instance.metrics.droppedByIgnore).toBe(1)
    random = 0.9
    expect(instance.captureMessage('sampled out')).toBeNull()
    expect(instance.metrics.droppedBySample).toBe(1)
    random = 0.1
    expect(instance.captureMessage('kept')?.message).toBe('kept')

    const dropping = client({ beforeSend: () => null }).client
    expect(dropping.captureMessage('dropped by hook')).toBeNull()
    expect(dropping.metrics.droppedByBeforeSend).toBe(1)

    const mutating = client({ beforeSend: (event) => ({ ...event, tags: { ...event.tags, mutated: 'yes' } }) }).client
    expect(mutating.captureMessage('mutated')?.tags).toEqual({ mutated: 'yes' })
  })

  test('deduplicates identical fingerprints inside the window', () => {
    const { client: instance, advance } = client({ dedupeWindowMillis: 100 })
    expect(instance.captureMessage('same')).not.toBeNull()
    expect(instance.captureMessage('same')).toBeNull()
    expect(instance.metrics.duplicates).toBe(1)
    advance(150)
    expect(instance.captureMessage('same')).not.toBeNull()
  })

  test('redacts configured keys in tags, extra and user', () => {
    const { client: instance } = client({ redactKeys: ['token', 'password'] })
    instance.setTag('auth_token', 'abc')
    instance.setExtra('credentials', { password: 'hunter2', keep: 'x' })
    instance.setUser({ id: 'u1', email: 'a@b.c' })
    const event = instance.captureMessage('redacted')!
    expect(event.tags?.auth_token).toBe('[redacted]')
    expect((event.extra?.credentials as Record<string, unknown>).password).toBe('[redacted]')
    expect((event.extra?.credentials as Record<string, unknown>).keep).toBe('x')
    expect(event.user).toEqual({ id: 'u1', email: 'a@b.c' })
    expect(redactKeysIn({ a: { secret: 1 } }, ['secret'])).toEqual({ a: { secret: '[redacted]' } })
  })

  test('queues events while rate limited and flushes later', async () => {
    let limited = true
    let sent = 0
    const transport = {
      metrics: { sent: 0, failures: 0, rateLimited: 0, bytes: 0 },
      buildEnvelope: () => '',
      authHeader: () => '',
      send: async () => {
        if (limited) {
          transport.metrics.rateLimited++
          return { status: 'rate_limited' as const, statusCode: 429, retryAfterMs: 500 }
        }
        sent++
        transport.metrics.sent++
        return { status: 'success' as const, statusCode: 200 }
      },
    }
    const { client: instance, advance } = client({ transport: transport as never, dedupeWindowMillis: 0 })
    instance.captureMessage('first')
    await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 1))
    expect(instance.pending).toBe(1)
    expect(instance.metrics.rateLimited).toBe(1)
    expect(await instance.flush()).toBe(0)
    limited = false
    advance(600)
    expect(await instance.flush()).toBe(1)
    expect(sent).toBe(1)
    expect(instance.pending).toBe(0)
    expect(instance.metrics.flushed).toBe(1)
    await instance.close()
  })

  test('spans add trace context to captured events', () => {
    const { client: instance } = client({ tracesSampleRate: 1 })
    const span = instance.startSpan('GET /users', { op: 'http.client' })
    expect(span.sampled).toBe(true)
    expect(instance.metrics.spans).toBe(1)
    const event = instance.captureMessage('inside span')!
    expect(event.contexts?.trace).toMatchObject({
      trace_id: span.traceId,
      span_id: span.spanId,
      op: 'http.client',
      description: 'GET /users',
    })
    span.setTag('a', 'b').setData('x', 1)
    span.end('ok')
  })

  test('sends captured events through the real transport', async () => {
    const received: SentryEvent[] = []
    const url = startServer(async (request) => {
      const body = await request.text()
      const lines = body.trim().split('\n')
      received.push(JSON.parse(lines[2]!) as SentryEvent)
      return new Response('{}')
    })
    const instance = new Client({ dsn: dsnFor(url), random: () => 0 })
    instance.captureException(new Error('network down'))
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(received).toHaveLength(1)
    expect(received[0]!.exception?.values[0]?.value).toBe('network down')
    expect(instance.transportMetrics.sent).toBe(1)
  })

  test('global helpers route through init', () => {
    const instance = init({ dsn: undefined, random: () => 0 })
    expect(getClient()).toBe(instance)
    expect(captureMessage('global')?.message).toBe('global')
    expect(captureException(new Error('global error'))?.exception?.values[0]?.value).toBe('global error')
    addBreadcrumb({ message: 'crumb' })
    expect(instance.scope.breadcrumbs).toHaveLength(1)
    setClient(null)
    expect(captureMessage('after close')).toBeNull()
  })
})

describe('solid integration', () => {
  test('fallback runtime stores and notifies', () => {
    const runtime = createFallbackRuntime()
    const [get, set] = runtime.createSignal('a')
    expect(get()).toBe('a')
    set('b')
    expect(get()).toBe('b')
  })

  test('error tracker captures, clears and notifies subscribers', () => {
    const instance = new Client({ random: () => 0 })
    const tracker = createErrorTracker(undefined, instance)
    const seen: unknown[] = []
    const unsubscribe = tracker.subscribe((error) => seen.push(error))
    const error = new Error('render failed')
    tracker.capture(error)
    expect(tracker.error()).toBe(error)
    expect(seen).toEqual([error])
    expect(instance.metrics.captured).toBe(1)
    tracker.clear()
    expect(tracker.error()).toBeNull()
    expect(seen).toEqual([error, null])
    unsubscribe()
    tracker.capture(new Error('later'))
    expect(seen).toHaveLength(2)
  })

  test('accepts an injected Solid-like runtime', () => {
    const calls: string[] = []
    const runtime = {
      createSignal<T>(value: T): [() => T, (value: T) => void] {
        calls.push('createSignal')
        let current = value
        return [() => current, (next: T) => void (current = next)]
      },
      onCleanup() {
        calls.push('onCleanup')
      },
    }
    const tracker = createErrorTracker(runtime, new Client())
    tracker.capture(new Error('x'))
    expect(calls).toEqual(['createSignal'])
    expect((tracker.error() as Error).message).toBe('x')
  })

  test('withErrorTracking and trackErrors report and rethrow', async () => {
    const instance = new Client({ random: () => 0 })
    expect(withErrorTracking(() => 42, instance)).toBe(42)
    expect(() =>
      withErrorTracking(() => {
        throw new Error('sync boom')
      }, instance),
    ).toThrow('sync boom')

    const wrapped = trackErrors((value: number) => {
      if (value < 0) throw new Error('negative')
      return value * 2
    }, instance)
    expect(wrapped(2)).toBe(4)
    expect(() => wrapped(-1)).toThrow('negative')

    const asyncWrapped = trackErrors(async (fail: boolean) => {
      if (fail) throw new Error('async boom')
      return 'ok'
    }, instance)
    expect(await asyncWrapped(false)).toBe('ok')
    await expect(asyncWrapped(true)).rejects.toThrow('async boom')
    expect(instance.metrics.captured).toBe(3)
  })

  test('error boundary handler and unhandled installer', () => {
    const instance = new Client({ random: () => 0 })
    const handler = createErrorBoundaryHandler(instance)
    handler.onError(new Error('boundary'))
    expect(instance.metrics.captured).toBe(1)
    expect(handler.fallback).toContain('wrong')

    const listeners = new Map<string, (error: unknown) => void>()
    const target = {
      on(event: string, listener: (error: unknown) => void) {
        listeners.set(event, listener)
      },
      off(event: string) {
        listeners.delete(event)
      },
    }
    const remove = captureUnhandled(target as never, instance)
    listeners.get('uncaughtException')!(new Error('crash'))
    listeners.get('unhandledRejection')!(new Error('rejection'))
    expect(instance.metrics.captured).toBe(3)
    remove()
    expect(listeners.size).toBe(0)
  })
})
