// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import {
  count,
  createEmitter,
  emitExit,
  EXIT_SIGNALS,
  load,
  metrics,
  onExit,
  reset,
  signals,
  unload,
} from '../src/index.ts'

afterEach(() => {
  reset()
})

describe('createEmitter', () => {
  test('invokes listeners in order with alwaysLast at the end', async () => {
    const emitter = createEmitter()
    const order: string[] = []
    emitter.onExit(() => void order.push('first'))
    emitter.onExit(() => void order.push('last'), { alwaysLast: true })
    emitter.onExit(() => void order.push('second'))
    const info = await emitter.emit(0, null)
    expect(order).toEqual(['first', 'second', 'last'])
    expect(info).toEqual({ code: 0, signal: null, timedOut: 0, listeners: 3 })
    expect(emitter.metrics().invocations).toBe(3)
  })

  test('filters listeners by signal and never calls signal hooks on plain exit', async () => {
    const emitter = createEmitter()
    const seen: Array<string | null> = []
    emitter.onExit((_code, signal) => void seen.push(signal), { signal: 'SIGTERM' })
    emitter.onExit(() => void seen.push('any'))
    await emitter.emit(0, null)
    expect(seen).toEqual(['any'])
    await emitter.emit(null, 'SIGTERM')
    expect(seen).toEqual(['any', 'SIGTERM', 'any'])
  })

  test('once listeners are removed after the first call', async () => {
    const emitter = createEmitter()
    let calls = 0
    emitter.onExit(() => void calls++, { once: true })
    expect(emitter.count()).toBe(1)
    await emitter.emit(0, null)
    await emitter.emit(1, null)
    expect(calls).toBe(1)
    expect(emitter.count()).toBe(0)
  })

  test('unsubscribe prevents later invocation', async () => {
    const emitter = createEmitter()
    let calls = 0
    const off = emitter.onExit(() => void calls++)
    off()
    off()
    await emitter.emit(0, null)
    expect(calls).toBe(0)
    expect(emitter.count()).toBe(0)
  })

  test('awaits async listeners and counts drain timeouts', async () => {
    const emitter = createEmitter()
    const events: string[] = []
    emitter.onExit(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      events.push('slow')
    })
    emitter.onExit(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
      events.push('too-slow')
    }, { timeout: 10 })
    emitter.onExit(() => void events.push('sync'))
    const info = await emitter.emit(null, 'SIGINT')
    expect(info.timedOut).toBe(1)
    expect(info.listeners).toBe(3)
    expect(events).toEqual(['slow', 'sync'])
    expect(emitter.metrics().timeouts).toBe(1)
  })

  test('listener errors do not stop the chain', async () => {
    const emitter = createEmitter()
    const events: string[] = []
    emitter.onExit(() => {
      throw new Error('boom')
    })
    emitter.onExit(() => void events.push('after'))
    await emitter.emit(0, null)
    expect(events).toEqual(['after'])
    expect(emitter.metrics().errors).toBe(1)
  })

  test('re-entrant emits are ignored', async () => {
    const emitter = createEmitter()
    let nested: Awaited<ReturnType<typeof emitter.emit>> | undefined
    emitter.onExit(async () => {
      nested = await emitter.emit(9, null)
    })
    const info = await emitter.emit(0, null)
    expect(info.code).toBe(0)
    expect(nested?.code).toBe(0)
  })
})

describe('global emitter', () => {
  test('onExit/emitExit/count/metrics work without installing handlers', async () => {
    let seenCode: number | null = -1
    onExit((code) => {
      seenCode = code
    })
    expect(count()).toBe(1)
    const info = await emitExit(3, null)
    expect(seenCode).toBe(3)
    expect(info.listeners).toBe(1)
    expect(metrics().emissions).toBe(1)
    expect(signals()).toEqual([...EXIT_SIGNALS])
  })

  test('load is idempotent and unload removes handlers', () => {
    load()
    load()
    const before = process.listenerCount('SIGTERM')
    expect(before).toBeGreaterThan(0)
    unload()
    expect(process.listenerCount('SIGTERM')).toBe(before - 1)
    expect(process.listenerCount('exit')).toBe(0)
  })

  test('reset clears listeners and counters', async () => {
    onExit(() => {})
    await emitExit(0, null)
    reset()
    expect(count()).toBe(0)
    expect(metrics().emissions).toBe(0)
    const info = await emitExit(0, null)
    expect(info.listeners).toBe(0)
  })
})
