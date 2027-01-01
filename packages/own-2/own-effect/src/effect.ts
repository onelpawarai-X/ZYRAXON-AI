// Copyright (c) 2027 onelpawarai. All rights reserved.

import { Cause, Exit, type Chunk } from "./core.ts"
import type {
  Effect,
  EffectMethods,
  Fiber,
  Logger,
  RetryOptions,
  RuntimeContext,
  Scope,
  Tag,
  TimeoutError,
} from "./types.ts"

export class EffectAsyncError extends Error {
  constructor() {
    super("runSync cannot evaluate an asynchronous effect; use runPromise instead")
    this.name = "EffectAsyncError"
  }
}

type AnyEffect = Effect<any, any, any>
const _isSuccess = (exit: Exit<any, any>): exit is { _tag: "Success"; value: any } => exit._tag === "Success"
type SyncFn = (ctx: RuntimeContext) => Exit<any, any> | undefined

let fiberCounter = 0
export const nextFiberId = () => ++fiberCounter

const effectPrototype: Record<string, unknown> = {}

export function makeEffect<A, E = never, R = never>(
  run: (ctx: RuntimeContext) => Promise<Exit<A, E>>,
  sync?: SyncFn,
): Effect<A, E, R> {
  const self = Object.create(effectPrototype) as Record<string, unknown>
  Object.defineProperty(self, "_tag", { value: "Effect", enumerable: false })
  self.run = async (ctx: RuntimeContext) => {
    if (ctx.signal?.aborted) return Exit.interrupt(ctx.fiberId)
    return run(ctx)
  }
  self.__sync = sync
  return self as unknown as Effect<A, E, R>
}

/** Internal accessor used by the runtime and combinators. */
export function runSyncInternal(effect: AnyEffect, ctx: RuntimeContext): Exit<unknown, unknown> | undefined {
  return (effect as unknown as { __sync?: SyncFn }).__sync?.(ctx)
}

const proto = effectPrototype as unknown as Record<string, (this: any, ...args: any[]) => any>

proto.pipe = function (this: AnyEffect) {
  return this
}

proto.map = function (this: AnyEffect, f: (a: unknown) => unknown) {
  return makeEffect(
    async (ctx) => {
      const exit = await this.run(ctx)
      return _isSuccess(exit) ? Exit.succeed(f(exit.value)) : exit
    },
    (ctx) => {
      const exit = runSyncInternal(this, ctx)
      if (!exit) return undefined
      return _isSuccess(exit) ? Exit.succeed(f(exit.value)) : exit
    },
  )
}

proto.flatMap = function (this: AnyEffect, f: (a: unknown) => AnyEffect) {
  return makeEffect(
    async (ctx) => {
      const exit = await this.run(ctx)
      if (!_isSuccess(exit)) return exit
      if (ctx.signal?.aborted) return Exit.interrupt(ctx.fiberId)
      return f(exit.value).run(ctx)
    },
    (ctx) => {
      const exit = runSyncInternal(this, ctx)
      if (!exit) return undefined
      if (!_isSuccess(exit)) return exit
      return runSyncInternal(f(exit.value), ctx)
    },
  )
}

proto.tap = function (this: AnyEffect, f: (a: unknown) => AnyEffect) {
  return this.flatMap((a: unknown) => f(a).map(() => a))
}

proto.zip = function (this: AnyEffect, that: AnyEffect) {
  return makeEffect(
    async (ctx) => {
      const left = await this.run(ctx)
      if (!_isSuccess(left)) return left
      const right = await that.run(ctx)
      if (!_isSuccess(right)) return right
      return Exit.succeed([left.value, right.value])
    },
    (ctx) => {
      const left = runSyncInternal(this, ctx)
      if (!left) return undefined
      if (!_isSuccess(left)) return left
      const right = runSyncInternal(that, ctx)
      if (!right) return undefined
      return _isSuccess(right) ? Exit.succeed([left.value, right.value]) : right
    },
  )
}

proto.zipRight = function (this: AnyEffect, that: AnyEffect) {
  return this.flatMap(() => that)
}

proto.zipLeft = function (this: AnyEffect, that: AnyEffect) {
  return this.flatMap((a: unknown) => that.map(() => a))
}

proto.as = function (this: AnyEffect, value: unknown) {
  return this.map(() => value)
}

proto.asVoid = function (this: AnyEffect) {
  return this.map(() => undefined)
}

