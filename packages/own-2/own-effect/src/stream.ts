// Copyright (c) 2027 onelpawarai. All rights reserved.

import { Chunk, Exit } from "./core.ts"
import { makeEffect } from "./effect.ts"
import type { Queue } from "./concurrency.ts"
import type { Effect, RuntimeContext, Stream as StreamType } from "./types.ts"

type Producer<A> = (ctx: RuntimeContext) => AsyncIterable<A>

function makeStream<A, E = never, R = never>(produce: Producer<A>): StreamType<A, E, R> {
  return {
    _tag: "Stream",
    _A: () => undefined as unknown as A,
    _E: () => undefined as unknown as E,
    _R: () => undefined as unknown as R,
    async runCollect(ctx) {
      try {
        const values: A[] = []
        for await (const value of produce(ctx)) values.push(value)
        return Exit.succeed(values)
      } catch (error) {
        if (ctx.signal?.aborted) return Exit.interrupt(ctx.fiberId)
        return Exit.fail(error as E)
      }
    },
    async runForEach(f, ctx) {
      try {
        for await (const value of produce(ctx)) {
          const exit = await f(value).run(ctx)
          if (!Exit.isSuccess(exit)) return exit as Exit<void, E>
        }
        return Exit.succeed(undefined)
      } catch (error) {
        if (ctx.signal?.aborted) return Exit.interrupt(ctx.fiberId)
        return Exit.fail(error as E)
      }
    },
    toAsyncIterable: (ctx) => produce(ctx),
  }
}

async function* mapAsync<A, B>(source: AsyncIterable<A>, f: (a: A) => B | Promise<B>): AsyncIterable<B> {
  for await (const value of source) yield await f(value)
}

