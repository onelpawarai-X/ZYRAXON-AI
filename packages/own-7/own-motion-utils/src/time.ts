// Copyright (c) 2027 onelpawarai. All rights reserved.

export type FrameCallback = (time: number, delta: number) => void
export type TimerCallback = () => void

export interface TimerHandle {
  readonly id: number
}

export interface FrameHandle {
  readonly id: number
}

export interface Clock {
  now(): number
  setTimeout(callback: TimerCallback, delayMs: number): TimerHandle
  clearTimeout(handle: TimerHandle): void
  requestFrame(callback: FrameCallback): FrameHandle
  cancelFrame(handle: FrameHandle): void
}

interface ScheduledTimer {
  id: number
  time: number
  callback: TimerCallback
  frame: boolean
}

export interface ManualClockOptions {
  start?: number
  /** Simulated duration of one animation frame, in milliseconds. */
  frameDuration?: number
}

export interface ManualClock extends Clock {
  advance(ms: number): void
  flush(): void
  pending(): number
  readonly frameDuration: number
  readonly time: number
}

/** Deterministic clock for tests and server-side rendering pipelines. */
export function createManualClock(options: ManualClockOptions = {}): ManualClock {
  let now = options.start ?? 0
  const frameDuration = options.frameDuration ?? 16
  let nextId = 1
  const timers = new Map<number, ScheduledTimer>()
  const frames = new Map<number, ScheduledTimer>()
  let lastFrameTime = now

  const schedule = (
    collection: Map<number, ScheduledTimer>,
    callback: (time: number, delta: number) => void,
    delay: number,
    frame: boolean,
  ): number => {
    const id = nextId++
    collection.set(id, {
      id,
      time: now + Math.max(0, delay),
      frame,
      callback: () => callback(now, now - lastFrameTime),
    })
    return id
  }

  const nextDue = (limit: number): ScheduledTimer | undefined => {
    let best: ScheduledTimer | undefined
    for (const timer of timers.values()) {
      if (timer.time > limit) continue
      if (!best || timer.time < best.time || (timer.time === best.time && timer.id < best.id)) best = timer
    }
    return best
  }

  const clock: ManualClock = {
    frameDuration,
    get time() {
      return now
    },
    now: () => now,
    setTimeout(callback, delayMs) {
      return { id: schedule(timers, callback, delayMs, false) }
    },
    clearTimeout(handle) {
      timers.delete(handle.id)
    },
    requestFrame(callback) {
      return { id: schedule(frames, callback, frameDuration, true) }
    },
    cancelFrame(handle) {
      frames.delete(handle.id)
    },
    advance(ms) {
      const target = now + Math.max(0, ms)
      let guard = 0
      for (;;) {
        if (guard++ > 1_000_000) throw new Error("ManualClock.advance exceeded the scheduling budget")
        const timer = nextDue(target)
        const frame = nextFrame(target)
        if (!timer && !frame) break
        if (timer && (!frame || timer.time <= frame.time)) {
          now = timer.time
          timers.delete(timer.id)
          timer.callback()
          continue
        }
        now = frame!.time
        frames.delete(frame!.id)
        lastFrameTime = now
        frame!.callback()
      }
      now = target
    },
    flush() {
      let guard = 0
      while (timers.size > 0 || frames.size > 0) {
        if (guard++ > 100_000) throw new Error("ManualClock.flush exceeded the scheduling budget")
        const timer = nextDue(Infinity)
        const frame = nextFrame(Infinity)
        if (timer && (!frame || timer.time <= frame.time)) {
          now = Math.max(now, timer.time)
          timers.delete(timer.id)
          timer.callback()
          continue
        }
        now = Math.max(now, frame!.time)
        frames.delete(frame!.id)
        lastFrameTime = now
        frame!.callback()
      }
    },
    pending() {
      return timers.size + frames.size
    },
  }

  function nextFrame(limit: number): ScheduledTimer | undefined {
    let best: ScheduledTimer | undefined
    for (const frame of frames.values()) {
      if (frame.time > limit) continue
      if (!best || frame.time < best.time || (frame.time === best.time && frame.id < best.id)) best = frame
    }
    return best
  }

  return clock
}

export interface HostClockOptions {
  frameDuration?: number
}

/** Real clock backed by `performance.now`, `setTimeout` and `requestAnimationFrame` when present. */
export function createHostClock(options: HostClockOptions = {}): Clock {
  const fallbackFrame = options.frameDuration ?? 16
  const nowFn = (): number =>
    typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now()
  const hasRaf = typeof globalThis.requestAnimationFrame === "function"
  const timers = new Map<number, ReturnType<typeof setTimeout>>()
  const frames = new Map<number, ReturnType<typeof setTimeout> | number>()
  let nextId = 1
  let lastFrame = nowFn()

  return {
    now: nowFn,
    setTimeout(callback, delayMs) {
      const id = nextId++
      timers.set(id, setTimeout(callback, delayMs))
      return { id }
    },
    clearTimeout(handle) {
      const timer = timers.get(handle.id)
      if (timer !== undefined) clearTimeout(timer)
      timers.delete(handle.id)
    },
    requestFrame(callback) {
      const id = nextId++
      if (hasRaf) {
        const raf = globalThis.requestAnimationFrame((time) => {
          frames.delete(id)
          lastFrame = time
          callback(time, time - lastFrame)
        })
        frames.set(id, raf as unknown as number)
      } else {
        const timer = setTimeout(() => {
          frames.delete(id)
          const time = nowFn()
          lastFrame = time
          callback(time, time - lastFrame)
        }, fallbackFrame)
        frames.set(id, timer)
      }
      return { id }
    },
    cancelFrame(handle) {
      const frame = frames.get(handle.id)
      if (frame !== undefined) {
        if (hasRaf) globalThis.cancelAnimationFrame(frame as number)
        else clearTimeout(frame as ReturnType<typeof setTimeout>)
      }
      frames.delete(handle.id)
    },
  }
}