proto.catchAll = function (this: AnyEffect, f: (error: unknown) => AnyEffect) {
  return makeEffect(
    async (ctx) => {
      const exit = await this.run(ctx)
      if (_isSuccess(exit)) return exit
      const failure = Cause.failureOption((exit as { cause: Cause<any> }).cause)
      if (failure._tag === "None") return exit
      return f(failure.value).run(ctx)
    },
    (ctx) => {
      const exit = runSyncInternal(this, ctx)
      if (!exit) return undefined
      if (_isSuccess(exit)) return exit
      const failure = Cause.failureOption((exit as { cause: Cause<any> }).cause)
      if (failure._tag === "None") return exit
      return runSyncInternal(f(failure.value), ctx)
    },
  )
}

proto.catchAllDefect = function (this: AnyEffect, f: (defect: unknown) => AnyEffect) {
  return makeEffect(async (ctx) => {
    const exit = await this.run(ctx)
    if (_isSuccess(exit)) return exit
    const defects = Cause.defects((exit as { cause: Cause<never> }).cause)
    if (defects.length === 0) return exit
    return f(defects[0]).run(ctx)
  })
}

proto.catchTag = function (this: AnyEffect, tag: string, f: (error: unknown) => AnyEffect) {
  return this.catchAll((error: { _tag?: string }) => (error?._tag === tag ? f(error) : fail(error)))
}

proto.mapError = function (this: AnyEffect, f: (error: unknown) => unknown) {
  return makeEffect(
    async (ctx) => {
      const exit = await this.run(ctx)
      if (_isSuccess(exit)) return exit
      const failure = Cause.failureOption((exit as { cause: Cause<any> }).cause)
      if (failure._tag === "None") return exit
      return Exit.fail(f(failure.value))
    },
    (ctx) => {
      const exit = runSyncInternal(this, ctx)
      if (!exit) return undefined
      if (_isSuccess(exit)) return exit
      const failure = Cause.failureOption((exit as { cause: Cause<any> }).cause)
      return failure._tag === "None" ? exit : Exit.fail(f(failure.value))
    },
  )
}

proto.orElse = function (this: AnyEffect, that: AnyEffect) {
  return this.catchAll(() => that)
}

proto.retry = function (this: AnyEffect, options: RetryOptions) {
  return retry(this, options)
}

proto.repeat = function (this: AnyEffect, options: RetryOptions) {
  return repeat(this, options)
}

proto.timeout = function (this: AnyEffect, ms: number) {
  return timeout(this, ms)
}

proto.race = function (this: AnyEffect, that: AnyEffect) {
  return race(this, that)
}

proto.provide = function (this: AnyEffect, layer: unknown) {
  return provide(this, layer as never)
}

proto.provideService = function (this: AnyEffect, tag: Tag<unknown, unknown>, service: unknown) {
  return provideService(this, tag, service)
}

proto.fork = function (this: AnyEffect) {
  return fork(this)
}

proto.runPromise = function (this: AnyEffect) {
  return runtimeRunPromise(this)
}

proto.runSync = function (this: AnyEffect) {
  return runtimeRunSync(this)
}

proto.runFork = function (this: AnyEffect) {
  return runtimeRunFork(this)
}

proto.ensuring = function (this: AnyEffect, finalizer: AnyEffect) {
  return ensure(this as never, finalizer as never)
}

/** Makes `yield* effect` work inside `gen` blocks. */
;(effectPrototype as Record<symbol, unknown>)[Symbol.iterator] = function* (this: AnyEffect) {
  return (yield this) as never
}

// Constructors -----------------------------------------------------------------

export const succeed = <A>(value: A): Effect<A, never, never> => makeEffect(async () => Exit.succeed(value), () => Exit.succeed(value))

export const fail = <E>(error: E): Effect<never, E, never> => makeEffect(async () => Exit.fail(error), () => Exit.fail(error))

export const die = (defect: unknown): Effect<never, never, never> =>
  makeEffect(async () => Exit.die(defect), () => Exit.die(defect))

export const sync = <A>(f: () => A): Effect<A, never, never> =>
  makeEffect(
    async () => {
      try {
        return Exit.succeed(f())
      } catch (error) {
        return Exit.die(error)
      }
    },
    () => {
      try {
        return Exit.succeed(f())
      } catch (error) {
        return Exit.die(error)
      }
    },
  )

