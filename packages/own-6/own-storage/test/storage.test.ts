// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createEffect, createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import {
  createStorage,
  makePersisted,
  memoryStorage,
  resetStorageStats,
  storageStats,
  storageSync,
  type BroadcastChannelLike,
} from '../src/index.ts'

describe('createStorage', () => {
  test('reads, writes and removes values', () => {
    const api = memoryStorage()
    const [value, setValue, controls] = createRoot(() =>
      createStorage<{ count: number }>({ key: 'counter', api }),
    )
    expect(value()).toBeUndefined()
    setValue({ count: 1 })
    expect(api.getItem('counter')).toBe('{"count":1}')
    expect(value()).toEqual({ count: 1 })
    controls.reload()
    expect(value()).toEqual({ count: 1 })
    controls.remove()
    expect(value()).toBeUndefined()
    expect(api.getItem('counter')).toBeNull()
  })

  test('hydrates from existing data and supports prefixes', () => {
    const api = memoryStorage({ 'app:theme': '"dark"' })
    const [value] = createRoot(() => createStorage<string>({ key: 'theme', api, prefix: 'app' }))
    expect(value()).toBe('dark')
  })

  test('falls back on corrupt data and reports the error', () => {
    const api = memoryStorage({ broken: '{not json' })
    const errors: unknown[] = []
    const [value] = createRoot(() =>
      createStorage<number>({ key: 'broken', api, fallback: 7, onError: (error) => errors.push(error) }),
    )
    expect(value()).toBe(7)
    expect(errors.length).toBe(1)
  })

  test('honours TTL and evicts expired entries', () => {
    const api = memoryStorage()
    const [value, setValue] = createRoot(() =>
      createStorage<number>({ key: 'ttl', api, ttl: 20, fallback: 0 }),
    )
    setValue(5)
    expect(value()).toBe(5)
    const stored = api.getItem('ttl')!
    expect(stored).toContain('"exp"')
    // Simulate time travel by rewriting the envelope with a past expiry.
    api.setItem('ttl', JSON.stringify({ v: 5, exp: Date.now() - 1000 }))
    const [reloaded] = createRoot(() => createStorage<number>({ key: 'ttl', api, fallback: 0 }))
    expect(reloaded()).toBe(0)
    expect(storageStats().evictions).toBeGreaterThan(0)
  })

  test('notifies effects and supports updater functions', () => {
    const api = memoryStorage()
    const seen: Array<number | undefined> = []
    const [read, setValue] = createRoot(() => {
      const storage = createStorage<number>({ key: 'n', api, fallback: 0 })
      createEffect(() => seen.push(storage[0]()))
      return storage
    })
    setValue(2)
    setValue((prev) => (prev ?? 0) + 3)
    expect(seen).toEqual([0, 2, 5])
    expect(api.getItem('n')).toBe('5')
  })

  test('quota errors are contained', () => {
    const failing = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota exceeded')
      },
      removeItem: () => {},
    }
    const errors: unknown[] = []
    const [, setValue] = createRoot(() =>
      createStorage<string>({ key: 'q', api: failing, onError: (error) => errors.push(error) }),
    )
    expect(() => setValue('x')).not.toThrow()
    expect((errors[0] as Error).message).toBe('quota exceeded')
  })
})

describe('makePersisted', () => {
  test('writes through and restores on reload', () => {
    const api = memoryStorage()
    resetStorageStats()
    const [read, write, controls] = createRoot(() => {
      const [value, setValue] = createSignal('initial')
      return makePersisted([value, setValue], { key: 'persisted', api })
    })
    expect(read()).toBe('initial')
    expect(api.getItem('persisted')).toBe('"initial"')
    write('changed')
    expect(api.getItem('persisted')).toBe('"changed"')
    controls.remove()
    expect(storageStats().writes).toBeGreaterThan(0)
  })

  test('merge option reconciles stored and initial values', () => {
    const api = memoryStorage({ merged: '{"a":1}' })
    const [read] = createRoot(() => {
      const [value, setValue] = createSignal({ a: 0, b: 2 })
      return makePersisted([value, setValue], {
        key: 'merged',
        api,
        merge: (stored, initial) => ({ ...initial, ...stored }),
      })
    })
    expect(read()).toEqual({ a: 1, b: 2 })
  })
})

describe('storageSync', () => {
  test('broadcasts and applies remote writes', () => {
    const api = memoryStorage()
    const messages: any[] = []
    const channel: BroadcastChannelLike = {
      onmessage: null,
      postMessage: (message) => messages.push(message),
      close: () => {},
    }
    const sync = createRoot(() => storageSync({ key: 'shared', api, channel }))
    sync.send('hello')
    expect(messages).toEqual([{ key: 'shared', value: 'hello' }])
    const seen: unknown[] = []
    sync.subscribe((value) => seen.push(value))
    channel.onmessage!({ data: { key: 'shared', value: 'remote' } })
    expect(api.getItem('shared')).toBe('remote')
    expect(seen).toEqual(['remote'])
    sync.close()
  })
})
