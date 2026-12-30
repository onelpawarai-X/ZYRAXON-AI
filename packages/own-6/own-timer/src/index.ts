// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createSignal, getOwner, onCleanup, untrack, type Accessor } from '@zyraxon-ai/own-reactive'

export interface TimerImpl {
  setTimeout: (handler: () => void, ms: number) => any
  clearTimeout: (id: any) => void
  now: () => number
}

const defaultImpl: TimerImpl = {
  setTimeout: (handler, ms) => globalThis.setTimeout(handler, ms) as any,
  clearTimeout: (id) => globalThis.clearTimeout(id),
  now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
}

let impl: TimerImpl = { ...defaultImpl }

/** Inject a clock (fake timers, tests, deterministic scheduling). */
export function setTimerImpl(patch: Partial<TimerImpl> | null): void {
  impl = patch ? { ...defaultImpl, ...patch } : { ...defaultImpl }
}

export function getTimerImpl(): TimerImpl {
  return impl
}

export interface TimeoutHandle {
  start: (ms?: number) => void
  stop: () => void
  restart: (ms?: number) => void
  readonly pending: boolean
  readonly remaining: number
}

/** One-shot timer with explicit lifecycle and remaining-time introspection. */
export function createTimeout(
  fn: () => void,
  ms: number,
  options?: { autoStart?: boolean },
): TimeoutHandle {
  let id: any = null
  let deadline = 0
  let pending = false
  const [pendingSignal, setPending] = createSignal(false)

  const stop = () => {
    if (id !== null) impl.clearTimeout(id)
    id = null
    if (pending) {
      pending = false
      setPending(false)
    }
  }

  const start = (delay = ms) => {
    stop()
    pending = true
    setPending(true)
    deadline = impl.now() + delay
    id = impl.setTimeout(() => {
      id = null
      pending = false
      setPending(false)
      fn()
    }, delay)
  }

  const restart = (delay = ms) => start(delay)

  if (options?.autoStart !== false) start()
  if (getOwner()) onCleanup(stop)

  return {
    start,
    stop,
    restart,
    get pending() {
      return pendingSignal()
    },
    get remaining() {
      return pending ? Math.max(0, deadline - impl.now()) : 0
    },
  }
}

export interface IntervalOptions {
  /** Run the callback immediately on start (default false). */
  immediate?: boolean
  /** Reactive switch; the interval pauses while `disabled()` is true. */
  disabled?: Accessor<boolean>
  /** Start on creation (default true). */
  autoStart?: boolean
}

export interface IntervalHandle {
  start: () => void
  stop: () => void
  toggle: () => void
  readonly running: boolean
  readonly ticks: number
}

/**
 * Drift-corrected interval. Deadlines are computed from the start time, so a
 * late timer tick does not push the whole schedule back.
 */
export function createInterval(
  fn: (tick: number) => void,
  ms: number,
  options?: IntervalOptions,
): IntervalHandle {
  let id: any = null
  let running = false
  let ticks = 0
  let startedAt = 0
  const [runningSignal, setRunning] = createSignal(false)
  const [ticksSignal, setTicks] = createSignal(0)

  const schedule = () => {
    const nextTick = ticks + 1
    const target = startedAt + nextTick * ms
    const delay = Math.max(0, target - impl.now())
    id = impl.setTimeout(() => {
      if (!running) return
      ticks = nextTick
      setTicks(ticks)
      fn(ticks)
      if (running) schedule()
    }, delay)
  }

  const start = () => {
    if (running) return
    if (options?.disabled?.()) return
    running = true
    setRunning(true)
    startedAt = impl.now()
    ticks = 0
    setTicks(0)
    if (options?.immediate) {
      fn(0)
      if (!running) return
    }
    schedule()
  }

  const stop = () => {
    if (id !== null) impl.clearTimeout(id)
    id = null
    running = false
    setRunning(false)
  }

  const toggle = () => (running ? stop() : start())

  if (options?.autoStart !== false) start()
  if (getOwner()) onCleanup(stop)

  return {
    start,
    stop,
    toggle,
    get running() {
      return runningSignal()
    },
    get ticks() {
      return ticksSignal()
    },
  }
}