export const suspend = <A, E, R>(f: () => Effect<A, E, R>): Effect<A, E, R> =>
  makeEffect(
    (ctx) => f().run(ctx),
    (ctx) => runSyncInternal(f(), ctx),
  )

export const unit: Effect<void, never, never> = succeed(undefined)

export interface TryPromiseOptions<A, E> {
  try: (signal: AbortSignal | undefined) => Promise<A> | A
  catch?: (error: unknown) => E
}

export const tryPromise = <A, E = unknown>(options: TryPromiseOptions<A, E>): Effect<A, E, never> =>
  makeEffect(async (ctx) => {
    try {
      return Exit.succeed(await options.try(ctx.signal))
    } catch (error) {
      if (ctx.signal?.aborted) return Exit.interrupt(ctx.fiberId)
      return Exit.fail(options.catch ? options.catch(error) : (error as E))
    }
  })

export const promise = <A>(f: (signal?: AbortSignal) => Promise<A>): Effect<A, never, never> =>
  makeEffect(async (ctx) => {
    try {
      return Exit.succeed(await f(ctx.signal))
    } catch (error) {
      return ctx.signal?.aborted ? Exit.interrupt(ctx.fiberId) : Exit.die(error)
    }
  })

export const async = <A, E = never>(f: (resume: (exit: Exit<A, E>) => void) => void | (() => void)): Effect<A, E, never> =>
  makeEffect((ctx) => {
    return new Promise<Exit<A, E>>((resolve) => {
      let settled = false
      const cleanup = f((exit) => {
        if (settled) return
        settled = true
        resolve(exit)
      })
      ctx.signal?.addEventListener(
        "abort",
        () => {
          if (settled) return
          settled = true
          typeof cleanup === "function" && cleanup()
          resolve(Exit.interrupt(ctx.fiberId))
        },
        { once: true },
      )
    })
  })

export const gen = <A, E = never, R = never>(f: () => Generator<Effect<any, any, any>, A, any>): Effect<A, E, R> =>
  suspend(() => {
    const iterator = f()
    const step = (result: IteratorResult<Effect<any, any, any>, A>): Effect<A, E, R> => {
      if (result.done) return succeed(result.value) as Effect<A, E, R>
      return result.value.flatMap((value: unknown) => step(iterator.next(value))) as Effect<A, E, R>
    }
    return step(iterator.next(undefined))
  })

export const forEach = <A, B, E, R>(
  items: Iterable<A>,
  f: (item: A, index: number) => Effect<B, E, R>,
  options: { concurrency?: number } = {},
): Effect<B[], E, R> =>
  makeEffect(async (ctx) => {
    const list = Array.from(items)
    const concurrency = Math.max(1, options.concurrency ?? 1)
    const results = new Array<B>(list.length)
    let index = 0
    let failure: Exit<never, E> | undefined
    const worker = async () => {
      for (;;) {
        if (failure) return
        const current = index++
        if (current >= list.length) return
        const exit = await f(list[current]!, current).run(ctx)
        if (_isSuccess(exit)) results[current] = exit.value
        else failure = exit as Exit<never, E>
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker))
    return failure ?? Exit.succeed(results)
  })

export const all = <A, E, R>(effects: Iterable<Effect<A, E, R>>, options: { concurrency?: number } = {}): Effect<A[], E, R> =>
  forEach(effects, (effect) => effect, options)

export const allSuccesses = <A, E, R>(effects: Iterable<Effect<A, E, R>>): Effect<A[], never, R> =>
  forEach(effects, (effect) => effect.catchAll(() => succeed(undefined as unknown as A))).map((values) =>
    values.filter((value) => value !== undefined),
  )

export const retry = <A, E, R>(self: Effect<A, E, R>, options: RetryOptions): Effect<A, E, R> =>
  makeEffect(async (ctx) => {
    const times = options.times ?? 3
    let attempt = 0
    for (;;) {
      const exit = await self.run(ctx)
      if (_isSuccess(exit)) return exit
      const failure = Cause.failureOption((exit as { cause: Cause<any> }).cause)
      if (failure._tag === "None") return exit
      if (attempt >= times) return exit
      if (options.while && !options.while(failure.value)) return exit
      const delay = computeDelay(options, attempt)
      options.onRetry?.({ attempt, error: failure.value, delayMs: delay })
      if (delay > 0) {
        try {
          await ctx.clock.sleep(delay, ctx.signal)
        } catch {
          return Exit.interrupt(ctx.fiberId)
        }
      }
      if (ctx.signal?.aborted) return Exit.interrupt(ctx.fiberId)
      attempt++
    }
  })

