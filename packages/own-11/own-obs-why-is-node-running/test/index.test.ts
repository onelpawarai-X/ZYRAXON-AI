// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createServer, Socket } from 'node:net'
import {
  capture,
  describeHandle,
  diff,
  formatReport,
  ResourceTracker,
  whyIsNodeRunning,
  type HookLike,
  type Snapshot,
} from '../src/index.ts'

function fakeHook() {
  const callbacks: Array<(asyncId: number, type: string, triggerAsyncId: number) => void> = []
  const destroyed: number[] = []
  let enabled = false
  const factory = (hooks: {
    init(asyncId: number, type: string, triggerAsyncId: number): void
    destroy(asyncId: number): void
    promiseResolve(asyncId: number): void
  }): HookLike => ({
    enable: () => {
      enabled = true
      callbacks.push(hooks.init)
      hooks.destroy = ((original) => (asyncId: number) => {
        destroyed.push(asyncId)
        original(asyncId)
      })(hooks.destroy)
      destroySink.push(hooks.destroy)
    },
    disable: () => {
      enabled = false
    },
  })
  const destroySink: Array<(asyncId: number) => void> = []
  return {
    factory,
    init: (asyncId: number, type: string, trigger = 0) => callbacks.forEach((callback) => callback(asyncId, type, trigger)),
    destroy: (asyncId: number) => destroySink.forEach((callback) => callback(asyncId)),
    isEnabled: () => enabled,
    destroyed,
  }
}

describe('describeHandle', () => {
  test('classifies real timers', () => {
    const timer = setTimeout(() => {}, 10_000)
    const info = describeHandle(timer)
    clearTimeout(timer)
    expect(info.kind).toBe('timer')
    expect(info.type).toBe('timeout')
    expect(info.detail.timeout).toBe(10_000)
    expect(info.detail.repeat).toBe(false)
  })

  test('classifies intervals', () => {
    const interval = setInterval(() => {}, 10_000)
    const info = describeHandle(interval)
    clearInterval(interval)
    expect(info.type).toBe('interval')
    expect(info.detail.repeat).toBe(true)
  })

  test('classifies real sockets and servers', () => {
    const socket = new Socket()
    expect(describeHandle(socket).kind).toBe('socket')
    socket.destroy()

    const server = createServer()
    const info = describeHandle(server)
    server.close()
    expect(info.kind).toBe('server')
    expect(info.type).toBe('Server')
  })

  test('classifies child processes, stdio and unknown handles', () => {
    expect(describeHandle({ spawnfile: 'node', pid: 42, spawnargs: ['node'], killed: false })).toMatchObject({
      kind: 'child-process',
      detail: { pid: 42, file: 'node' },
    })
    expect(describeHandle({ fd: 1 })).toMatchObject({ kind: 'stdio', detail: { fd: 1 } })
    expect(describeHandle({ fd: 9 })).toMatchObject({ kind: 'other', detail: { fd: 9 } })
    expect(describeHandle(null)).toEqual({ kind: 'other', type: 'unknown', detail: {} })
    expect(describeHandle({})).toMatchObject({ kind: 'other', type: 'Object' })
  })
})

describe('ResourceTracker', () => {
  test('records init/destroy through the injected hook factory', () => {
    const hook = fakeHook()
    const tracker = new ResourceTracker({ hookFactory: hook.factory, now: () => 123, stackTraceLimit: 10 })
    tracker.start()
    tracker.start()
    expect(tracker.active).toBe(true)
    expect(hook.isEnabled()).toBe(true)
    expect(tracker.metrics.starts).toBe(1)

    hook.init(1, 'TCPWRAP', 0)
    hook.init(2, 'PROMISE', 0)
    hook.init(3, 'Timeout', 1)
    expect(tracker.snapshot().map((resource) => resource.type)).toEqual(['TCPWRAP', 'Timeout'])
    expect(tracker.snapshot()[0]!.createdAt).toBe(123)
    expect(tracker.snapshot()[0]!.stack).toContain('index.test.ts')

    hook.destroy(1)
    expect(tracker.snapshot().map((resource) => resource.asyncId)).toEqual([3])
    expect(tracker.metrics.destroyed).toBe(1)
    tracker.stop()
    expect(tracker.active).toBe(false)
  })

  test('respects custom filters and evicts the oldest entries', () => {
    const hook = fakeHook()
    const tracker = new ResourceTracker({
      hookFactory: hook.factory,
      filter: (type) => type.startsWith('FS'),
      maxEntries: 2,
      captureStacks: false,
    })
    tracker.start()
    hook.init(1, 'TCPWRAP')
    hook.init(2, 'FSREQCALLBACK')
    hook.init(3, 'FSREQPROMISE')
    hook.init(4, 'FSREQCALLBACK')
    expect(tracker.snapshot().map((resource) => resource.asyncId)).toEqual([3, 4])
    expect(tracker.metrics.evicted).toBe(1)
    expect(tracker.snapshot()[0]!.stack).toBeNull()
    tracker.clear()
    expect(tracker.snapshot()).toHaveLength(0)
  })
})

describe('capture', () => {
  const timer = setTimeout(() => {}, 10_000)

  test('reads handles from the injected source and counts them', () => {
    const snapshot = capture({
      handleSource: {
        getActiveHandles: () => [timer, { spawnfile: 'node', pid: 7, spawnargs: [] }],
        getActiveRequests: () => [{ fd: 2 }],
      },
      now: () => 1000,
      memory: () => ({ rss: 1024, heapUsed: 512, heapTotal: 1024, external: 0 }),
    })
    clearTimeout(timer)
    expect(snapshot.timestamp).toBe(1000)
    expect(snapshot.pid).toBe(process.pid)
    expect(snapshot.handles).toHaveLength(2)
    expect(snapshot.requests).toHaveLength(1)
    expect(snapshot.counts).toMatchObject({ timer: 1, 'child-process': 1, stdio: 1 })
    expect(snapshot.supported.handles).toBe(true)
    expect(snapshot.memory.rss).toBe(1024)
  })

  test('survives a throwing handle source', () => {
    const snapshot = capture({
      handleSource: {
        getActiveHandles: () => {
          throw new Error('nope')
        },
        getActiveRequests: () => [],
      },
    })
    expect(snapshot.handles).toEqual([])
    expect(snapshot.supported.handles).toBe(false)
  })
})

