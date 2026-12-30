// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * A tiny fine-grained reactive runtime.
 *
 * This is the subset of Solid's reactivity that a terminal UI needs: signals,
 * memos, effects, batching, ownership/cleanup and untracked reads. It is fully
 * self-contained so the TUI does not depend on a framework runtime.
 */

export interface SignalOptions<T> {
  equals?: (a: T, b: T) => boolean
}

export type Accessor<T> = () => T
export type Setter<T> = (value: T | ((previous: T) => T)) => T

interface Owner {
  cleanups: Array<() => void>
  owned: Set<Computation>
}

interface Computation {
  fn: () => void
  dependencies: Set<Set<Computation>>
  owner: Owner
  disposed: boolean
  kind: 'effect' | 'memo'
}

const defaultEquals = <T,>(a: T, b: T): boolean => Object.is(a, b)

let currentOwner: Owner | undefined
let currentListener: Computation | undefined
let batchDepth = 0
const pendingEffects = new Set<Computation>()

function createOwner(): Owner {
  return { cleanups: [], owned: new Set() }
}

function runWithOwner<T>(owner: Owner | undefined, fn: () => T): T {
  const previous = currentOwner
  currentOwner = owner
  try {
    return fn()
  } finally {
    currentOwner = previous
  }
}

/** Register a cleanup callback for the current owner. */
export function onCleanup(fn: () => void): void {
  currentOwner?.cleanups.push(fn)
}

/** Run `fn` in a new ownership scope and dispose it afterwards. */
export function createRoot<T>(fn: (dispose: () => void) => T): T {
  const owner = createOwner()
  const dispose = () => {
    for (const computation of owner.owned) disposeComputation(computation)
    for (const cleanup of owner.cleanups.splice(0)) cleanup()
  }
  const result = runWithOwner(owner, () => fn(dispose))
  return result
}

function track(dependency: Set<Computation>): void {
  if (currentListener) {
    dependency.add(currentListener)
    currentListener.dependencies.add(dependency)
  }
}

function disposeComputation(computation: Computation): void {
  if (computation.disposed) return
  computation.disposed = true
  for (const dependency of computation.dependencies) dependency.delete(computation)
  computation.dependencies.clear()
  for (const cleanup of computation.owner.cleanups.splice(0)) cleanup()
}

function schedule(computation: Computation): void {
  if (computation.disposed) return
  if (computation.kind === 'memo') {
    computation.fn()
    return
  }
  pendingEffects.add(computation)
  if (batchDepth === 0) flush()
}

function flush(): void {
  const effects = [...pendingEffects]
  pendingEffects.clear()
  for (const effect of effects) {
    if (!effect.disposed) effect.fn()
  }
}

/** Group writes so dependent effects run once at the end. */
export function batch<T>(fn: () => T): T {
  batchDepth++
  try {
    return fn()
  } finally {
    batchDepth--
    if (batchDepth === 0) flush()
  }
}

/** Read a signal without subscribing the current computation. */
export function untrack<T>(fn: () => T): T {
  const previous = currentListener
  currentListener = undefined
  try {
    return fn()
  } finally {
    currentListener = previous
  }
}

export function createSignal<T>(initial: T, options: SignalOptions<T> = {}): [Accessor<T>, Setter<T>] {
  const equals = options.equals ?? defaultEquals
  let value = initial
  const subscribers = new Set<Computation>()

  const read: Accessor<T> = () => {
    track(subscribers)
    return value
  }

  const write: Setter<T> = (next) => {
    const resolved = typeof next === 'function' ? (next as (previous: T) => T)(value) : next
    if (equals(value, resolved)) return value
    value = resolved
    for (const subscriber of [...subscribers]) schedule(subscriber)
    return value
  }

  return [read, write]
}

function createComputation(fn: () => void, kind: 'effect' | 'memo'): Computation {
  const owner = createOwner()
  const computation: Computation = {
    fn: () => {
      if (computation.disposed) return
      for (const dependency of computation.dependencies) dependency.delete(computation)
      computation.dependencies.clear()
      for (const cleanup of owner.cleanups.splice(0)) cleanup()
      const previous = currentListener
      currentListener = computation
      currentOwner = owner
      try {
        fn()
      } finally {
        currentListener = previous
        currentOwner = owner
      }
    },
    dependencies: new Set(),
    owner,
    disposed: false,
    kind,
  }
  currentOwner?.owned.add(computation)
  computation.fn()
  return computation
}

/** Run `fn` immediately and whenever its dependencies change. */
export function createEffect(fn: () => void): () => void {
  const computation = createComputation(fn, 'effect')
  return () => disposeComputation(computation)
}

export const createRenderEffect = createEffect

/** Derived, cached value. */
export function createMemo<T>(fn: (previous: T | undefined) => T, initial?: T): Accessor<T> {
  let value = initial as T
  let first = true
  const subscribers = new Set<Computation>()
  const computation = createComputation(() => {
    value = fn(first ? undefined : value)
    first = false
    for (const subscriber of [...subscribers]) schedule(subscriber)
  }, 'memo')

  return () => {
    track(subscribers)
    if (computation.disposed) computation.fn()
    return value
  }
}

/** Convenience wrapper for `createEffect` that tracks a single accessor. */
export function createReaction<T>(accessor: Accessor<T>, fn: (value: T) => void): () => void {
  return createEffect(() => fn(accessor()))
}

export interface Store<T> {
  readonly value: T
  set(next: Partial<T> | ((previous: T) => Partial<T>)): void
  update(key: keyof T, value: T[keyof T]): void
}

/** Minimal immutable store built on a signal. */
export function createStore<T extends Record<string, unknown>>(initial: T): [Accessor<T>, Store<T>] {
  const [read, write] = createSignal(initial, { equals: (a, b) => a === b })
  const store: Store<T> = {
    get value() {
      return untrack(read)
    },
    set(next) {
      write((previous) => {
        const patch = typeof next === 'function' ? (next as (previous: T) => Partial<T>)(previous) : next
        return { ...previous, ...patch }
      })
    },
    update(key, value) {
      write((previous) => ({ ...previous, [key]: value }))
    },
  }
  return [read, store]
}