function computeDelay(options: RetryOptions, attempt: number): number {
  const base = options.delayMs ?? 0
  const factor = options.factor ?? 2
  const max = options.maxDelayMs ?? Number.MAX_SAFE_INTEGER
  const raw = Math.min(base * factor ** attempt, max)
  if (!options.jitter) return raw
  return Math.round(raw / 2 + Math.random() * (raw / 2))
}

export const repeat = <A, E, R>(self: Effect<A, E, R>, options: RetryOptions): Effect<A, E, R> =>
  makeEffect(async (ctx) => {
    const times = options.times ?? 1
    let last: Exit<A, E> = Exit.interrupt(ctx.fiberId)
    for (let attempt = 0; attempt <= times; attempt++) {
      last = await self.run(ctx)
      if (!_isSuccess(last)) return last
      if (attempt === times) break
      const delay = computeDelay(options, attempt)
      if (delay > 0) {
        try {
          await ctx.clock.sleep(delay, ctx.signal)
        } catch {
          return Exit.interrupt(ctx.fiberId)
        }
      }
    }
    return last
  })

export const timeoutError = (timeoutMs: number): TimeoutError => ({
  _tag: "TimeoutError",
  message: `effect timed out after ${timeoutMs}ms`,
  timeoutMs,
})

export const timeout = <A, E, R>(self: Effect<A, E, R>, ms: number): Effect<A, E | TimeoutError, R> =>
  makeEffect(async (ctx) => {
    const controller = new AbortController()
    const onParentAbort = () => controller.abort()
    ctx.signal?.addEventListener("abort", onParentAbort, { once: true })
    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<Exit<never, TimeoutError>>((resolve) => {
      timer = setTimeout(() => {
        controller.abort()
        resolve(Exit.fail(timeoutError(ms)))
      }, ms)
    })
    const childCtx: RuntimeContext = { ...ctx, signal: controller.signal }
    const result = await Promise.race([self.run(childCtx), timedOut])
    clearTimeout(timer)
    ctx.signal?.removeEventListener("abort", onParentAbort)
    if (ctx.signal?.aborted) return Exit.interrupt(ctx.fiberId)
    return result as Exit<A, E | TimeoutError>
  })

export const race = <A, E, R, B, E2, R2>(left: Effect<A, E, R>, right: Effect<B, E2, R2>): Effect<A | B, E | E2, R | R2> =>
  makeEffect(async (ctx) => {
    const controller = new AbortController()
    const onParentAbort = () => controller.abort()
    ctx.signal?.addEventListener("abort", onParentAbort, { once: true })
    const childCtx: RuntimeContext = { ...ctx, signal: controller.signal }
    const first = (await Promise.race([left.run(childCtx), right.run(childCtx)])) as Exit<A | B, E | E2>
    controller.abort()
    ctx.signal?.removeEventListener("abort", onParentAbort)
    if (ctx.signal?.aborted) return Exit.interrupt(ctx.fiberId)
    return first
  })

export const sleep = (ms: number): Effect<void, never, never> =>
  makeEffect(async (ctx) => {
    try {
      await ctx.clock.sleep(ms, ctx.signal)
      return ctx.signal?.aborted ? Exit.interrupt(ctx.fiberId) : Exit.succeed(undefined)
    } catch {
      return Exit.interrupt(ctx.fiberId)
    }
  })

export const sleepWith = <E>(ms: number, error: E): Effect<void, E, never> =>
  makeEffect(async (ctx) => {
    try {
      await ctx.clock.sleep(ms, ctx.signal)
      return Exit.succeed(undefined)
    } catch {
      return Exit.fail(error)
    }
  })

