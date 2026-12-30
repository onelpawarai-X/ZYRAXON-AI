// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createRoot, createSignal } from '@zyraxon-ai/own-reactive'
import {
  createCountdown,
  createInterval,
  createRafLoop,
  createTimeout,
  setRafImpl,
  setTimerImpl,
  type TimerImpl,
} from '../src/index.ts'

/** Deterministic clock implementing the injected timer contract. */
class ManualClock {
  time = 0
  private nextId = 1
  private timers = new Map<number, { at: number; handler: () => void }>()
  impl: TimerImpl = {
    setTimeout: (handler, ms) => {
      const id = this.nextId++
      this.timers.set(id, { at: this.time + ms, handler })
      return id
    },
    clearTimeout: (id) => {
      this.timers.delete(id)
    },
    now: () => this.time,
  }
  advance(ms: number) {
    const target = this.time + ms
    for (;;) {
      const due = [...this.timers.entries()]
        .filter(([, timer]) => timer.at <= target)
        .sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      this.timers.delete(due[0])
      this.time = due[1].at
      due[1].handler()
    }
    this.time = target
  }
  get size() {
    return this.timers.size
  }
}

describe('createTimeout', () => {
  test('fires once after the delay', () => {
    const clock = new ManualClock()
    setTimerImpl(clock.impl)
    let fired = 0
    const timeout = createTimeout(() => fired++, 100)
    expect(timeout.pending).toBe(true)
    clock.advance(99)
    expect(fired).toBe(0)
    clock.advance(1)
    expect(fired).toBe(1)
    expect(timeout.pending).toBe(false)
    clock.advance(500)
    expect(fired).toBe(1)
  })

  test('stop prevents firing and restart reschedules', () => {
    const clock = new ManualClock()
    setTimerImpl(clock.impl)
    let fired = 0
    const timeout = createTimeout(() => fired++, 50, { autoStart: false })
    expect(timeout.pending).toBe(false)
    timeout.start()
    clock.advance(20)
    timeout.stop()
    clock.advance(100)
    expect(fired).toBe(0)
    timeout.restart(10)
    clock.advance(10)
    expect(fired).toBe(1)
  })

  test('remaining time is reported', () => {
    const clock = new ManualClock()
    setTimerImpl(clock.impl)
    const timeout = createTimeout(() => {}, 100)
    clock.advance(30)
    expect(timeout.remaining).toBe(70)
  })
})

describe('createInterval', () => {
  test('ticks on schedule and can be stopped', () => {
    const clock = new ManualClock()
    setTimerImpl(clock.impl)
    const ticks: number[] = []
    const interval = createRoot(() => createInterval((tick) => ticks.push(tick), 100))
    clock.advance(350)
    expect(ticks).toEqual([1, 2, 3])
    expect(interval.ticks).toBe(3)
    interval.stop()
    clock.advance(500)
    expect(ticks.length).toBe(3)
    expect(interval.running).toBe(false)
  })

  test('immediate option runs synchronously and toggle restarts', () => {
    const clock = new ManualClock()
    setTimerImpl(clock.impl)
    const seen: number[] = []
    const interval = createRoot(() => createInterval((tick) => seen.push(tick), 100, { immediate: true }))
    expect(seen).toEqual([0])
    clock.advance(100)
    expect(seen).toEqual([0, 1])
    interval.toggle()
    expect(interval.running).toBe(false)
    interval.toggle()
    clock.advance(100)
    expect(seen).toEqual([0, 1, 0, 1])
  })

  test('drift correction keeps the cadence after a late tick', () => {
    const clock = new ManualClock()
    setTimerImpl(clock.impl)
    const ticks: number[] = []
    createRoot(() => createInterval(() => ticks.push(clock.time), 100))
    clock.time = 250
    clock.advance(0)
    expect(ticks).toEqual([100, 200])
    clock.advance(100)
    expect(ticks).toEqual([100, 200, 300])
  })

  test('disabled accessor prevents auto start', () => {
    const clock = new ManualClock()
    setTimerImpl(clock.impl)
    const [disabled] = createSignal(true)
    const ticks: number[] = []
    const interval = createRoot(() => createInterval(() => ticks.push(1), 50, { disabled }))
    clock.advance(200)
    expect(ticks).toEqual([])
    interval.start()
    expect(interval.running).toBe(false)
  })

  test('disposes with its owner', () => {
    const clock = new ManualClock()
    setTimerImpl(clock.impl)
    const ticks: number[] = []
    const dispose = createRoot((d) => {
      createInterval(() => ticks.push(1), 100)
      return d
    })
    clock.advance(100)
    dispose()
    clock.advance(300)
    expect(ticks.length).toBe(1)
    expect(clock.size).toBe(0)
  })
})

describe('createRafLoop', () => {
  test('uses the injected raf implementation', () => {
    const clock = new ManualClock()
    setTimerImpl(clock.impl)
    const frames: number[] = []
    let scheduled: ((time: number) => void) | null = null
    setRafImpl({
      request: (cb) => {
        scheduled = cb
        return 1
      },
      cancel: () => {
        scheduled = null
      },
    })
    const loop = createRoot(() => createRafLoop((delta) => frames.push(delta)))
    expect(loop.running).toBe(true)
    scheduled!(16)
    scheduled!(32)
    expect(frames).toEqual([0, 16])
    loop.stop()
    expect(loop.running).toBe(false)
    setRafImpl(null)
  })

  test('falls back to timer frames when raf is missing', () => {
    const clock = new ManualClock()
    setTimerImpl(clock.impl)
    setRafImpl(null)
    const frames: number[] = []
    createRoot(() => createRafLoop((delta) => frames.push(delta), { fps: 10 }))
    clock.advance(100)
    expect(frames.length).toBe(1)
  })
})

describe('createCountdown', () => {
  test('counts down and reports expiry', () => {
    const clock = new ManualClock()
    setTimerImpl(clock.impl)
    let ended = 0
    const countdown = createRoot(() =>
      createCountdown(1000, { intervalMs: 100, onEnd: () => ended++ }),
    )
    expect(countdown.remaining()).toBe(1000)
    expect(countdown.progress()).toBe(0)
    clock.advance(500)
    expect(countdown.remaining()).toBe(500)
    expect(countdown.progress()).toBeCloseTo(0.5, 5)
    clock.advance(500)
    expect(countdown.expired()).toBe(true)
    expect(ended).toBe(1)
    countdown.reset(200)
    expect(countdown.remaining()).toBe(200)
    expect(countdown.expired()).toBe(false)
  })
})
