// Copyright (c) 2027 onelpawarai. All rights reserved.

import { getOwner, onCleanup } from '@zyraxon-ai/own-reactive'

export interface DebouncedFunction<T extends (...args: any[]) => any> {
  (...args: Parameters<T>): void
  cancel: () => void
  flush: () => void
  pending: () => boolean
}

export interface DebounceOptions {
  /** Fire on the leading edge instead of waiting for quiet. */
  leading?: boolean
  /** Guarantee the callback runs at least every `maxWait` ms. */
  maxWait?: number
}

/**
 * Trailing-edge debounce with optional leading call and max-wait guarantee.
 * `flush()` runs the pending call immediately, `cancel()` drops it.
 */
export function debounce<T extends (...args: any[]) => any>(
  fn: T,
  ms: number,
  options?: DebounceOptions,
): DebouncedFunction<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastArgs: Parameters<T> | null = null
  let lastCall = 0
  let lastInvoke = 0

  const clear = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  const invoke = () => {
    const args = lastArgs
    lastArgs = null
    clear()
    if (!args) return
    lastInvoke = Date.now()
    fn(...args)
  }

  const debounced = ((...args: Parameters<T>) => {
    const now = Date.now()
    const isFirst = lastCall === 0
    lastCall = now
    lastArgs = args
    if (options?.leading && isFirst) {
      lastInvoke = now
      const leadingArgs = args
      lastArgs = null
      fn(...leadingArgs)
    }
    const maxWait = options?.maxWait
    if (maxWait !== undefined && now - lastInvoke >= maxWait) {
      invoke()
      return
    }
    clear()
    const delay = maxWait !== undefined ? Math.min(ms, Math.max(0, lastInvoke + maxWait - now)) : ms
    timer = setTimeout(invoke, delay)
  }) as DebouncedFunction<T>

  debounced.cancel = () => {
    clear()
    lastArgs = null
    lastCall = 0
  }
  debounced.flush = () => {
    if (timer !== null || lastArgs) invoke()
  }
  debounced.pending = () => lastArgs !== null
  return debounced
}

export interface ThrottledFunction<T extends (...args: any[]) => any> {
  (...args: Parameters<T>): void
  cancel: () => void
}

export interface ThrottleOptions {
  /** Call on the leading edge (default true). */
  leading?: boolean
  /** Call on the trailing edge with the last arguments (default true). */
  trailing?: boolean
}

/** Rate-limits calls to at most one per `ms`, with leading/trailing control. */
export function throttle<T extends (...args: any[]) => any>(
  fn: T,
  ms: number,
  options?: ThrottleOptions,
): ThrottledFunction<T> {
  const leading = options?.leading ?? true
  const trailing = options?.trailing ?? true
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastArgs: Parameters<T> | null = null
  let lastRun = 0

  const clear = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  const call = (args: Parameters<T>) => {
    clear()
    lastRun = Date.now()
    lastArgs = null
    fn(...args)
  }

  const scheduleTrailing = (delay: number) => {
    if (timer !== null) return
    timer = setTimeout(() => {
      timer = null
      const pending = lastArgs
      if (pending) call(pending)
    }, Math.max(0, delay))
  }

  const throttled = ((...args: Parameters<T>) => {
    lastArgs = args
    if (lastRun === 0) {
      if (leading) call(args)
      else if (trailing) scheduleTrailing(ms)
      return
    }
    const elapsed = Date.now() - lastRun
    if (elapsed >= ms) {
      call(args)
      return
    }
    if (trailing) scheduleTrailing(ms - elapsed)
  }) as ThrottledFunction<T>

  throttled.cancel = () => {
    clear()
    lastArgs = null
    lastRun = 0
  }
  return throttled
}

export interface IdleOptions {
  timeout?: number
}

/**
 * Run work when the runtime is idle (requestIdleCallback when available,
 * otherwise a timeout). Returns a canceller.
 */
export function scheduleIdle(fn: () => void, options?: IdleOptions): () => void {
  const globalIdle = (globalThis as any).requestIdleCallback
  if (typeof globalIdle === 'function') {
    const id = globalIdle(() => fn(), { timeout: options?.timeout ?? 1000 })
    return () => (globalThis as any).cancelIdleCallback?.(id)
  }
  const id = setTimeout(fn, 0)
  return () => clearTimeout(id)
}

/** Owner-aware debounce: cancelled automatically when the scope is disposed. */
export function createDebounced<T extends (...args: any[]) => any>(
  fn: T,
  ms: number,
  options?: DebounceOptions,
): DebouncedFunction<T> {
  const debounced = debounce(fn, ms, options)
  if (getOwner()) onCleanup(() => debounced.cancel())
  return debounced
}

/** Owner-aware throttle: cancelled automatically when the scope is disposed. */
export function createThrottled<T extends (...args: any[]) => any>(
  fn: T,
  ms: number,
  options?: ThrottleOptions,
): ThrottledFunction<T> {
  const throttled = throttle(fn, ms, options)
  if (getOwner()) onCleanup(() => throttled.cancel())
  return throttled
}

/** Promise-based debounce: every caller in the window resolves with the last result. */
export function debouncedPromise<T extends (...args: any[]) => any>(
  fn: T,
  ms: number,
): (...args: Parameters<T>) => Promise<Awaited<ReturnType<T>>> {
  let resolvers: ((value: Awaited<ReturnType<T>>) => void)[] = []
  const runner = debounce((...args: Parameters<T>) => {
    const result = fn(...args) as Awaited<ReturnType<T>>
    const pending = resolvers
    resolvers = []
    for (const resolve of pending) resolve(result)
  }, ms)
  return (...args: Parameters<T>) =>
    new Promise<Awaited<ReturnType<T>>>((resolve) => {
      resolvers.push(resolve)
      runner(...args)
    })
}
