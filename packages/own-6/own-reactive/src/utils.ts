// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  config,
  createComputation,
  createSignal,
  getOwner,
  nextUniqueId,
  onCleanup,
  readComputation,
  untrack,
  type Accessor,
  type Equals,
  type Owner,
  type Setter,
} from './graph.ts'

export { untrack, onCleanup }

type DepValue<D> = D extends Accessor<infer V>
  ? V
  : D extends readonly Accessor<any>[]
    ? { [K in keyof D]: D[K] extends Accessor<infer V> ? V : never }
    : never

/**
 * `on(deps, fn, { defer })` — explicit dependency list for effects. Accepts a
 * single accessor or an array of accessors and receives `(value, previous)`.
 */
export function on<D extends Accessor<any> | readonly Accessor<any>[], U>(
  deps: D,
  fn: (input: DepValue<D>, prev: DepValue<D>, prevReturn: U | undefined) => U,
  options?: { defer?: boolean },
): (prevReturn?: U) => U | undefined {
  const isArray = Array.isArray(deps)
  let prev: any
  let initialized = !options?.defer
  let result: U | undefined
  return (input?: U) => {
    const list = deps as unknown as readonly Accessor<any>[]
    const value = isArray ? list.map((dep) => dep()) : (deps as unknown as Accessor<any>)()
    if (!initialized) {
      initialized = true
      prev = value
      return undefined
    }
    const previous = prev
    prev = value
    result = untrack(() => fn(value as DepValue<D>, previous as DepValue<D>, input))
    return result
  }
}

/**
 * O(1) key membership: every key owns a boolean signal, and a single computation
 * fans the source value out, so unrelated keys are never notified.
 */
export function createSelector<T, U = T>(
  source: Accessor<T>,
  fn: (key: U, value: T) => boolean = ((key: U, value: T) => key === (value as unknown as U)) as (
    key: U,
    value: T,
  ) => boolean,
): (key: U) => boolean {
  const entries = new Map<U, [Accessor<boolean>, Setter<boolean>]>()
  createComputation(
    () => {
      const value = source()
      for (const [key, [, set]] of entries) set(fn(key, value))
    },
    undefined,
    'computed',
    { name: 'selector' },
  )
  return (key: U) => {
    let entry = entries.get(key)
    if (!entry) {
      entry = createSignal(untrack(() => fn(key, source())))
      entries.set(key, entry)
    }
    return entry[0]()
  }
}

/** Defer a derived value by a microtask (or timeout) to avoid cascading renders. */
export function createDeferred<T>(
  fn: Accessor<T>,
  options?: { timeoutMs?: number; equals?: Equals<T> },
): Accessor<T> {
  const [value, setValue] = createSignal<T>(untrack(fn), { equals: options?.equals })
  let scheduled = false
  let pending: T
  let hasPending = false
  createComputation(
    () => {
      const next = fn()
      if (scheduled) {
        pending = next
        hasPending = true
        return
      }
      scheduled = true
      pending = next
      hasPending = true
      const run = () => {
        scheduled = false
        if (hasPending) {
          hasPending = false
          untrack(() => setValue(pending))
        }
      }
      if (options?.timeoutMs !== undefined) setTimeout(run, options.timeoutMs)
      else queueMicrotask(run)
    },
    undefined,
    'computed',
    { name: 'deferred' },
  )
  return value
}

type UnionToIntersection<U> = (U extends any ? (key: U) => void : never) extends (key: infer I) => void
  ? I
  : never

export type MergeProps<T extends readonly object[]> = UnionToIntersection<T[number]>

/** Merge props objects without copying: later sources win, reads stay reactive. */
export function mergeProps<T extends readonly object[]>(...sources: T): MergeProps<T> {
  return new Proxy({} as any, {
    get(_target, key) {
      for (let i = sources.length - 1; i >= 0; i--) {
        const source = sources[i] as any
        if (source == null) continue
        const value = source[key]
        if (value !== undefined) return value
      }
      return undefined
    },
    has(_target, key) {
      return sources.some((source) => source != null && key in (source as object))
    },
    ownKeys() {
      const keys = new Set<string | symbol>()
      for (const source of sources) {
        if (source == null) continue
        for (const key of Reflect.ownKeys(source)) keys.add(key)
      }
      return [...keys]
    },
    getOwnPropertyDescriptor(_target, key) {
      for (let i = sources.length - 1; i >= 0; i--) {
        const source = sources[i] as any
        if (source != null && key in source) {
          return { value: source[key], enumerable: true, configurable: true, writable: false }
        }
      }
      return undefined
    },
  }) as MergeProps<T>
}

/** Split props into `[picked, rest]` proxies (both stay reactive). */
export function splitProps<T extends object, K extends keyof T>(
  props: T,
  keys: readonly K[],
): [Pick<T, K>, Omit<T, K>] {
  const keySet = new Set<PropertyKey>(keys as readonly PropertyKey[])
  const picked = new Proxy({} as Pick<T, K>, {
    get: (_t, key) => (props as any)[key],
    has: (_t, key) => keySet.has(key),
    ownKeys: () => [...keySet].filter((key): key is string | symbol => typeof key !== 'number'),
    getOwnPropertyDescriptor: (_t, key) =>
      keySet.has(key) ? { value: (props as any)[key], enumerable: true, configurable: true } : undefined,
  })
  const rest = new Proxy({} as Omit<T, K>, {
    get: (_t, key) => (keySet.has(key) ? undefined : (props as any)[key]),
    has: (_t, key) => !keySet.has(key) && key in props,
    ownKeys: () => Reflect.ownKeys(props).filter((key) => !keySet.has(key)),
    getOwnPropertyDescriptor: (_t, key) =>
      keySet.has(key) ? undefined : { value: (props as any)[key], enumerable: true, configurable: true },
  })
  return [picked, rest]
}

const ownerIds = new WeakMap<Owner, string>()

/** Stable per-owner id — deterministic between server render and hydration. */
export function createUniqueId(): string {
  const owner = getOwner()
  if (!owner) return nextUniqueId()
  let id = ownerIds.get(owner)
  if (id === undefined) {
    id = nextUniqueId()
    ownerIds.set(owner, id)
  }
  return id
}

export function createIdPrefix(prefix: string): void {
  config.idPrefix = prefix
}

/** Materialise a memo eagerly (useful for warm-up before a render pass). */
export function precompute<T>(accessor: Accessor<T>): T {
  const node = (accessor as any).node
  return node ? readComputation<T>(node) : accessor()
}
