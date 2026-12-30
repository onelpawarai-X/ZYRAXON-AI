// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Exit, type Chunk } from "./core.ts"
import { makeEffect } from "./effect.ts"
import type { Effect } from "./types.ts"

/** Mutable cell with effectful accessors. */
export interface Ref<A> {
  get(): Effect<A>
  set(value: A): Effect<void>
  update(f: (value: A) => A): Effect<A>
  modify<B>(f: (value: A) => readonly [B, A]): Effect<B>
}

export const Ref = {
  make<A>(initial: A): Effect<Ref<A>> {
    return makeEffect(async () => {
      let value = initial
      return Exit.succeed({
        get: () => makeEffect(async () => Exit.succeed(value), () => Exit.succeed(value)),
        set: (next: A) =>
          makeEffect(
            async () => {
              value = next
              return Exit.succeed(undefined)
            },
            () => {
              value = next
              return Exit.succeed(undefined)
            },
          ),
        update: (f) =>
          makeEffect(
            async () => {
              value = f(value)
              return Exit.succeed(value)
            },
            () => {
              value = f(value)
              return Exit.succeed(value)
            },
          ),
        modify: (f) =>
          makeEffect(
            async () => {
              const [result, next] = f(value)
              value = next
              return Exit.succeed(result)
            },
            () => {
              const [result, next] = f(value)
              value = next
              return Exit.succeed(result)
            },
          ),
      })
    })
  },
  unsafeMake<A>(initial: A): Ref<A> {
    let value = initial
    return {
      get: () => makeEffect(async () => Exit.succeed(value), () => Exit.succeed(value)),
      set: (next: A) =>
        makeEffect(
          async () => {
            value = next
            return Exit.succeed(undefined)
          },
          () => {
            value = next
            return Exit.succeed(undefined)
          },
        ),
      update: (f) =>
        makeEffect(
          async () => {
            value = f(value)
            return Exit.succeed(value)
          },
          () => {
            value = f(value)
            return Exit.succeed(value)
          },
        ),
      modify: (f) =>
        makeEffect(
          async () => {
            const [result, next] = f(value)
            value = next
            return Exit.succeed(result)
          },
          () => {
            const [result, next] = f(value)
            value = next
            return Exit.succeed(result)
          },
        ),
    }
  },
}

/** Single-assignment synchronisation cell. */
export interface Deferred<A> {
  readonly done: boolean
  await(): Effect<A>
  succeed(value: A): Effect<boolean>
  fail(error: unknown): Effect<boolean>
}

export const Deferred = {
  make<A>(): Effect<Deferred<A>> {
    return makeEffect(async () => {
      let state: { done: boolean; waiters: Array<(exit: Exit<A, unknown>) => void>; exit?: Exit<A, unknown> } = {
        done: false,
        waiters: [],
      }
      const complete = (exit: Exit<A, unknown>): boolean => {
        if (state.done) return false
        const waiters = state.waiters
        state = { done: true, waiters: [], exit }
        for (const waiter of waiters) waiter(exit)
        return true
      }
      const deferred: Deferred<A> = {
        get done() {
          return state.done
        },
        await: () =>
          makeEffect((ctx) => {
            if (state.done) return Promise.resolve(state.exit as Exit<A, never>)
            return new Promise<Exit<A, never>>((resolve) => {
              state.waiters.push(resolve as (exit: Exit<A, unknown>) => void)
              ctx.signal?.addEventListener("abort", () => resolve(Exit.interrupt(ctx.fiberId)), { once: true })
            })
          }),
        succeed: (value: A) => makeEffect(async () => Exit.succeed(complete(Exit.succeed(value)))),
        fail: (error: unknown) => makeEffect(async () => Exit.succeed(complete(Exit.fail(error)))),
      }
      return Exit.succeed(deferred)
    })
  },
  unsafeMake<A>(): Deferred<A> {
    let state: { done: boolean; waiters: Array<(exit: Exit<A, unknown>) => void>; exit?: Exit<A, unknown> } = {
      done: false,
      waiters: [],
    }
    const complete = (exit: Exit<A, unknown>): boolean => {
      if (state.done) return false
      const waiters = state.waiters
      state = { done: true, waiters: [], exit }
      for (const waiter of waiters) waiter(exit)
      return true
    }
    return {
      get done() {
        return state.done
      },
      await: () =>
        makeEffect((ctx) => {
          if (state.done) return Promise.resolve(state.exit as Exit<A, never>)
          return new Promise<Exit<A, never>>((resolve) => {
            state.waiters.push(resolve as (exit: Exit<A, unknown>) => void)
            ctx.signal?.addEventListener("abort", () => resolve(Exit.interrupt(ctx.fiberId)), { once: true })
          })
        }),
      succeed: (value: A) => makeEffect(async () => Exit.succeed(complete(Exit.succeed(value)))),
      fail: (error: unknown) => makeEffect(async () => Exit.succeed(complete(Exit.fail(error)))),
    }
  },
}

