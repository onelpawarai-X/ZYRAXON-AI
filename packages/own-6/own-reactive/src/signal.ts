// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  createComputation,
  createSignal,
  disposeComputation,
  readComputation,
  untrack,
  updateComputation,
  type Accessor,
  type ComputationNode,
  type Equals,
} from './graph.ts'

export interface MemoOptions<T> {
  equals?: Equals<T>
  name?: string
}

/** Lazy, cached derivation. Only observers of a *changed* value re-run. */
export function createMemo<T>(
  fn: (prev: T | undefined) => T,
  value?: T,
  options?: MemoOptions<T>,
): Accessor<T> {
  const node = createComputation(fn, value, 'memo', options)
  const read: Accessor<T> = () => readComputation<T>(node)
  ;(read as any).node = node
  return read
}

export interface EffectOptions {
  /** Defer the first run to the microtask queue so sibling writes coalesce. */
  defer?: boolean
  /** Run during an SSR pass (default: effects are skipped while `config.ssr`). */
  ssr?: boolean
  name?: string
}

/** Runs after the current update batch, tracked, re-runs when dependencies change. */
export function createEffect(fn: () => void, options?: EffectOptions): void {
  createComputation(() => fn(), undefined, 'effect', options)
}

/** Runs synchronously when created and on every dependency change. */
export function createRenderEffect(fn: () => void, options?: EffectOptions): void {
  createComputation(() => fn(), undefined, 'render', options)
}

/** Pure computation without a cached value — for side-effect-free propagation. */
export function createComputed<T>(fn: (prev: T | undefined) => T, value?: T, options?: EffectOptions): void {
  createComputation(fn, value, 'computed', options)
}

export function onMount(fn: () => void): void {
  createComputation(() => untrack(fn), undefined, 'effect', { name: 'onMount' })
}

/**
 * Manual dependency tracking: call the returned `track(fn)` to observe `fn`'s
 * dependencies; `onInvalidate` fires once when any of them change.
 */
export function createReaction(onInvalidate: () => void): (fn: () => void) => void {
  let trackedFn: (() => void) | null = null
  let notify = false
  const [version, setVersion] = createSignal(0)
  createComputation(
    () => {
      version()
      const fn = trackedFn
      if (!fn) return
      fn()
      if (notify) {
        notify = false
        trackedFn = null
        untrack(onInvalidate)
      }
    },
    undefined,
    'render',
    { name: 'reaction' },
  )
  return (fn: () => void) => {
    trackedFn = fn
    notify = true
    setVersion((v) => v + 1)
  }
}

export function createWatch<T>(
  source: Accessor<T>,
  callback: (value: T, prev: T | undefined) => void,
  options?: { defer?: boolean; equals?: Equals<T> },
): () => void {
  let prev: T | undefined
  let initialized = !options?.defer
  const [enabled, setEnabled] = createSignal(true)
  createComputation<void>(
    () => {
      if (!enabled()) return
      const value = source()
      if (!initialized) {
        initialized = true
        prev = value
        return
      }
      const last = prev
      prev = value
      untrack(() => callback(value, last))
    },
    undefined,
    'effect',
    { name: 'watch' },
  )
  return () => setEnabled(false)
}

export function isComputationNode(value: unknown): value is ComputationNode {
  return typeof value === 'object' && value !== null && (value as ComputationNode).kind === 'computation'
}

export { disposeComputation, updateComputation }