export interface RafLoopHandle {
  start: () => void
  stop: () => void
  readonly running: boolean
}

export interface RafImpl {
  request: (cb: (time: number) => void) => any
  cancel: (id: any) => void
}

let rafImpl: RafImpl | null = null

/** Inject a requestAnimationFrame implementation (defaults to a timer at `fps`). */
export function setRafImpl(next: RafImpl | null): void {
  rafImpl = next
}

function resolveRaf(fps: number): RafImpl {
  if (rafImpl) return rafImpl
  const globalRaf = (globalThis as any).requestAnimationFrame
  if (typeof globalRaf === 'function') {
    return {
      request: (cb) => globalRaf(cb),
      cancel: (id) => (globalThis as any).cancelAnimationFrame?.(id),
    }
  }
  const frame = Math.max(1, Math.round(1000 / fps))
  return {
    request: (cb) => impl.setTimeout(() => cb(impl.now()), frame),
    cancel: (id) => impl.clearTimeout(id),
  }
}

/** Animation frame loop with delta time, backed by rAF or a timer fallback. */
export function createRafLoop(
  fn: (deltaMs: number, elapsedMs: number) => void,
  options?: { fps?: number; autoStart?: boolean },
): RafLoopHandle {
  const raf = resolveRaf(options?.fps ?? 60)
  let id: any = null
  let running = false
  let last = 0
  let startedAt = 0
  const [runningSignal, setRunning] = createSignal(false)

  const loop = (time: number) => {
    if (!running) return
    const delta = last === 0 ? 0 : time - last
    last = time
    fn(delta, time - startedAt)
    if (running) id = raf.request(loop)
  }

  const start = () => {
    if (running) return
    running = true
    setRunning(true)
    last = 0
    startedAt = impl.now()
    id = raf.request(loop)
  }

  const stop = () => {
    running = false
    setRunning(false)
    if (id !== null) raf.cancel(id)
    id = null
  }

  if (options?.autoStart !== false) start()
  if (getOwner()) onCleanup(stop)
  return {
    start,
    stop,
    get running() {
      return runningSignal()
    },
  }
}

export interface Countdown {
  readonly remaining: Accessor<number>
  readonly progress: Accessor<number>
  readonly expired: Accessor<boolean>
  start: (ms?: number) => void
  stop: () => void
  reset: (ms?: number) => void
}

/** Countdown driven by the injected clock, with progress in `0..1`. */
export function createCountdown(totalMs: number, options?: { intervalMs?: number; onEnd?: () => void }): Countdown {
  const intervalMs = options?.intervalMs ?? 100
  const [remaining, setRemaining] = createSignal(totalMs)
  const [duration, setDuration] = createSignal(totalMs)
  let deadline = 0
  let handle: IntervalHandle | null = null

  const stop = () => {
    handle?.stop()
    handle = null
  }

  const start = (ms = untrack(duration)) => {
    stop()
    setDuration(ms)
    deadline = impl.now() + ms
    setRemaining(ms)
    handle = createInterval(() => {
      const left = Math.max(0, deadline - impl.now())
      setRemaining(left)
      if (left <= 0) {
        stop()
        options?.onEnd?.()
      }
    }, intervalMs)
  }

  const reset = (ms = untrack(duration)) => {
    stop()
    setRemaining(ms)
    setDuration(ms)
  }

  if (getOwner()) onCleanup(stop)
  start(totalMs)

  return {
    remaining,
    progress: () => {
      const total = duration()
      return total === 0 ? 1 : Math.min(1, Math.max(0, 1 - remaining() / total))
    },
    expired: () => remaining() <= 0,
    start,
    stop,
    reset,
  }
}
