// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { createRoot } from '@zyraxon-ai/own-reactive'
import { createWebSocket, safeParse, type SocketLike } from '../src/index.ts'

const waitFor = async (predicate: () => boolean, timeout = 2000) => {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('waitFor timed out')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

let server: any = null

afterEach(() => {
  server?.stop(true)
  server = null
})

describe('createWebSocket (real server)', () => {
  test('connects, echoes messages and closes', async () => {
    server = Bun.serve({
      port: 0,
      fetch(req: Request, srv: any) {
        if (srv.upgrade(req)) return undefined
        return new Response('upgrade required', { status: 400 })
      },
      websocket: {
        message(ws: any, message: any) {
          ws.send(`echo:${typeof message === 'string' ? message : 'binary'}`)
        },
      },
    } as any)
    const client = createRoot(() =>
      createWebSocket(`ws://localhost:${server!.port}`, { reconnect: false }),
    )
    await waitFor(() => client.connected())
    expect(client.status()).toBe('open')
    expect(client.send('hello')).toBe(true)
    await waitFor(() => client.lastMessage() === 'echo:hello')
    expect(client.received()).toBe(1)
    expect(client.sent()).toBe(1)
    expect(client.messages()).toEqual(['echo:hello'])
    const seen: unknown[] = []
    const off = client.onMessage((data) => seen.push(data))
    client.sendJson({ ping: true })
    await waitFor(() => client.messages().length === 2)
    expect(seen.length).toBe(1)
    expect(safeParse('{"ping":true}')).toEqual({ ping: true })
    off()
    client.disconnect()
    expect(client.status()).toBe('closed')
  })

  test('reconnects automatically after a server-side close', async () => {
    let connections = 0
    server = Bun.serve({
      port: 0,
      fetch(req: Request, srv: any) {
        if (srv.upgrade(req)) return undefined
        return new Response('no', { status: 400 })
      },
      websocket: {
        open(ws: any) {
          connections++
          if (connections === 1) setTimeout(() => ws.close(), 5)
        },
        message(ws: any, message: any) {
          ws.send(`echo:${message}`)
        },
      },
    } as any)
    const client = createRoot(() =>
      createWebSocket(`ws://localhost:${server!.port}`, {
        reconnect: { attempts: 5, minDelay: 5, maxDelay: 20, jitter: 0 },
      }),
    )
    await waitFor(() => connections >= 2, 3000)
    await waitFor(() => client.connected(), 3000)
    expect(client.reconnects()).toBeGreaterThanOrEqual(1)
    client.send('after-reconnect')
    await waitFor(() => client.lastMessage() === 'echo:after-reconnect')
    client.disconnect()
  })
})

class ManualSocket implements SocketLike {
  static instances: ManualSocket[] = []
  readyState = 0
  sent: any[] = []
  closed: { code?: number; reason?: string } | null = null
  private listeners = new Map<string, Set<(event: any) => void>>()
  constructor(public url: string) {
    ManualSocket.instances.push(this)
  }
  send(data: any) {
    this.sent.push(data)
  }
  close(code?: number, reason?: string) {
    this.closed = { code, reason }
    this.readyState = 3
    this.emit('close', { code, reason })
  }
  addEventListener(type: string, listener: (event: any) => void) {
    let set = this.listeners.get(type)
    if (!set) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
  }
  removeEventListener(type: string, listener: (event: any) => void) {
    this.listeners.get(type)?.delete(listener)
  }
  emit(type: string, event: any) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }
  open() {
    this.readyState = 1
    this.emit('open', {})
  }
  message(data: any) {
    this.emit('message', { data })
  }
  serverClose() {
    this.readyState = 3
    this.emit('close', { code: 1006 })
  }
}

function installFactory() {
  ManualSocket.instances = []
  return (url: string) => new ManualSocket(url)
}

