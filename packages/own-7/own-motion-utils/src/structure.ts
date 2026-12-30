// Copyright (c) 2026 onelpawarai. All rights reserved.

export type Unsubscribe = () => void

export class Emitter<Event extends string, Payload = void> {
  private listeners = new Map<Event, Set<(payload: Payload) => void>>()
  private anyListeners = new Set<(event: Event, payload: Payload) => void>()

  on(event: Event, listener: (payload: Payload) => void): Unsubscribe {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(listener)
    return () => set!.delete(listener)
  }

  onAny(listener: (event: Event, payload: Payload) => void): Unsubscribe {
    this.anyListeners.add(listener)
    return () => this.anyListeners.delete(listener)
  }

  emit(event: Event, payload: Payload): void {
    const set = this.listeners.get(event)
    if (set) for (const listener of [...set]) listener(payload)
    for (const listener of [...this.anyListeners]) listener(event, payload)
  }

  clear(): void {
    this.listeners.clear()
    this.anyListeners.clear()
  }

  count(event?: Event): number {
    if (event === undefined) {
      let total = this.anyListeners.size
      for (const set of this.listeners.values()) total += set.size
      return total
    }
    return (this.listeners.get(event)?.size ?? 0) + this.anyListeners.size
  }
}

/** Coalesces notifications so a burst of writes produces one flush per microtask. */
export class BatchNotifier {
  private scheduled = false
  private callbacks = new Set<() => void>()
  private depth = 0
  private queue: Array<() => void> = []
  private flushHandle: (() => void) | null = null

  constructor(private readonly schedule: (flush: () => void) => void = defaultSchedule) {}

  notify(callback: () => void): void {
    this.callbacks.add(callback)
    this.scheduleFlush()
  }

  batch<T>(fn: () => T): T {
    this.depth += 1
    try {
      return fn()
    } finally {
      this.depth -= 1
      if (this.depth === 0) this.flush()
    }
  }

  private scheduleFlush(): void {
    if (this.scheduled) return
    this.scheduled = true
    const flush = (): void => {
      this.flushHandle = null
      this.flush()
    }
    this.flushHandle = flush
    this.schedule(flush)
  }

  flush(): void {
    this.scheduled = false
    if (this.depth > 0) return
    const callbacks = [...this.callbacks]
    this.callbacks.clear()
    for (const callback of callbacks) callback()
  }

  cancel(): void {
    this.callbacks.clear()
    this.scheduled = false
    this.flushHandle = null
  }
}

function defaultSchedule(flush: () => void): void {
  if (typeof queueMicrotask === "function") queueMicrotask(flush)
  else Promise.resolve().then(flush)
}

export function memoize<Args extends unknown[], Result>(
  fn: (...args: Args) => Result,
  keyOf: (...args: Args) => string = (...args) => JSON.stringify(args),
): ((...args: Args) => Result) & { clear(): void; size(): number } {
  const cache = new Map<string, Result>()
  const memoized = (...args: Args): Result => {
    const key = keyOf(...args)
    if (cache.has(key)) return cache.get(key)!
    const result = fn(...args)
    cache.set(key, result)
    return result
  }
  memoized.clear = () => cache.clear()
  memoized.size = () => cache.size
  return memoized
}

export function once<Args extends unknown[], Result>(fn: (...args: Args) => Result): (...args: Args) => Result {
  let called = false
  let result: Result
  return (...args: Args): Result => {
    if (!called) {
      called = true
      result = fn(...args)
    }
    return result
  }
}

export class LRUCache<Key, Value> {
  private map = new Map<Key, Value>()
  constructor(
    readonly capacity: number,
    private readonly onEvict?: (key: Key, value: Value) => void,
  ) {
    if (capacity <= 0) throw new RangeError("LRUCache capacity must be positive")
  }

  get size(): number {
    return this.map.size
  }

  has(key: Key): boolean {
    return this.map.has(key)
  }

  get(key: Key): Value | undefined {
    if (!this.map.has(key)) return undefined
    const value = this.map.get(key)!
    this.map.delete(key)
    this.map.set(key, value)
    return value
  }

  set(key: Key, value: Value): this {
    if (this.map.has(key)) this.map.delete(key)
    this.map.set(key, value)
    while (this.map.size > this.capacity) {
      const oldest = this.map.keys().next()
      if (oldest.done) break
      const evicted = this.map.get(oldest.value)!
      this.map.delete(oldest.value)
      this.onEvict?.(oldest.value, evicted)
    }
    return this
  }

  delete(key: Key): boolean {
    return this.map.delete(key)
  }

  clear(): void {
    this.map.clear()
  }

  keys(): IterableIterator<Key> {
    return this.map.keys()
  }

  values(): IterableIterator<Value> {
    return this.map.values()
  }
}

export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const aKeys = Object.keys(a as Record<string, unknown>)
  const bKeys = Object.keys(b as Record<string, unknown>)
  if (aKeys.length !== bKeys.length) return false
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false
    if (!Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false
  }
  return true
}

export function deepEqual(a: unknown, b: unknown, seen = new WeakMap<object, object>()): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (seen.get(a) === b) return true
  seen.set(a, b)
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  if (a instanceof RegExp && b instanceof RegExp) return a.source === b.source && a.flags === b.flags
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i], seen)) return false
    return true
  }
  if (a instanceof Map && b instanceof Map) {
    if (a.size !== b.size) return false
    for (const [key, value] of a) if (!b.has(key) || !deepEqual(value, b.get(key), seen)) return false
    return true
  }
  if (a instanceof Set && b instanceof Set) {
    if (a.size !== b.size) return false
    for (const value of a) if (!b.has(value)) return false
    return true
  }
  const aKeys = Object.keys(a as Record<string, unknown>)
  const bKeys = Object.keys(b as Record<string, unknown>)
  if (aKeys.length !== bKeys.length) return false
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false
    if (!deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], seen)) return false
  }
  return true
}

export function pipe<Input>(...fns: Array<(input: Input) => Input>): (input: Input) => Input {
  return (input) => fns.reduce((value, fn) => fn(value), input)
}

export function noop(): void {}

export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export function warnOnce(message: string): void {
  const key = `__own_warned__:${message}`
  const scope = globalThis as Record<string, unknown>
  if (scope[key]) return
  scope[key] = true
  if (typeof console !== "undefined" && typeof console.warn === "function") console.warn(message)
}

export function createId(prefix = "own"): () => string {
  let counter = 0
  return () => `${prefix}-${(counter++).toString(36)}`
}

export class IdRegistry {
  private readonly seen = new Set<string>()
  constructor(private readonly prefix = "own") {}

  next(suffix?: string): string {
    let id: string
    do {
      id = `${this.prefix}-${Math.random().toString(36).slice(2, 10)}${suffix ? `-${suffix}` : ""}`
    } while (this.seen.has(id))
    this.seen.add(id)
    return id
  }

  release(id: string): void {
    this.seen.delete(id)
  }

  get size(): number {
    return this.seen.size
  }
}

export interface Deferred<T> {
  promise: Promise<T>
  resolve(value: T): void
  reject(reason: unknown): void
}

export function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

export function toArray<T>(value: T | readonly T[] | null | undefined): T[] {
  if (value === null || value === undefined) return []
  return Array.isArray(value) ? [...(value as readonly T[])] : [value as T]
}