/** Bounded or unbounded asynchronous queue. */
export interface Queue<A> {
  readonly size: number
  readonly shutdown: boolean
  offer(value: A): Effect<boolean>
  take(): Effect<A>
  takeAll(): Effect<Chunk<A>>
  poll(): Effect<A | undefined>
  shutdownQueue(): Effect<void>
}

export const Queue = {
  unbounded<A>(): Effect<Queue<A>> {
    return makeEffect(async () => Exit.succeed(makeQueue<A>(Infinity)))
  },
  bounded<A>(capacity: number): Effect<Queue<A>> {
    return makeEffect(async () => Exit.succeed(makeQueue<A>(capacity)))
  },
  unsafeMake<A>(capacity = Infinity): Queue<A> {
    return makeQueue<A>(capacity)
  },
}

function makeQueue<A>(capacity: number): Queue<A> {
  const items: A[] = []
  const takers: Array<(value: A | undefined) => void> = []
  const offerers: Array<() => void> = []
  let isShutdown = false

  const deliver = (): void => {
    while (items.length > 0 && takers.length > 0) {
      const taker = takers.shift()!
      taker(items.shift())
    }
    while (items.length < capacity && offerers.length > 0) offerers.shift()!()
  }

  const queue: Queue<A> = {
    get size() {
      return items.length
    },
    get shutdown() {
      return isShutdown
    },
    offer(value: A) {
      return makeEffect((ctx) => {
        if (isShutdown) return Promise.resolve(Exit.succeed(false))
        if (items.length < capacity) {
          items.push(value)
          deliver()
          return Promise.resolve(Exit.succeed(true))
        }
        return new Promise<Exit<boolean, never>>((resolve) => {
          const tryOffer = () => {
            if (isShutdown) return resolve(Exit.succeed(false))
            items.push(value)
            deliver()
            resolve(Exit.succeed(true))
          }
          offerers.push(tryOffer)
          ctx.signal?.addEventListener("abort", () => resolve(Exit.interrupt(ctx.fiberId)), { once: true })
        })
      })
    },
    take() {
      return makeEffect((ctx) => {
        if (items.length > 0) {
          const value = items.shift()!
          deliver()
          return Promise.resolve(Exit.succeed(value))
        }
        if (isShutdown) return Promise.resolve(Exit.die(new Error("queue is shut down")))
        return new Promise<Exit<A, never>>((resolve) => {
          const taker = (value: A | undefined) => {
            if (value === undefined && isShutdown) return resolve(Exit.die(new Error("queue is shut down")))
            resolve(Exit.succeed(value as A))
          }
          takers.push(taker)
          ctx.signal?.addEventListener(
            "abort",
            () => {
              const index = takers.indexOf(taker)
              if (index >= 0) takers.splice(index, 1)
              resolve(Exit.interrupt(ctx.fiberId))
            },
            { once: true },
          )
        })
      })
    },
    takeAll(): Effect<Chunk<A>> {
      return makeEffect(async () => {
        const drained = items.splice(0, items.length)
        deliver()
        return Exit.succeed(drained)
      })
    },
    poll(): Effect<A | undefined> {
      return makeEffect(async () => {
        const value = items.shift()
        deliver()
        return Exit.succeed(value)
      })
    },
    shutdownQueue(): Effect<void> {
      return makeEffect(async () => {
        isShutdown = true
        while (takers.length > 0) takers.shift()!(undefined)
        return Exit.succeed(undefined)
      })
    },
  }
  return queue
}

/** Counting semaphore; `withPermits` is interruption-safe. */
export interface Semaphore {
  readonly available: number
  withPermits<A, E, R>(permits: number, effect: Effect<A, E, R>): Effect<A, E, R>
}

export const Semaphore = {
  make(permits: number): Effect<Semaphore> {
    return makeEffect(async () => Exit.succeed(makeSemaphore(permits)))
  },
  unsafeMake(permits: number): Semaphore {
    return makeSemaphore(permits)
  },
}

