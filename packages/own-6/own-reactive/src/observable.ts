// Copyright (c) 2026 onelpawarai. All rights reserved.

import { batch, createComputation, createSignal, untrack } from './graph.ts'
import type { Accessor } from './graph.ts'

export interface Observer<T> {
  next: (value: T) => void
  error?: (error: unknown) => void
  complete?: () => void
}

export interface Subscription {
  unsubscribe: () => void
}

export interface ObservableLike<T> {
  subscribe(observer: Observer<T>): Subscription | (() => void)
}

export interface FromAccessor<T> extends Accessor<T | undefined> {
  readonly done: boolean
  dispose: () => void
}

function isAsyncIterable<T>(value: unknown): value is AsyncIterable<T> {
  return typeof value === 'object' && value !== null && Symbol.asyncIterator in (value as object)
}

/** Adapt a promise, async iterable or observable to a reactive accessor. */
export function from<T>(source: ObservableLike<T> | PromiseLike<T> | AsyncIterable<T>): FromAccessor<T> {
  const [value, setValue] = createSignal<T | undefined>(undefined)
  const [done, setDone] = createSignal(false)
  let disposed = false
  let cleanup: (() => void) | null = null

  const finish = () => {
    if (disposed) return
    batch(() => setDone(true))
  }

  if (typeof (source as PromiseLike<T>).then === 'function') {
    ;(source as PromiseLike<T>).then(
      (resolved) => {
        if (disposed) return
        batch(() => setValue(() => resolved))
        finish()
      },
      (error) => {
        if (disposed) return
        finish()
        throw error
      },
    )
  } else if (isAsyncIterable<T>(source)) {
    void (async () => {
      try {
        for await (const item of source as AsyncIterable<T>) {
          if (disposed) return
          batch(() => setValue(() => item))
        }
      } finally {
        finish()
      }
    })()
  } else {
    const observable = source as ObservableLike<T>
    const subscription = observable.subscribe({
      next: (item) => {
        if (disposed) return
        batch(() => setValue(() => item))
      },
      complete: finish,
      error: (error) => {
        finish()
        if (!disposed) throw error
      },
    })
    cleanup =
      typeof subscription === 'function'
        ? subscription
        : () => (subscription as Subscription).unsubscribe()
  }

  const read = (() => value()) as FromAccessor<T>
  Object.defineProperties(read, {
    done: { get: () => done(), enumerable: true },
    dispose: {
      value: () => {
        if (disposed) return
        disposed = true
        cleanup?.()
        cleanup = null
      },
      enumerable: false,
    },
  })
  return read
}

export interface ObservableSubscription<T> extends Subscription {
  readonly closed: boolean
}

/** Turn any accessor into a hot observable, driven by a tracked computation. */
export function observable<T>(source: Accessor<T>): {
  subscribe(observer: Observer<T> | ((value: T) => void)): ObservableSubscription<T>
} {
  type Entry = { observer: Observer<T>; closed: boolean }
  const entries = new Set<Entry>()
  let started = false
  let last: T

  const start = () => {
    if (started) return
    started = true
    createComputation(
      () => {
        const value = source()
        last = value
        for (const entry of entries) {
          if (entry.closed) continue
          untrack(() => entry.observer.next(value))
        }
      },
      undefined,
      'effect',
      { name: 'observable', ssr: false },
    )
  }

  return {
    subscribe(observer) {
      const normalized: Observer<T> = typeof observer === 'function' ? { next: observer } : observer
      const entry: Entry = { observer: normalized, closed: false }
      entries.add(entry)
      if (started) untrack(() => normalized.next(last))
      start()
      return {
        get closed() {
          return entry.closed
        },
        unsubscribe() {
          entry.closed = true
          entries.delete(entry)
        },
      }
    },
  }
}
