// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { WebSocketServer } from '@zyraxon-ai/own-desktop-ws'
import { BIDI_ERRORS, BidiClient, BidiError, WebSocketTransport } from '../src/index.ts'

const servers: WebSocketServer[] = []
afterEach(() => {
  while (servers.length > 0) servers.pop()!.close()
})

interface FakeBidi {
  url: string
  received: Array<{ id: number; method: string; params: Record<string, unknown> }>
  sendEvent(method: string, params: unknown): void
  reply(id: number, result: unknown): void
}

function fakeBidi(handlers: Record<string, (params: Record<string, unknown>, id: number) => unknown> = {}): FakeBidi {
  const received: FakeBidi['received'] = []
  let socket: import('@zyraxon-ai/own-desktop-ws').WebSocket | undefined
  const server = new WebSocketServer({ port: 0, heartbeatInterval: 0 })
  servers.push(server)
  server.on('connection', (client: import('@zyraxon-ai/own-desktop-ws').WebSocket) => {
    socket = client
    client.on('message', (raw: unknown) => {
      const message = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw as Uint8Array)) as { id: number; method: string; params: Record<string, unknown> }
      received.push(message)
      const handler = handlers[message.method]
      if (!handler) {
        client.send(JSON.stringify({ id: message.id, error: { error: 'unknown command', message: `no handler for ${message.method}` } }))
        return
      }
      const result = handler(message.params, message.id)
      if (result === 'NO_REPLY') return
      if (result && typeof result === 'object' && '__error' in (result as Record<string, unknown>)) {
        client.send(JSON.stringify({ id: message.id, error: (result as Record<string, unknown>).__error }))
        return
      }
      client.send(JSON.stringify({ id: message.id, result }))
    })
  })
  const fake: FakeBidi = {
    url: `ws://127.0.0.1:${server.address()!.port}`,
    received,
    sendEvent: (method, params) => socket?.send(JSON.stringify({ method, params })),
    reply: (id, result) => socket?.send(JSON.stringify({ id, result })),
  }
  return fake
}

function transportFor(url: string): WebSocketTransport {
  return new WebSocketTransport(url)
}

async function clientFor(fake: FakeBidi): Promise<BidiClient> {
  const client = new BidiClient({ transport: transportFor(fake.url), timeoutMs: 2000 })
  // Give the socket a tick to open before the first command.
  await new Promise((resolve) => setTimeout(resolve, 50))
  return client
}

describe('command correlation', () => {
  test('sends commands and resolves the matching responses', async () => {
    const fake = fakeBidi({
      'session.status': () => ({ ready: true, message: 'ok' }),
      'browsingContext.getTree': (params) => ({ contexts: [{ context: 'ctx-1', url: 'about:blank', depth: params.maxDepth ?? 0 }] }),
    })
    const client = await clientFor(fake)
    expect(await client.session.status()).toEqual({ ready: true, message: 'ok' })
    expect(await client.browsingContext.getTree({ maxDepth: 1 })).toEqual({ contexts: [{ context: 'ctx-1', url: 'about:blank', depth: 1 }] })
    expect(fake.received.map((entry) => entry.method)).toEqual(['session.status', 'browsingContext.getTree'])
    expect(fake.received[1]!.params).toEqual({ maxDepth: 1 })
    expect(client.metrics.commands).toBe(2)
    await client.close()
  })

  test('correlates out-of-order responses', async () => {
    const fake = fakeBidi({
      'storage.getCookies': () => 'NO_REPLY',
      'session.status': () => ({ ready: true }),
    })
    const client = await clientFor(fake)
    const cookies = client.storage.getCookies()
    const status = await client.session.status()
    expect(status).toEqual({ ready: true })
    expect(fake.received.map((entry) => entry.method)).toEqual(['storage.getCookies', 'session.status'])
    fake.reply(fake.received[0]!.id, { cookies: [{ name: 'late' }], partitionKey: {} })
    expect(await cookies).toEqual({ cookies: [{ name: 'late' }], partitionKey: {} })
    await client.close()
  })

  test('maps protocol errors to typed BidiError codes', async () => {
    const fake = fakeBidi({
      'browsingContext.navigate': () => ({ __error: { error: 'no such navigable', message: 'context is gone' } }),
    })
    const client = await clientFor(fake)
    const error = (await client.browsingContext.navigate('missing', 'https://example.com').catch((caught) => caught)) as BidiError
    expect(error).toBeInstanceOf(BidiError)
    expect(error.code).toBe('NoSuchNavigable')
    expect(error.message).toBe('context is gone')
    expect(client.metrics.errors).toBe(1)
    await client.close()
  })

  test('times out slow commands', async () => {
    const fake = fakeBidi({ 'session.status': () => 'NO_REPLY' })
    const client = await clientFor(fake)
    const error = (await client.send('session.status', {}, { timeoutMs: 100 }).catch((caught) => caught)) as BidiError
    expect(error.code).toBe('Timeout')
    expect(client.metrics.timeouts).toBe(1)
    await client.close()
  })

  test('rejects commands after close', async () => {
    const fake = fakeBidi({ 'session.status': () => ({ ready: true }) })
    const client = await clientFor(fake)
    await client.close()
    await expect(client.send('session.status')).rejects.toThrow('connection is closed')
  })
})