function makeSemaphore(initial: number): Semaphore {
  let available = initial
  const waiters: Array<{ permits: number; resume: () => void }> = []
  const acquire = (permits: number) =>
    makeEffect((ctx) => {
      if (permits > initial) return Promise.resolve(Exit.die(new Error("requested more permits than the semaphore holds")))
      if (available >= permits) {
        available -= permits
        return Promise.resolve(Exit.succeed(undefined))
      }
      return new Promise<Exit<void, never>>((resolve) => {
        const waiter = {
          permits,
          resume: () => resolve(Exit.succeed(undefined)),
        }
        waiters.push(waiter)
        ctx.signal?.addEventListener(
          "abort",
          () => {
            const index = waiters.indexOf(waiter)
            if (index >= 0) waiters.splice(index, 1)
            resolve(Exit.interrupt(ctx.fiberId))
          },
          { once: true },
        )
      })
    })
  const release = (permits: number) =>
    makeEffect(async () => {
      available += permits
      for (let i = 0; i < waiters.length; ) {
        const waiter = waiters[i]!
        if (waiter.permits <= available) {
          available -= waiter.permits
          waiters.splice(i, 1)
          waiter.resume()
        } else i++
      }
      return Exit.succeed(undefined)
    })
  return {
    get available() {
      return available
    },
    withPermits<A, E, R>(permits: number, effect: Effect<A, E, R>): Effect<A, E, R> {
      return acquire(permits).zipRight(effect).ensuring(release(permits))
    },
  }
}

/** TTL + capacity bounded cache with a single-flight loader. */
export interface Cache<K, V> {
  get(key: K): Effect<V>
  invalidate(key: K): Effect<void>
  invalidateAll(): Effect<void>
  readonly size: number
  readonly hits: number
  readonly misses: number
}

export const Cache = {
  make<K, V>(options: {
    capacity: number
    ttlMs?: number
    lookup: (key: K) => Effect<V, never, never>
  }): Effect<Cache<K, V>> {
    return makeEffect(async () => Exit.succeed(makeCache(options)))
  },
  unsafeMake<K, V>(options: { capacity: number; ttlMs?: number; lookup: (key: K) => Effect<V, never, never> }): Cache<K, V> {
    return makeCache(options)
  },
}

function makeCache<K, V>(options: { capacity: number; ttlMs?: number; lookup: (key: K) => Effect<V, never, never> }): Cache<K, V> {
  const entries = new Map<K, { value: V; expiresAt: number }>()
  const inflight = new Map<K, Promise<Exit<V, never>>>()
  let hits = 0
  let misses = 0

  return {
    get size() {
      return entries.size
    },
    get hits() {
      return hits
    },
    get misses() {
      return misses
    },
    get(key: K) {
      return makeEffect(async (ctx) => {
        const now = ctx.clock.now()
        const entry = entries.get(key)
        if (entry && entry.expiresAt > now) {
          hits++
          entries.delete(key)
          entries.set(key, entry)
          return Exit.succeed(entry.value)
        }
        if (entry) entries.delete(key)
        misses++
        const existing = inflight.get(key)
        if (existing) return existing
        const pending = options.lookup(key).run(ctx)
        inflight.set(key, pending)
        const result = await pending
        inflight.delete(key)
        if (Exit.isSuccess(result)) {
          entries.set(key, { value: result.value, expiresAt: now + (options.ttlMs ?? Infinity) })
          while (entries.size > options.capacity) {
            const oldest = entries.keys().next()
            if (oldest.done) break
            entries.delete(oldest.value)
          }
        }
        return result as Exit<V, never>
      })
    },
    invalidate(key: K) {
      return makeEffect(async () => {
        entries.delete(key)
        return Exit.succeed(undefined)
      })
    },
    invalidateAll() {
      return makeEffect(async () => {
        entries.clear()
        return Exit.succeed(undefined)
      })
    },
  }
}

/** Minimal pub/sub hub: every subscriber receives every published value. */
export interface PubSub<A> {
  publish(value: A): Effect<boolean>
  subscribe(): Effect<Queue<A>>
  readonly subscribers: number
}

export const PubSub = {
  unbounded<A>(): Effect<PubSub<A>> {
    return makeEffect(async () => {
      const queues = new Set<Queue<A>>()
      const pubsub: PubSub<A> = {
        get subscribers() {
          return queues.size
        },
        publish(value: A) {
          return makeEffect(async (ctx) => {
            for (const queue of queues) await queue.offer(value).run(ctx)
            return Exit.succeed(true)
          })
        },
        subscribe() {
          return makeEffect(async () => {
            const queue = makeQueue<A>(Infinity)
            queues.add(queue)
            return Exit.succeed(queue)
          })
        },
      }
      return Exit.succeed(pubsub)
    })
  },
}
