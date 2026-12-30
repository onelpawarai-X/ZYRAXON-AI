// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createRoot } from '@zyraxon-ai/own-reactive'
import {
  createDebounced,
  createThrottled,
  debounce,
  debouncedPromise,
  scheduleIdle,
  throttle,
} from '../src/index.ts'

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

describe('debounce', () => {
  test('collapses rapid calls into one trailing call', async () => {
    const calls: number[] = []
    const fn = debounce((value: number) => calls.push(value), 20)
    fn(1)
    fn(2)
    fn(3)
    expect(calls).toEqual([])
    expect(fn.pending()).toBe(true)
    await wait(40)
    expect(calls).toEqual([3])
    expect(fn.pending()).toBe(false)
  })

  test('flush runs the pending call immediately', async () => {
    const calls: string[] = []
    const fn = debounce((value: string) => calls.push(value), 50)
    fn('a')
    fn.flush()
    expect(calls).toEqual(['a'])
    await wait(60)
    expect(calls).toEqual(['a'])
  })

  test('cancel drops the pending call', async () => {
    const calls: string[] = []
    const fn = debounce((value: string) => calls.push(value), 20)
    fn('a')
    fn.cancel()
    await wait(40)
    expect(calls).toEqual([])
  })

  test('leading edge fires immediately', async () => {
    const calls: string[] = []
    const fn = debounce((value: string) => calls.push(value), 20, { leading: true })
    fn('a')
    expect(calls).toEqual(['a'])
    fn('b')
    await wait(40)
    expect(calls).toEqual(['a', 'b'])
  })

  test('maxWait guarantees a call under sustained load', async () => {
    const calls: number[] = []
    const fn = debounce((value: number) => calls.push(value), 10, { maxWait: 30 })
    for (let i = 0; i < 6; i++) {
      fn(i)
      await wait(12)
    }
    await wait(40)
    expect(calls.length).toBeGreaterThanOrEqual(2)
    expect(calls.at(-1)).toBe(5)
  })

  test('createDebounced cancels on dispose', async () => {
    const calls: string[] = []
    const dispose = createRoot((d) => {
      const fn = createDebounced((value: string) => calls.push(value), 20)
      fn('x')
      return d
    })
    dispose()
    await wait(40)
    expect(calls).toEqual([])
  })

  test('debouncedPromise resolves with the debounced result', async () => {
    let calls = 0
    const fn = debouncedPromise(async (value: number) => {
      calls++
      return value * 2
    }, 10)
    const [first, second] = await Promise.all([fn(1), fn(5)])
    expect(calls).toBe(1)
    expect(first).toBe(10)
    expect(second).toBe(10)
  })
})

describe('throttle', () => {
  test('limits calls and delivers the trailing call', async () => {
    const calls: number[] = []
    const fn = throttle((value: number) => calls.push(value), 30)
    fn(1)
    fn(2)
    fn(3)
    expect(calls).toEqual([1])
    await wait(50)
    expect(calls).toEqual([1, 3])
  })

  test('trailing:false drops intermediate calls', async () => {
    const calls: number[] = []
    const fn = throttle((value: number) => calls.push(value), 20, { trailing: false })
    fn(1)
    fn(2)
    await wait(40)
    expect(calls).toEqual([1])
  })

  test('cancel resets the throttle window', async () => {
    const calls: number[] = []
    const fn = throttle((value: number) => calls.push(value), 30)
    fn(1)
    fn.cancel()
    await wait(40)
    fn(2)
    expect(calls).toEqual([1, 2])
  })

  test('createThrottled cleans up with the owner', async () => {
    const calls: number[] = []
    const dispose = createRoot((d) => {
      const fn = createThrottled((value: number) => calls.push(value), 20)
      fn(1)
      fn(2)
      return d
    })
    dispose()
    await wait(40)
    expect(calls).toEqual([1])
  })
})

describe('scheduleIdle', () => {
  test('runs the callback and can be cancelled', async () => {
    let runs = 0
    scheduleIdle(() => runs++)
    await wait(10)
    expect(runs).toBe(1)
    const cancel = scheduleIdle(() => runs++)
    cancel()
    await wait(10)
    expect(runs).toBe(1)
  })
})
