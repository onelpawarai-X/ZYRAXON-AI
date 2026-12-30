// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createEffect, createRoot } from '@zyraxon-ai/own-reactive'
import {
  createEventBus,
  createEventBusCounter,
  createEventBusValue,
  forwardEvents,
} from '../src/index.ts'

type Events = {
  'user:login': { id: number }
  'user:logout': { id: number }
  'cart:add': { sku: string; qty: number }
}

describe('createEventBus', () => {
  test('delivers typed payloads and supports unsubscribe', () => {
    const bus = createRoot(() => createEventBus<Events>())
    const seen: number[] = []
    const off = bus.on('user:login', (payload) => seen.push(payload.id))
    bus.emit('user:login', { id: 1 })
    off()
    bus.emit('user:login', { id: 2 })
    expect(seen).toEqual([1])
    expect(bus.size).toBe(0)
  })

  test('once handlers fire exactly once', () => {
    const bus = createRoot(() => createEventBus<Events>())
    let calls = 0
    bus.once('cart:add', () => calls++)
    bus.emit('cart:add', { sku: 'a', qty: 1 })
    bus.emit('cart:add', { sku: 'a', qty: 1 })
    expect(calls).toBe(1)
  })

  test('wildcard listeners observe every event', () => {
    const bus = createRoot(() => createEventBus<Events>())
    const types: string[] = []
    bus.onAny((_payload, event) => types.push(String(event.type)))
    bus.emit('user:login', { id: 1 })
    bus.emit('user:logout', { id: 1 })
    expect(types).toEqual(['user:login', 'user:logout'])
  })

  test('handler errors are isolated by default', () => {
    const errors: unknown[] = []
    const bus = createRoot(() =>
      createEventBus<Events>({ onError: (error) => errors.push(error) }),
    )
    let reached = 0
    bus.on('user:login', () => {
      throw new Error('handler failed')
    })
    bus.on('user:login', () => reached++)
    bus.emit('user:login', { id: 1 })
    expect(errors.length).toBe(1)
    expect(reached).toBe(1)
  })

  test('history records recent events', () => {
    const bus = createRoot(() => createEventBus<Events>({ historyLimit: 2 }))
    bus.emit('user:login', { id: 1 })
    bus.emit('user:login', { id: 2 })
    bus.emit('user:login', { id: 3 })
    const history = bus.history('user:login')
    expect(history.length).toBe(2)
    expect((history.at(-1)!.payload as { id: number }).id).toBe(3)
  })

  test('emitAsync awaits async handlers in order', async () => {
    const bus = createRoot(() => createEventBus<Events>())
    const order: string[] = []
    bus.on('cart:add', async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      order.push('first')
    })
    bus.on('cart:add', () => order.push('second'))
    await bus.emitAsync('cart:add', { sku: 'x', qty: 1 })
    expect(order).toEqual(['first', 'second'])
  })

  test('clear and dispose remove listeners', () => {
    const bus = createRoot(() => createEventBus<Events>())
    let calls = 0
    bus.on('user:login', () => calls++)
    bus.clear('user:login')
    bus.emit('user:login', { id: 1 })
    expect(calls).toBe(0)
    bus.on('user:login', () => calls++)
    bus.dispose()
    bus.emit('user:login', { id: 1 })
    expect(calls).toBe(0)
  })

  test('scoped buses namespace their events', () => {
    const bus = createRoot(() => createEventBus<Record<string, unknown>>({ historyLimit: 10 }))
    const scoped = bus.scope('admin')
    const seen: unknown[] = []
    scoped.on('ping', (payload) => seen.push(payload))
    bus.emit('admin:ping', 'hello')
    expect(seen).toEqual(['hello'])
    scoped.emit('ping', 'back')
    expect(bus.history('admin:ping').length).toBe(2)
  })

  test('disposes with its owner', () => {
    let bus!: ReturnType<typeof createEventBus<Events>>
    let calls = 0
    const dispose = createRoot((d) => {
      bus = createEventBus<Events>()
      bus.on('user:login', () => calls++)
      return d
    })
    dispose()
    bus.emit('user:login', { id: 1 })
    expect(calls).toBe(0)
  })
})

describe('reactive helpers', () => {
  test('createEventBusValue mirrors the latest payload', () => {
    const bus = createRoot(() => createEventBus<Events>())
    const lastLogin = createRoot(() => createEventBusValue(bus, 'user:login', { initialValue: { id: 0 } }))
    const seen: number[] = []
    createRoot(() => createEffect(() => seen.push(lastLogin()!.id)))
    bus.emit('user:login', { id: 5 })
    expect(seen).toEqual([0, 5])
  })

  test('createEventBusCounter counts events', () => {
    const bus = createRoot(() => createEventBus<Events>())
    const logins = createRoot(() => createEventBusCounter(bus, 'user:login'))
    const total = createRoot(() => createEventBusCounter(bus))
    bus.emit('user:login', { id: 1 })
    bus.emit('cart:add', { sku: 'a', qty: 1 })
    expect(logins()).toBe(1)
    expect(total()).toBe(2)
  })

  test('forwardEvents maps between buses', () => {
    const source = createRoot(() => createEventBus<Events>())
    const target = createRoot(() => createEventBus<{ activity: string }>())
    const seen: string[] = []
    target.on('activity', (payload) => seen.push(payload))
    forwardEvents(source, target, (event) => ({ type: 'activity', payload: String(event.type) }))
    source.emit('cart:add', { sku: 'a', qty: 2 })
    expect(seen).toEqual(['cart:add'])
  })
})
