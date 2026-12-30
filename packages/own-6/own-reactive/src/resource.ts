// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  batch,
  createComputation,
  createSignal,
  getOwner,
  onCleanup,
  readSignal,
  untrack,
  type Accessor,
  type SignalNode,
} from './graph.ts'

export type ResourceState = 'unresolved' | 'pending' | 'ready' | 'refreshing' | 'errored'

export interface ResourceFetcherInfo<T> {
  refetching: boolean
  value: T | undefined
  signal: AbortSignal
}

export interface Resource<T> {
  (): T | undefined
  readonly state: ResourceState
  readonly loading: boolean
  readonly error: unknown
  readonly latest: T | undefined
}

export interface ResourceActions<T> {
  mutate: (value: T | ((prev: T | undefined) => T)) => T
  refetch: (info?: unknown) => void
}

export interface ResourceOptions<T> {
  initialValue?: T
  name?: string
}

function isThenable<T>(value: unknown): value is PromiseLike<T> {
  return typeof value === 'object' && value !== null && typeof (value as any).then === 'function'
}

/**
 * Async resource with explicit lifecycle state, abortable fetches and stale
 * response rejection. Works identically on server and client (no Suspense).
 */
export function createResource<T>(
  fetcher: (source: undefined, info: ResourceFetcherInfo<T>) => T | Promise<T>,
  options?: ResourceOptions<T>,
): [Resource<T>, ResourceActions<T>]
export function createResource<T, S>(
  source: Accessor<S>,
  fetcher: (source: S, info: ResourceFetcherInfo<T>) => T | Promise<T>,
  options?: ResourceOptions<T>,
): [Resource<T>, ResourceActions<T>]
export function createResource<T, S = any>(
  source?: Accessor<S> | ((source: S, info: ResourceFetcherInfo<T>) => T | Promise<T>),
  fetcherArg?: ((source: S, info: ResourceFetcherInfo<T>) => T | Promise<T>) | ResourceOptions<T>,
  options?: ResourceOptions<T>,
): [Resource<T>, ResourceActions<T>] {
  const fetcherOnly = typeof fetcherArg !== 'function'
  const fetcher = (
    fetcherOnly ? source : fetcherArg
  ) as (source: S, info: ResourceFetcherInfo<T>) => T | Promise<T>
  const sourceAccessor = fetcherOnly ? undefined : (source as Accessor<S> | undefined)
  const resolvedOptions = fetcherOnly ? (fetcherArg as ResourceOptions<T> | undefined) : options
  if (typeof fetcher !== 'function') {
    throw new TypeError('[own-reactive] createResource requires a fetcher function')
  }
  const fetcherFn = fetcher
  const [state, setState] = createSignal<ResourceState>('unresolved')
  const [value, setValue] = createSignal<T | undefined>(resolvedOptions?.initialValue)
  const [error, setError] = createSignal<unknown>(undefined)
  const valueNode = (value as any).node as SignalNode<T | undefined>
  let token = 0
  let refetching = false
  let controller: AbortController | null = null
  let lastSource: S | undefined

  const load = (src: S, isRefetch: boolean) => {
    controller?.abort()
    controller = typeof AbortController === 'function' ? new AbortController() : null
    const current = ++token
    const previous = untrack(value)
    setState(previous === undefined ? 'pending' : 'refreshing')
    setError(() => undefined)
    let result: T | Promise<T>
    try {
      result = fetcherFn(src, {
        refetching: isRefetch,
        value: previous,
        signal: controller?.signal ?? new AbortController().signal,
      })
    } catch (thrown) {
      if (current === token) {
        batch(() => {
          setError(() => thrown)
          setState('errored')
        })
      }
      return
    }
    if (isThenable<T>(result)) {
      result.then(
        (resolved) => {
          if (current !== token) return
          batch(() => {
            setValue(() => resolved)
            setState('ready')
          })
        },
        (rejected) => {
          if (current !== token) return
          batch(() => {
            setError(() => rejected)
            setState('errored')
          })
        },
      )
    } else {
      setValue(() => result)
      setState('ready')
    }
  }

  if (sourceAccessor) {
    createComputation(
      () => {
        const src = sourceAccessor()
        lastSource = src
        load(src, refetching)
        refetching = true
      },
      undefined,
      'computed',
      { name: resolvedOptions?.name ?? 'resource' },
    )
  } else {
    load(undefined as S, false)
  }

  if (getOwner()) onCleanup(() => controller?.abort())

  const read = (() => readSignal(valueNode)) as Resource<T>
  Object.defineProperties(read, {
    state: { get: () => state(), enumerable: true },
    loading: { get: () => state() === 'pending' || state() === 'refreshing', enumerable: true },
    error: { get: () => error(), enumerable: true },
    latest: { get: () => untrack(value), enumerable: true },
  })

  const actions: ResourceActions<T> = {
    mutate: (next) => {
      const resolved = typeof next === 'function' ? (next as (prev: T | undefined) => T)(untrack(value)) : next
      batch(() => {
        setValue(() => resolved)
        setState('ready')
        setError(() => undefined)
      })
      return resolved
    },
    refetch: () => {
      load(lastSource as S, true)
    },
  }

  return [read, actions]
}

export interface AsyncValue<T> {
  (): T | undefined
  readonly latest: T | undefined
  readonly loading: boolean
  readonly error: unknown
}

/**
 * Dependency-tracking async derivation. Re-runs whenever a signal read inside
 * `fn` changes; stale responses are discarded.
 */
export function createAsync<T>(
  fn: (prev: T | undefined) => T | Promise<T>,
  options?: { initialValue?: T; name?: string },
): AsyncValue<T> {
  const [value, setValue] = createSignal<T | undefined>(options?.initialValue)
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal<unknown>(undefined)
  let token = 0
  createComputation(
    () => {
      const current = ++token
      const previous = untrack(value)
      let result: T | Promise<T>
      try {
        result = fn(previous)
      } catch (thrown) {
        setError(() => thrown)
        return
      }
      if (isThenable<T>(result)) {
        setLoading(true)
        result.then(
          (resolved) => {
            if (current !== token) return
            batch(() => {
              setValue(() => resolved)
              setLoading(false)
              setError(() => undefined)
            })
          },
          (rejected) => {
            if (current !== token) return
            batch(() => {
              setError(() => rejected)
              setLoading(false)
            })
          },
        )
      } else {
        setValue(() => result)
        setLoading(false)
        setError(() => undefined)
      }
    },
    undefined,
    'computed',
    { name: options?.name ?? 'async' },
  )
  const read = (() => value()) as AsyncValue<T>
  Object.defineProperties(read, {
    latest: { get: () => untrack(value), enumerable: true },
    loading: { get: () => loading(), enumerable: true },
    error: { get: () => error(), enumerable: true },
  })
  return read
}