describe('queueing and heartbeats', () => {
  test('queues sends while connecting and flushes on open', () => {
    const factory = installFactory()
    const client = createRoot(() => createWebSocket('ws://fake', { factory, reconnect: false }))
    expect(client.status()).toBe('connecting')
    expect(client.send('first')).toBe(true)
    expect(client.send('second')).toBe(true)
    const socket = ManualSocket.instances[0]!
    expect(socket.sent).toEqual([])
    socket.open()
    expect(client.connected()).toBe(true)
    expect(socket.sent).toEqual(['first', 'second'])
    expect(client.sent()).toBe(2)
  })

  test('drops sends beyond maxQueue', () => {
    const factory = installFactory()
    const client = createRoot(() => createWebSocket('ws://fake', { factory, reconnect: false, maxQueue: 2 }))
    expect(client.send('a')).toBe(true)
    expect(client.send('b')).toBe(true)
    expect(client.send('c')).toBe(false)
    expect(client.errors()).toBe(1)
  })

  test('parses JSON messages and keeps a bounded buffer', () => {
    const factory = installFactory()
    const client = createRoot(() =>
      createWebSocket('ws://fake', { factory, reconnect: false, maxMessages: 2 }),
    )
    const socket = ManualSocket.instances[0]!
    socket.open()
    socket.message('{"a":1}')
    socket.message('plain')
    socket.message('{"c":3}')
    expect(client.messages()).toEqual(['plain', { c: 3 }])
    expect(client.lastMessage()).toEqual({ c: 3 })
  })

  test('heartbeat closes a silent connection', async () => {
    const factory = installFactory()
    const client = createRoot(() =>
      createWebSocket('ws://fake', {
        factory,
        reconnect: false,
        heartbeat: { intervalMs: 10, timeoutMs: 15 },
      }),
    )
    const socket = ManualSocket.instances[0]!
    socket.open()
    expect(socket.sent).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(socket.closed).not.toBeNull()
    expect(socket.closed!.code).toBe(4000)
    expect(client.connected()).toBe(false)
  })

  test('heartbeat keeps sending pings on a live connection', async () => {
    const factory = installFactory()
    createRoot(() =>
      createWebSocket('ws://fake', {
        factory,
        reconnect: false,
        heartbeat: { intervalMs: 10, timeoutMs: 100, payload: () => 'hb' },
      }),
    )
    const socket = ManualSocket.instances[0]!
    socket.open()
    await new Promise((resolve) => setTimeout(resolve, 35))
    expect(socket.sent.filter((data) => data === 'hb').length).toBeGreaterThanOrEqual(2)
    expect(socket.closed).toBeNull()
  })

  test('exponential backoff schedules reconnects', async () => {
    const factory = installFactory()
    const client = createRoot(() =>
      createWebSocket('ws://fake', {
        factory,
        reconnect: { attempts: 3, minDelay: 5, maxDelay: 10, jitter: 0 },
      }),
    )
    ManualSocket.instances[0]!.serverClose()
    expect(client.status()).toBe('reconnecting')
    await waitFor(() => ManualSocket.instances.length === 2, 1000)
    expect(client.attempts()).toBe(1)
    expect(client.reconnects()).toBe(1)
    client.disconnect()
  })

  test('gives up after the configured attempts', async () => {
    const factory = installFactory()
    const client = createRoot(() =>
      createWebSocket('ws://fake', {
        factory,
        reconnect: { attempts: 1, minDelay: 5, maxDelay: 5, jitter: 0 },
      }),
    )
    ManualSocket.instances[0]!.serverClose()
    await waitFor(() => ManualSocket.instances.length === 2, 1000)
    ManualSocket.instances[1]!.serverClose()
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(client.status()).toBe('closed')
    expect(ManualSocket.instances.length).toBe(2)
  })

  test('disconnect prevents reconnects', async () => {
    const factory = installFactory()
    const client = createRoot(() => createWebSocket('ws://fake', { factory }))
    const socket = ManualSocket.instances[0]!
    socket.open()
    client.disconnect(1000, 'bye')
    expect(socket.closed).toEqual({ code: 1000, reason: 'bye' })
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(ManualSocket.instances.length).toBe(1)
  })
})