export const Stream = {
  empty: makeStream<never>(async function* () {}),

  fromIterable<A>(values: Iterable<A>): StreamType<A> {
    return makeStream(async function* () {
      for (const value of values) yield value
    })
  },

  fromAsyncIterable<A>(values: AsyncIterable<A>): StreamType<A> {
    return makeStream(() => values)
  },

  fromArray<A>(values: A[]): StreamType<A> {
    return makeStream(async function* () {
      for (const value of values) yield value
    })
  },

  range(start: number, end: number): StreamType<number> {
    return makeStream(async function* () {
      for (let i = start; i < end; i++) yield i
    })
  },

  fromEffect<A, E, R>(effect: Effect<A, E, R>): StreamType<A, E, R> {
    return makeStream(async function* (ctx) {
      const exit = await effect.run(ctx)
      if (exit._tag === "Success") yield exit.value
      else throw exit.cause
    })
  },

  fromQueue<A>(queue: Queue<A>): StreamType<A> {
    return makeStream(async function* (ctx) {
      for (;;) {
        if (ctx.signal?.aborted) return
        const exit = await queue.take().run(ctx)
        if (!Exit.isSuccess(exit)) return
        yield exit.value
      }
    })
  },

  fail<E>(error: E): StreamType<never, E> {
    return makeStream(async function* () {
      throw error
    })
  },

  map<A, B, E, R>(self: StreamType<A, E, R>, f: (a: A) => B): StreamType<B, E, R> {
    return makeStream((ctx) => mapAsync(self.toAsyncIterable(ctx), f))
  },

  filter<A, E, R>(self: StreamType<A, E, R>, predicate: (a: A) => boolean): StreamType<A, E, R> {
    return makeStream(async function* (ctx) {
      for await (const value of self.toAsyncIterable(ctx)) if (predicate(value)) yield value
    })
  },

  flatMap<A, B, E, R>(self: StreamType<A, E, R>, f: (a: A) => StreamType<B, E, R>): StreamType<B, E, R> {
    return makeStream(async function* (ctx) {
      for await (const value of self.toAsyncIterable(ctx)) {
        yield* f(value).toAsyncIterable(ctx)
      }
    })
  },

  take<A, E, R>(self: StreamType<A, E, R>, count: number): StreamType<A, E, R> {
    return makeStream(async function* (ctx) {
      if (count <= 0) return
      let taken = 0
      for await (const value of self.toAsyncIterable(ctx)) {
        yield value
        if (++taken >= count) return
      }
    })
  },

  drop<A, E, R>(self: StreamType<A, E, R>, count: number): StreamType<A, E, R> {
    return makeStream(async function* (ctx) {
      let index = 0
      for await (const value of self.toAsyncIterable(ctx)) if (index++ >= count) yield value
    })
  },

  takeWhile<A, E, R>(self: StreamType<A, E, R>, predicate: (a: A) => boolean): StreamType<A, E, R> {
    return makeStream(async function* (ctx) {
      for await (const value of self.toAsyncIterable(ctx)) {
        if (!predicate(value)) return
        yield value
      }
    })
  },

  tap<A, E, R>(self: StreamType<A, E, R>, f: (a: A) => Effect<unknown, never, R>): StreamType<A, E, R> {
    return makeStream(async function* (ctx) {
      for await (const value of self.toAsyncIterable(ctx)) {
        await f(value).run(ctx)
        yield value
      }
    })
  },

  /** Interleaves two streams, preserving each source order. */
  merge<A, E, R, B, E2, R2>(left: StreamType<A, E, R>, right: StreamType<B, E2, R2>): StreamType<A | B, E | E2, R | R2> {
    return makeStream(async function* (ctx) {
      const leftIterator = left.toAsyncIterable(ctx)[Symbol.asyncIterator]()
      const rightIterator = right.toAsyncIterable(ctx)[Symbol.asyncIterator]()
      let leftDone = false
      let rightDone = false
      while (!leftDone || !rightDone) {
        if (!leftDone) {
          const next = await leftIterator.next()
          if (next.done) leftDone = true
          else yield next.value
        }
        if (!rightDone) {
          const next = await rightIterator.next()
          if (next.done) rightDone = true
          else yield next.value
        }
      }
    })
  },

  /** Batches values into fixed-size chunks. */
  grouped<A, E, R>(self: StreamType<A, E, R>, size: number): StreamType<Chunk<A>, E, R> {
    return makeStream(async function* (ctx) {
      let batch: A[] = []
      for await (const value of self.toAsyncIterable(ctx)) {
        batch.push(value)
        if (batch.length >= size) {
          yield batch
          batch = []
        }
      }
      if (batch.length > 0) yield batch
    })
  },

  /** Skips values that repeat within the debounce window. */
  debounce<A, E, R>(self: StreamType<A, E, R>, windowMs: number): StreamType<A, E, R> {
    return makeStream(async function* (ctx) {
      let lastAt = -Infinity
      for await (const value of self.toAsyncIterable(ctx)) {
        const now = ctx.clock.now()
        if (now - lastAt >= windowMs) {
          lastAt = now
          yield value
        }
      }
    })
  },

  /** Runs a stream for its side effects, discarding values. */
  runDrain<A, E, R>(self: StreamType<A, E, R>): Effect<void, E, R> {
    return makeEffect((ctx) => self.runForEach(() => makeEffect(async () => Exit.succeed(undefined)), ctx))
  },

  runCollect<A, E, R>(self: StreamType<A, E, R>): Effect<Chunk<A>, E, R> {
    return makeEffect((ctx) => self.runCollect(ctx))
  },

  runHead<A, E, R>(self: StreamType<A, E, R>): Effect<A | undefined, E, R> {
    return makeEffect(async (ctx) => {
      const exit = await Stream.take(self, 1).runCollect(ctx)
      if (!Exit.isSuccess(exit)) return exit as Exit<A | undefined, E>
      return Exit.succeed(exit.value[0])
    })
  },

  runForEach<A, E, R, B, E2, R2>(self: StreamType<A, E, R>, f: (a: A) => Effect<B, E2, R2>): Effect<void, E | E2, R | R2> {
    return makeEffect((ctx) => self.runForEach(f, ctx))
  },
}

export const streamOf = Stream.fromIterable
