// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from 'bun:test'
import {
  AsyncLocalStorageContextManager,
  contextManager,
  createContext,
  createContextKey,
  createContextManager,
  register,
  ROOT_CONTEXT,
  unregister,
} from '../src/index.ts'
import { context, createContextKey as apiKey, getSpan, NonRecordingSpan, setSpan, TraceFlags } from '@zyraxon-ai/own-otel-api'

const requestKey = createContextKey<string>('request-id')

afterAll(() => {
  unregister()
})

describe('AsyncLocalStorageContextManager', () => {
  test('propagates the active context across awaits and timers', async () => {
    const manager = createContextManager()
    const ctx = ROOT_CONTEXT.setValue(requestKey, 'req-1')
    const seen: string[] = []
    await manager.with(ctx, async () => {
      seen.push(manager.active().getValue(requestKey)!)
      await new Promise((resolve) => setTimeout(resolve, 5))
      seen.push(manager.active().getValue(requestKey)!)
      await Promise.resolve()
      seen.push(manager.active().getValue(requestKey)!)
    })
    expect(seen).toEqual(['req-1', 'req-1', 'req-1'])
    expect(manager.active()).toBe(ROOT_CONTEXT)
    manager.disable()
  })

  test('nested with() restores the outer context', () => {
    const manager = createContextManager()
    const outer = ROOT_CONTEXT.setValue(requestKey, 'outer')
    const inner = ROOT_CONTEXT.setValue(requestKey, 'inner')
    manager.with(outer, () => {
      expect(manager.active().getValue(requestKey)).toBe('outer')
      manager.with(inner, () => {
        expect(manager.active().getValue(requestKey)).toBe('inner')
      })
      expect(manager.active().getValue(requestKey)).toBe('outer')
    })
    manager.disable()
  })

  test('bind freezes the context for callbacks', async () => {
    const manager = createContextManager()
    const ctx = ROOT_CONTEXT.setValue(requestKey, 'bound')
    const callback = manager.with(ctx, () => manager.bind(manager.active(), () => manager.active().getValue(requestKey)))
    expect(callback()).toBe('bound')
    const later = await new Promise((resolve) => setTimeout(() => resolve(callback()), 5))
    expect(later).toBe('bound')
    expect(manager.bind(ctx, 42)).toBe(42)
    manager.disable()
  })

  test('with() forwards thisArg and arguments', () => {
    const manager = createContextManager()
    const receiver = { factor: 3 }
    const result = manager.with(ROOT_CONTEXT, function (this: typeof receiver, value: number) {
      return this.factor * value
    }, receiver, 7)
    expect(result).toBe(21)
    manager.disable()
  })

  test('enable/disable toggles the global manager', () => {
    const manager = new AsyncLocalStorageContextManager()
    expect(manager.isEnabled).toBe(false)
    manager.enable()
    manager.enable()
    expect(manager.isEnabled).toBe(true)
    manager.disable()
    manager.disable()
    expect(manager.isEnabled).toBe(false)
  })
})

describe('global context', () => {
  test('context.active/with route through the registered manager', () => {
    register()
    const key = apiKey<string>('k')
    const ctx = createContext([[key as never, 'v']])
    const value = context.with(ctx, () => context.active().getValue(key))
    expect(value).toBe('v')
    expect(context.active()).toBe(ROOT_CONTEXT)
    unregister()
  })

  test('spans survive async boundaries through the context manager', async () => {
    register()
    const span = new NonRecordingSpan({
      traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
      spanId: '00f067aa0ba902b7',
      traceFlags: TraceFlags.SAMPLED,
    })
    const ctx = setSpan(ROOT_CONTEXT, span)
    const traceId = await context.with(ctx, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1))
      return getSpan(context.active())?.spanContext().traceId
    })
    expect(traceId).toBe(span.spanContext().traceId)
    unregister()
  })

  test('singleton register/unregister are idempotent', () => {
    register()
    register()
    expect(contextManager.isEnabled).toBe(true)
    unregister()
    unregister()
    expect(contextManager.isEnabled).toBe(false)
    expect(contextManager.getStore()).toBeUndefined()
  })
})