describe('formatReport', () => {
  const snapshot: Snapshot = {
    timestamp: 1,
    pid: 4242,
    uptime: 1.234,
    memory: { rss: 2 * 1024 * 1024, heapUsed: 1024, heapTotal: 2048, external: 0 },
    handles: [
      { kind: 'timer', type: 'timeout', detail: { timeout: 5000, repeat: false } },
      { kind: 'server', type: 'Server', detail: { address: { port: 8080 }, listening: true } },
    ],
    requests: [{ kind: 'other', type: 'FSReqCallback', detail: {} }],
    resources: [
      { asyncId: 1, type: 'TCPWRAP', triggerAsyncId: 0, stack: 'at connect (/app/net.js:10:5)', createdAt: 0 },
      { asyncId: 2, type: 'TCPWRAP', triggerAsyncId: 0, stack: null, createdAt: 0 },
      { asyncId: 3, type: 'Timeout', triggerAsyncId: 1, stack: null, createdAt: 0 },
    ],
    counts: { timer: 1, server: 1, other: 1, TCPWRAP: 2, Timeout: 1 },
    supported: { handles: true, resources: true },
  }

  test('renders handles, requests, resources and counts', () => {
    const report = formatReport(snapshot)
    expect(report).toContain('Process 4242 has been running for 1.23s')
    expect(report).toContain('Memory: rss=2MiB heap=1KiB/2KiB')
    expect(report).toContain('1. timer (timeout) timeout=5000')
    expect(report).toContain('2. server (Server)')
    expect(report).toContain('Active requests (1):')
    expect(report).toContain('TCPWRAP x2')
    expect(report).toContain('created at at connect (/app/net.js:10:5)')
    expect(report).toContain('Counts:')
  })

  test('honours stack and resource limits', () => {
    const report = formatReport(snapshot, { stacks: false, maxResources: 1 })
    expect(report).not.toContain('created at')
    expect(report).toContain('TCPWRAP x2')
    expect(report).not.toContain('Timeout x1')
  })

  test('explains an empty runtime', () => {
    const report = formatReport({
      ...snapshot,
      handles: [],
      requests: [],
      resources: [],
      counts: {},
    })
    expect(report).toContain('No active handles or requests')
  })

  test('whyIsNodeRunning writes to the provided stream', () => {
    const chunks: string[] = []
    const text = whyIsNodeRunning({
      stream: { write: (chunk: string) => void chunks.push(chunk) },
      handleSource: { getActiveHandles: () => [], getActiveRequests: () => [] },
      memory: () => ({ rss: 0, heapUsed: 0, heapTotal: 0, external: 0 }),
    })
    expect(chunks[0]).toContain('has been running for')
    expect(text).toBe(chunks[0]!.trimEnd())
  })
})

describe('diff', () => {
  test('reports added/removed handles and resources', () => {
    const base: Snapshot = {
      timestamp: 0,
      pid: 1,
      uptime: 1,
      memory: { rss: 0, heapUsed: 0, heapTotal: 0, external: 0 },
      handles: [
        { kind: 'timer', type: 'timeout', detail: { timeout: 1 } },
        { kind: 'socket', type: 'Socket', detail: {} },
      ],
      requests: [],
      resources: [{ asyncId: 1, type: 'TCPWRAP', triggerAsyncId: 0, stack: null, createdAt: 0 }],
      counts: { timer: 1, socket: 1, TCPWRAP: 1 },
      supported: { handles: true, resources: true },
    }
    const next: Snapshot = {
      ...base,
      handles: [
        { kind: 'socket', type: 'Socket', detail: {} },
        { kind: 'server', type: 'Server', detail: {} },
      ],
      resources: [
        { asyncId: 1, type: 'TCPWRAP', triggerAsyncId: 0, stack: null, createdAt: 0 },
        { asyncId: 2, type: 'Timeout', triggerAsyncId: 1, stack: null, createdAt: 1 },
      ],
      counts: { socket: 1, server: 1, TCPWRAP: 1, Timeout: 1 },
    }
    const result = diff(base, next)
    expect(result.handlesAdded.map((handle) => handle.kind)).toEqual(['server'])
    expect(result.handlesRemoved.map((handle) => handle.kind)).toEqual(['timer'])
    expect(result.resourcesAdded.map((resource) => resource.type)).toEqual(['Timeout'])
    expect(result.countsDelta).toEqual({ timer: -1, server: 1, Timeout: 1 })
  })

  test('handles duplicate handle kinds as multisets', () => {
    const timer = { kind: 'timer' as const, type: 'timeout', detail: {} }
    const snapshot = (handles: Snapshot['handles']): Snapshot => ({
      timestamp: 0,
      pid: 1,
      uptime: 0,
      memory: { rss: 0, heapUsed: 0, heapTotal: 0, external: 0 },
      handles,
      requests: [],
      resources: [],
      counts: {},
      supported: { handles: true, resources: true },
    })
    const result = diff(snapshot([timer, timer]), snapshot([timer, timer, timer]))
    expect(result.handlesAdded).toHaveLength(1)
    expect(result.handlesRemoved).toHaveLength(0)
  })
})