describe('events', () => {
  test('delivers events and supports waiting for one', async () => {
    const fake = fakeBidi({ 'session.subscribe': () => ({ subscriptions: ['log.entryAdded'] }) })
    const client = await clientFor(fake)
    await client.session.subscribe(['log.entryAdded'])
    const seen: unknown[] = []
    client.on('event', (event: { method: string }) => seen.push(event.method))
    fake.sendEvent('log.entryAdded', { text: 'hello console' })
    const params = (await client.waitForEvent('log.entryAdded', { timeoutMs: 1000 })) as { text: string }
    expect(params.text).toBe('hello console')
    expect(seen).toContain('log.entryAdded')
    expect(client.metrics.events).toBeGreaterThan(0)
    await client.close()
  })

  test('waitForEvent honours predicates and timeouts', async () => {
    const fake = fakeBidi({})
    const client = await clientFor(fake)
    const waiting = client.waitForEvent('network.responseCompleted', { timeoutMs: 300, predicate: (params) => (params as { status: number }).status === 200 })
    fake.sendEvent('network.responseCompleted', { status: 404 })
    fake.sendEvent('network.responseCompleted', { status: 200 })
    expect(await waiting).toEqual({ status: 200 })
    await expect(client.waitForEvent('never', { timeoutMs: 100 })).rejects.toThrow('not received')
    await client.close()
  })
})

describe('namespaces', () => {
  test('sends the documented method names and payloads', async () => {
    const fake = fakeBidi({
      'session.new': () => ({ sessionId: 's-1', capabilities: {} }),
      'browsingContext.create': () => ({ context: 'ctx-9' }),
      'browsingContext.navigate': (params) => ({ navigation: 'nav-1', url: String(params.url) }),
      'browsingContext.captureScreenshot': () => ({ data: 'AAAA' }),
      'script.evaluate': (params) => ({ result: { type: 'string', value: `evaluated:${params.expression}` } }),
      'network.addIntercept': () => ({ intercept: 'int-1' }),
      'storage.getCookies': () => ({ cookies: [{ name: 'a' }], partitionKey: {} }),
      'input.performActions': () => ({ done: true }),
      'session.end': () => ({}),
    })
    const client = await clientFor(fake)
    expect((await client.session.new()).sessionId).toBe('s-1')
    expect((await client.browsingContext.create()).context).toBe('ctx-9')
    expect(await client.browsingContext.navigate('ctx-9', 'https://example.com')).toEqual({ navigation: 'nav-1', url: 'https://example.com' })
    expect(await client.browsingContext.captureScreenshot('ctx-9', { format: 'jpeg', quality: 50 })).toEqual({ data: 'AAAA' })
    expect((await client.script.evaluate('1 + 1', { target: { context: 'ctx-9' } })).result.value).toBe('evaluated:1 + 1')
    expect(await client.network.addIntercept(['beforeRequestSent'])).toEqual({ intercept: 'int-1' })
    expect((await client.storage.getCookies({ type: 'context', context: 'ctx-9' })).cookies).toHaveLength(1)
    expect(await client.input.performActions([])).toEqual({ done: true })
    await client.session.end()
    expect(fake.received.map((entry) => entry.method)).toEqual([
      'session.new',
      'browsingContext.create',
      'browsingContext.navigate',
      'browsingContext.captureScreenshot',
      'script.evaluate',
      'network.addIntercept',
      'storage.getCookies',
      'input.performActions',
      'session.end',
    ])
    expect(fake.received[4]!.params).toMatchObject({ awaitPromise: true, resultOwnership: 'none' })
    await client.close()
  })

  test('rejects unknown protocol error names as UnknownError', async () => {
    const fake = fakeBidi({ 'log.entryAdded': () => ({ __error: { error: 'mystery failure', message: '???' } }) })
    const client = await clientFor(fake)
    const error = (await client.send('log.entryAdded').catch((caught) => caught)) as BidiError
    expect(error.code).toBe('UnknownError')
    expect(BIDI_ERRORS['no such node']).toBe('NoSuchNode')
    await client.close()
  })

  test('requires a transport or url', () => {
    expect(() => new BidiClient({})).toThrow('transport or url is required')
  })
})