export const fork = <A, E, R>(self: Effect<A, E, R>): Effect<Fiber<A, E>, never, R> =>
  makeEffect(async (ctx) => {
    const controller = new AbortController()
    const onParentAbort = () => controller.abort()
    ctx.signal?.addEventListener("abort", onParentAbort, { once: true })
    const childCtx: RuntimeContext = { ...ctx, signal: controller.signal, fiberId: nextFiberId() }
    let status: "running" | "done" | "interrupted" = "running"
    const joined = self.run(childCtx).then((exit) => {
      status = "done"
      ctx.signal?.removeEventListener("abort", onParentAbort)
      return exit
    })
    const fiber: Fiber<A, E> = {
      id: childCtx.fiberId,
      get status() {
        return status
      },
      join: () => joined,
      async interrupt() {
        if (status === "running") {
          status = "interrupted"
          controller.abort()
        }
        await joined.catch(() => undefined)
      },
    }
    return Exit.succeed(fiber)
  })

export const join = <A, E>(fiber: Fiber<A, E>): Effect<A, E, never> =>
  makeEffect(async () => (await fiber.join()) as Exit<A, E>)

export const interrupt = <A, E>(fiber: Fiber<A, E>): Effect<void, never, never> =>
  makeEffect(async () => {
    await fiber.interrupt()
    return Exit.succeed(undefined)
  })

// Services / context -----------------------------------------------------------

export const provideService = <A, E, R, I, S>(
  self: Effect<A, E, R>,
  tag: Tag<I, S>,
  service: S,
): Effect<A, E, Exclude<R, I>> =>
  makeEffect((ctx) => {
    const services = new Map(ctx.services)
    services.set(tag.key, service)
    return self.run(ctx.withServices(services))
  })

export const service = <I, S>(tag: Tag<I, S>): Effect<S, never, I> =>
  makeEffect((ctx) => {
    if (!ctx.services.has(tag.key))
      return Promise.resolve(Exit.die(new Error(`missing service: ${tag.key}`)))
    return Promise.resolve(Exit.succeed(ctx.services.get(tag.key) as S))
  })

export const serviceOption = <I, S>(tag: Tag<I, S>): Effect<{ _tag: "Some"; value: S } | { _tag: "None" }, never, never> =>
  makeEffect((ctx) => {
    const found = ctx.services.get(tag.key)
    return Promise.resolve(Exit.succeed(found === undefined ? { _tag: "None" } : { _tag: "Some", value: found as S }))
  })

export const provide = <A, E, R, RS>(
  self: Effect<A, E, R>,
  layer: { build(ctx: RuntimeContext): Promise<Exit<{ map: ReadonlyMap<unknown, unknown> }, never>> } | { map: ReadonlyMap<unknown, unknown> },
): Effect<A, E, never> =>
  makeEffect(async (ctx) => {
    const built = await (("build" in layer ? layer.build(ctx) : Promise.resolve(Exit.succeed(layer))) as Promise<
      Exit<{ map: ReadonlyMap<unknown, unknown> }, never>
    >)
    if (!_isSuccess(built)) return built as Exit<A, E>
    const services = new Map(ctx.services)
    for (const [key, value] of built.value.map) services.set(key, value)
    return self.run(ctx.withServices(services))
  })

export const withSpan = <A, E, R>(
  name: string,
  self: Effect<A, E, R>,
  attributes: Record<string, unknown> = {},
): Effect<A, E, R> =>
  makeEffect(async (ctx) => {
    const span = ctx.tracer.span(name, attributes)
    try {
      const exit = await self.run(ctx)
      if (_isSuccess(exit)) span.setStatus("ok")
      else span.setStatus("error", Cause.pretty(exit.cause))
      return exit
    } finally {
      span.end()
    }
  })

export const log = (level: "trace" | "debug" | "info" | "warn" | "error", message: string, annotations?: Record<string, unknown>): Effect<void, never, never> =>
  makeEffect(async (ctx) => {
    ctx.logger.log(level, message, annotations)
    return Exit.succeed(undefined)
  })

export const annotate = <A, E, R>(self: Effect<A, E, R>, annotations: Record<string, unknown>): Effect<A, E, R> =>
  makeEffect(async (ctx) => {
    const logger: Logger = {
      log(level, message, extra) {
        ctx.logger.log(level, message, { ...annotations, ...extra })
      },
    }
    return self.run({ ...ctx, logger })
  })

export const tapCause = <A, E, R>(self: Effect<A, E, R>, f: (cause: Cause<E>) => Effect<unknown, never, never>): Effect<A, E, R> =>
  makeEffect(async (ctx) => {
    const exit = await self.run(ctx)
    if (!_isSuccess(exit)) await f(exit.cause).run(ctx)
    return exit
  })