/** Runs every subscriber inside one clock frame so N animations cost one tick. */
export class FrameScheduler {
  readonly clock: Clock
  private subscribers = new Set<FrameCallback>()
  private handle: FrameHandle | null = null
  private lastTime = 0
  private frame = 0
  private paused = false

  constructor(clock: Clock = createHostClock()) {
    this.clock = clock
    this.lastTime = clock.now()
  }

  get running(): boolean {
    return this.handle !== null
  }

  get frameCount(): number {
    return this.frame
  }

  add(callback: FrameCallback): () => void {
    this.subscribers.add(callback)
    this.start()
    return () => this.remove(callback)
  }

  remove(callback: FrameCallback): void {
    this.subscribers.delete(callback)
    if (this.subscribers.size === 0) this.stop()
  }

  pause(): void {
    this.paused = true
    this.stop()
  }

  resume(): void {
    this.paused = false
    if (this.subscribers.size > 0) this.start()
  }

  start(): void {
    if (this.handle !== null || this.paused || this.subscribers.size === 0) return
    this.lastTime = this.clock.now()
    this.handle = this.clock.requestFrame(this.tick)
  }

  stop(): void {
    if (this.handle === null) return
    this.clock.cancelFrame(this.handle)
    this.handle = null
  }

  private tick = (time: number): void => {
    this.handle = null
    const delta = Math.max(0, time - this.lastTime)
    this.lastTime = time
    this.frame += 1
    for (const callback of [...this.subscribers]) callback(time, delta)
    if (this.subscribers.size > 0 && !this.paused) this.handle = this.clock.requestFrame(this.tick)
  }
}

export function throttle<Args extends unknown[]>(
  fn: (...args: Args) => void,
  waitMs: number,
  clock: Clock,
): (...args: Args) => void {
  let last = -Infinity
  let pendingArgs: Args | null = null
  let timer: TimerHandle | null = null
  const invoke = (): void => {
    last = clock.now()
    timer = null
    const args = pendingArgs
    pendingArgs = null
    if (args) fn(...args)
  }
  return (...args: Args) => {
    const elapsed = clock.now() - last
    if (elapsed >= waitMs) {
      pendingArgs = null
      if (timer) {
        clock.clearTimeout(timer)
        timer = null
      }
      last = clock.now()
      fn(...args)
      return
    }
    pendingArgs = args
    if (timer) return
    timer = clock.setTimeout(invoke, waitMs - elapsed)
  }
}

export function debounce<Args extends unknown[]>(
  fn: (...args: Args) => void,
  waitMs: number,
  clock: Clock,
): (...args: Args) => void {
  let timer: TimerHandle | null = null
  return (...args: Args) => {
    if (timer) clock.clearTimeout(timer)
    timer = clock.setTimeout(() => {
      timer = null
      fn(...args)
    }, waitMs)
  }
}

export interface DelayedHandle {
  promise: Promise<void>
  cancel(): void
}

export function delay(ms: number, clock: Clock = createHostClock()): DelayedHandle {
  let timer: TimerHandle | null = null
  let rejectFn: ((reason: unknown) => void) | null = null
  const promise = new Promise<void>((resolve, reject) => {
    rejectFn = reject
    timer = clock.setTimeout(() => {
      timer = null
      resolve()
    }, ms)
  })
  return {
    promise,
    cancel() {
      if (timer) clock.clearTimeout(timer)
      timer = null
      rejectFn?.(new Error("delay cancelled"))
    },
  }
}

export class Stopwatch {
  private startedAt: number | null = null
  private elapsed = 0
  constructor(private readonly clock: Clock = createHostClock()) {}

  start(): this {
    if (this.startedAt === null) this.startedAt = this.clock.now()
    return this
  }

  stop(): number {
    if (this.startedAt !== null) {
      this.elapsed += this.clock.now() - this.startedAt
      this.startedAt = null
    }
    return this.elapsed
  }

  reset(): this {
    this.startedAt = null
    this.elapsed = 0
    return this
  }

  read(): number {
    return this.elapsed + (this.startedAt === null ? 0 : this.clock.now() - this.startedAt)
  }
}

/** Recent-velocity estimator used by drag and spring hand-off logic. */
export class VelocityTracker {
  private samples: Array<{ time: number; value: number }> = []
  constructor(
    private readonly windowMs = 100,
    private readonly maxSamples = 8,
  ) {}

  add(value: number, time: number): void {
    this.samples.push({ value, time })
    if (this.samples.length > this.maxSamples) this.samples.shift()
    const cutoff = time - this.windowMs * 4
    while (this.samples.length > 1 && this.samples[0]!.time < cutoff) this.samples.shift()
  }

  reset(): void {
    this.samples = []
  }

  velocity(fallback = 0): number {
    if (this.samples.length < 2) return fallback
    const newest = this.samples[this.samples.length - 1]!
    let totalWeight = 0
    let total = 0
    for (let i = this.samples.length - 1; i > 0; i--) {
      const current = this.samples[i]!
      const previous = this.samples[i - 1]!
      const dt = current.time - previous.time
      if (dt <= 0) continue
      const age = newest.time - current.time
      const weight = Math.max(0, 1 - age / this.windowMs)
      if (weight <= 0) continue
      total += ((current.value - previous.value) / dt) * 1000 * weight
      totalWeight += weight
    }
    return totalWeight === 0 ? fallback : total / totalWeight
  }
}
