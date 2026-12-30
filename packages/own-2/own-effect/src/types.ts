// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { Cause, Chunk, Exit } from "./core.ts"

export interface Logger {
  log(level: "trace" | "debug" | "info" | "warn" | "error", message: string, annotations?: Record<string, unknown>): void
}

export interface Clock {
  now(): number
  sleep(ms: number, signal?: AbortSignal): Promise<void>
}

export interface Span {
  readonly name: string
  readonly traceId: string
  readonly spanId: string
  readonly parentSpanId?: string
  readonly startTime: number
  setAttribute(key: string, value: unknown): void
  addEvent(name: string, attributes?: Record<string, unknown>): void
  setStatus(status: "ok" | "error", message?: string): void
  end(): void
  readonly attributes: Record<string, unknown>
  readonly events: ReadonlyArray<{ name: string; at: number; attributes?: Record<string, unknown> }>
  readonly status: { code: "unset" | "ok" | "error"; message?: string }
  readonly endTime?: number
}

export interface Tracer {
  span(name: string, attributes?: Record<string, unknown>): Span
  readonly finishedSpans: ReadonlyArray<Span>
}

export interface RuntimeContext {
  readonly services: ReadonlyMap<unknown, unknown>
  readonly signal?: AbortSignal
  readonly fiberId: number
  readonly clock: Clock
  readonly logger: Logger
  readonly tracer: Tracer
  readonly fiberRefs: Map<unknown, unknown>
  withServices(services: ReadonlyMap<unknown, unknown>): RuntimeContext
  withSignal(signal: AbortSignal): RuntimeContext
}

export interface Fiber<A, E> {
  readonly id: number
  join(): Promise<Exit<A, E>>
  interrupt(): Promise<void>
  readonly status: "running" | "done" | "interrupted"
}

export interface Scope {
  addFinalizer(finalizer: (exit: Exit<unknown, unknown>) => Promise<void>): void
  close(exit: Exit<unknown, unknown>): Promise<void>
  closed: boolean
}

export interface EffectMethods<A, E, R> {
  pipe(): Effect<A, E, R>
  map<B>(f: (a: A) => B): Effect<B, E, R>
  flatMap<B, E2, R2>(f: (a: A) => Effect<B, E2, R2>): Effect<B, E | E2, R | R2>
  tap<B, E2, R2>(f: (a: A) => Effect<B, E2, R2>): Effect<A, E | E2, R | R2>
  zip<B, E2, R2>(that: Effect<B, E2, R2>): Effect<[A, B], E | E2, R | R2>
  zipRight<B, E2, R2>(that: Effect<B, E2, R2>): Effect<B, E | E2, R | R2>
  zipLeft<B, E2, R2>(that: Effect<B, E2, R2>): Effect<A, E | E2, R | R2>
  as<B>(value: B): Effect<B, E, R>
  asVoid(): Effect<void, E, R>
  catchAll<B, E2, R2>(f: (error: E) => Effect<B, E2, R2>): Effect<A | B, E2, R | R2>
  catchTag<K extends string, B, E2, R2>(
    tag: K,
    f: (error: Extract<E, { _tag: K }>) => Effect<B, E2, R2>,
  ): Effect<A | B, E2 | Exclude<E, { _tag: K }>, R | R2>
  catchAllDefect<B, E2, R2>(f: (defect: unknown) => Effect<B, E2, R2>): Effect<A | B, E | E2, R | R2>
  mapError<E2>(f: (error: E) => E2): Effect<A, E2, R>
  orElse<B, E2, R2>(that: Effect<B, E2, R2>): Effect<A | B, E2, R | R2>
  retry(options: RetryOptions): Effect<A, E, R>
  repeat(options: RetryOptions): Effect<A, E, R>
  timeout(ms: number): Effect<A, E | TimeoutError, R>
  race<B, E2, R2>(that: Effect<B, E2, R2>): Effect<A | B, E | E2, R | R2>
  provide<RS>(layer: Layer<RS, never, R> | Context<RS>): Effect<A, E, never>
  provideService<I, S>(tag: Tag<I, S>, service: S): Effect<A, E, Exclude<R, I>>
  ensuring(finalizer: Effect<unknown, never, R>): Effect<A, E, R>
  fork(): Effect<Fiber<A, E>, never, R>
  runPromise(): Promise<A>
  runSync(): A
  runFork(): Fiber<A, E>
}

export interface Effect<A, E = never, R = never> extends EffectMethods<A, E, R> {
  readonly _tag: "Effect"
  [Symbol.iterator](): Generator<Effect<A, E, R>, A, any>
  readonly _A: (_: never) => A
  readonly _E: (_: never) => E
  readonly _R: (_: never) => R
  run(ctx: RuntimeContext): Promise<Exit<A, E>>
}

export interface RetryOptions {
  times?: number
  delayMs?: number
  maxDelayMs?: number
  jitter?: boolean
  factor?: number
  while?: (error: unknown) => boolean
  onRetry?: (info: { attempt: number; error: unknown; delayMs: number }) => void
}

export interface TimeoutError {
  readonly _tag: "TimeoutError"
  readonly message: string
  readonly timeoutMs: number
}

export class SchemaError extends Error {
  readonly issues: ReadonlyArray<{ path: ReadonlyArray<string | number>; message: string; code: string }>
  constructor(issues: ReadonlyArray<{ path: ReadonlyArray<string | number>; message: string; code: string }>) {
    super(`schema validation failed: ${issues.map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`).join("; ")}`)
    this.name = "SchemaError"
    this.issues = issues
  }
}

export interface Layer<A, E = never, R = never> {
  readonly _tag: "Layer"
  readonly _A: (_: never) => A
  readonly _E: (_: never) => E
  readonly _R: (_: never) => R
  build(ctx: RuntimeContext): Promise<Exit<Context<A>, E>>
}

export interface Context<A> {
  readonly map: ReadonlyMap<unknown, unknown>
  readonly _A: (_: never) => A
}

export interface Tag<I, S> {
  readonly key: string
  readonly _I: (_: never) => I
  readonly _S: (_: never) => S
  of(service: S): Context<I>
}

export interface Stream<A, E = never, R = never> {
  readonly _tag: "Stream"
  readonly _A: (_: never) => A
  readonly _E: (_: never) => E
  readonly _R: (_: never) => R
  runCollect(ctx: RuntimeContext): Promise<Exit<Chunk<A>, E>>
  runForEach<B, E2, R2>(f: (a: A) => Effect<B, E2, R2>, ctx: RuntimeContext): Promise<Exit<void, E | E2>>
  toAsyncIterable(ctx: RuntimeContext): AsyncIterable<A>
}