export const exit = <A, E, R>(self: Effect<A, E, R>): Effect<Exit<A, E>, never, R> =>
  makeEffect(async (ctx) => Exit.succeed(await self.run(ctx)))

export const fromExit = <A, E>(value: Exit<A, E>): Effect<A, E, never> =>
  makeEffect(async () => value, () => value)

export const flip = <A, E, R>(self: Effect<A, E, R>): Effect<E, A, R> =>
  makeEffect(async (ctx) => {
    const result = await self.run(ctx)
    if (_isSuccess(result)) return Exit.fail(result.value)
    const failure = Cause.failureOption(result.cause)
    return failure._tag === "Some" ? Exit.succeed(failure.value) : (result as Exit<E, A>)
  })

export const scoped = <A, E, R>(f: (scope: Scope) => Effect<A, E, R>): Effect<A, E, R> =>
  makeEffect(async (ctx) => {
    const finalizers: Array<(exit: Exit<unknown, unknown>) => Promise<void>> = []
    const scope: Scope = {
      closed: false,
      addFinalizer(finalizer) {
        finalizers.push(finalizer)
      },
      async close(exit) {
        ;(scope as { closed: boolean }).closed = true
        for (const finalizer of finalizers.reverse()) {
          try {
            await finalizer(exit)
          } catch {
            // finalizers must not mask the primary failure
          }
        }
      },
    }
    const result = await f(scope).run(ctx)
    await scope.close(result)
    return result
  })

export const acquireRelease = <A, E, R>(
  acquire: Effect<A, E, R>,
  release: (a: A, exit: Exit<A, E>) => Effect<unknown, never, never>,
): Effect<A, E, R> =>
  makeEffect(async (ctx) => {
    const acquired = await acquire.run(ctx)
    if (!_isSuccess(acquired)) return acquired
    ctx.fiberRefs.set(FINALIZER_STACK, [
      ...((ctx.fiberRefs.get(FINALIZER_STACK) as unknown[]) ?? []),
      () => release(acquired.value, acquired).run(ctx),
    ])
    return acquired
  })

export const FINALIZER_STACK = Symbol.for("@zyraxon-ai/own-effect/finalizers")

export const acquireUseRelease = <A, E, R, B, E2, R2>(
  acquire: Effect<A, E, R>,
  use: (a: A) => Effect<B, E2, R2>,
  release: (a: A) => Effect<unknown, never, never>,
): Effect<B, E | E2, R | R2> =>
  makeEffect(async (ctx) => {
    const acquired = await acquire.run(ctx)
    if (!_isSuccess(acquired)) return acquired as Exit<B, E | E2>
    try {
      return await use(acquired.value).run(ctx)
    } finally {
      await release(acquired.value).run(ctx)
    }
  })

export const ensure = <A, E, R>(self: Effect<A, E, R>, finalizer: Effect<unknown, never, never>): Effect<A, E, R> =>
  makeEffect(async (ctx) => {
    try {
      return await self.run(ctx)
    } finally {
      await finalizer.run(ctx)
    }
  })

export const timed = <A, E, R>(self: Effect<A, E, R>): Effect<[A, number], E, R> =>
  makeEffect(async (ctx) => {
    const started = ctx.clock.now()
    const result = await self.run(ctx)
    const duration = ctx.clock.now() - started
    return _isSuccess(result) ? Exit.succeed([result.value, duration] as [A, number]) : (result as Exit<[A, number], E>)
  })

interface RuntimeHooks {
  runPromise: (effect: AnyEffect) => Promise<unknown>
  runSync: (effect: AnyEffect) => unknown
  runFork: (effect: AnyEffect) => Fiber<unknown, unknown>
}

let runtimeHooks: RuntimeHooks | undefined

/** Wired by `runtime.ts` so the fluent API can run effects without a cycle. */
export function setRuntimeHooks(hooks: RuntimeHooks): void {
  runtimeHooks = hooks
}

function requireHooks(): RuntimeHooks {
  if (!runtimeHooks) throw new Error("effect runtime is not initialised: import @zyraxon-ai/own-effect first")
  return runtimeHooks
}

const runtimeRunPromise = (self: AnyEffect) => requireHooks().runPromise(self)
const runtimeRunSync = (self: AnyEffect) => requireHooks().runSync(self)
const runtimeRunFork = (self: AnyEffect) => requireHooks().runFork(self)

export type { Chunk }
