// Copyright (c) 2027 onelpawarai. All rights reserved.

import { randomBytes } from "node:crypto"
import { Cause, Exit } from "./core.ts"
import { EffectAsyncError, nextFiberId, runSyncInternal, setRuntimeHooks } from "./effect.ts"
import { Layer } from "./context.ts"
import type { Clock, Context, Fiber, Layer as LayerType, Logger, RuntimeContext, Span, Tracer } from "./types.ts"

export class EffectFailure extends Error {
  readonly effectCause: Cause<unknown>
  constructor(cause: Cause<unknown>) {
    super(Cause.pretty(cause))
    this.name = "EffectFailure"
    this.effectCause = cause
  }
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason ?? new Error("aborted"))
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort)
        resolve()
      }, ms)
      const onAbort = () => {
        clearTimeout(timer)
        reject(signal?.reason ?? new Error("aborted"))
      }
      signal?.addEventListener("abort", onAbort, { once: true })
    }),
}

/** Deterministic clock: `sleep` advances virtual time instead of waiting. */
export class TestClock implements Clock {
  private current: number
  readonly sleeps: number[] = []
  constructor(start = 0) {
    this.current = start
  }
  now(): number {
    return this.current
  }
  async sleep(ms: number): Promise<void> {
    this.sleeps.push(ms)
    this.current += ms
    await Promise.resolve()
  }
  advance(ms: number): void {
    this.current += ms
  }
}

export class ConsoleLogger implements Logger {
  readonly entries: Array<{ level: string; message: string; annotations?: Record<string, unknown> }> = []
  constructor(private readonly options: { silent?: boolean; level?: "trace" | "debug" | "info" | "warn" | "error" } = {}) {}
  log(level: "trace" | "debug" | "info" | "warn" | "error", message: string, annotations?: Record<string, unknown>): void {
    this.entries.push({ level, message, annotations })
    if (this.options.silent) return
    const threshold = this.options.level ?? "info"
    const order = ["trace", "debug", "info", "warn", "error"]
    if (order.indexOf(level) < order.indexOf(threshold)) return
    const suffix = annotations && Object.keys(annotations).length ? ` ${JSON.stringify(annotations)}` : ""
    console.log(`[${level}] ${message}${suffix}`)
  }
}

export class InMemoryTracer implements Tracer {
  readonly finishedSpans: Span[] = []
  private readonly activeSpans: Span[] = []

  span(name: string, attributes: Record<string, unknown> = {}): Span {
    const parent = this.activeSpans.at(-1)
    const span = new MemorySpan(name, attributes, parent?.traceId ?? randomHex(16), parent?.spanId)
    this.activeSpans.push(span)
    const originalEnd = span.end.bind(span)
    span.end = () => {
      originalEnd()
      const index = this.activeSpans.indexOf(span)
      if (index >= 0) this.activeSpans.splice(index, 1)
      this.finishedSpans.push(span)
    }
    return span
  }
}

class MemorySpan implements Span {
  readonly traceId: string
  readonly spanId = randomHex(8)
  readonly parentSpanId?: string
  readonly startTime = Date.now()
  readonly attributes: Record<string, unknown>
  readonly events: Array<{ name: string; at: number; attributes?: Record<string, unknown> }> = []
  readonly status: { code: "unset" | "ok" | "error"; message?: string } = { code: "unset" }
  endTime?: number
  constructor(
    readonly name: string,
    attributes: Record<string, unknown>,
    traceId: string,
    parentSpanId?: string,
  ) {
    this.attributes = { ...attributes }
    this.traceId = traceId
    this.parentSpanId = parentSpanId
  }
  setAttribute(key: string, value: unknown): void {
    this.attributes[key] = value
  }
  addEvent(name: string, attributes?: Record<string, unknown>): void {
    this.events.push({ name, at: Date.now(), attributes })
  }
  setStatus(status: "ok" | "error", message?: string): void {
    this.status.code = status
    if (message) this.status.message = message
  }
  end(): void {
    this.endTime ??= Date.now()
  }
}

function randomHex(bytes: number): string {
  return randomBytes(bytes).toString("hex")
}

export interface RuntimeOptions {
  services?: ReadonlyMap<unknown, unknown> | Context<unknown>
  clock?: Clock
  logger?: Logger
  tracer?: Tracer
  signal?: AbortSignal
}

export function makeRuntimeContext(options: RuntimeOptions = {}): RuntimeContext {
  const services = options.services
    ? "map" in options.services
      ? options.services.map
      : (options.services as ReadonlyMap<unknown, unknown>)
    : new Map()
  const base: RuntimeContext = {
    services,
    signal: options.signal,
    fiberId: nextFiberId(),
    clock: options.clock ?? systemClock,
    logger: options.logger ?? new ConsoleLogger({ level: "warn" }),
    tracer: options.tracer ?? new InMemoryTracer(),
    fiberRefs: new Map(),
    withServices(next) {
      return { ...base, services: next }
    },
    withSignal(signal) {
      return { ...base, signal }
    },
  }
  return base
}

export class Runtime {
  readonly context: RuntimeContext
  constructor(context: RuntimeContext) {
    this.context = context
  }

  async runExit<A, E>(effect: import("./types.ts").Effect<A, E, unknown>): Promise<Exit<A, E>> {
    return effect.run(this.context)
  }

  async runPromise<A, E>(effect: import("./types.ts").Effect<A, E, unknown>): Promise<A> {
    const exit = await effect.run(this.context)
    if (exit._tag === "Success") return exit.value
    throw new EffectFailure(exit.cause as Cause<unknown>)
  }

  runSync<A, E>(effect: import("./types.ts").Effect<A, E, unknown>): A {
    const exit = runSyncInternal(effect as never, this.context)
    if (!exit) throw new EffectAsyncError()
    if (exit._tag === "Success") return exit.value as A
    throw new EffectFailure(exit.cause as Cause<unknown>)
  }

  runFork<A, E>(effect: import("./types.ts").Effect<A, E, unknown>): Fiber<A, E> {
    const controller = new AbortController()
    const childContext = { ...this.context, signal: controller.signal, fiberId: nextFiberId() }
    let status: "running" | "done" | "interrupted" = "running"
    const joined = effect.run(childContext).then((exit) => {
      status = "done"
      return exit
    })
    return {
      id: childContext.fiberId,
      get status() {
        return status
      },
      join: () => joined,
      async interrupt() {
        status = "interrupted"
        controller.abort()
        await joined.catch(() => undefined)
      },
    }
  }

  /** Runs an effect and returns the raw `Exit`, never throwing. */
  async runExitSafe<A, E>(effect: import("./types.ts").Effect<A, E, unknown>): Promise<Exit<A, E>> {
    return effect.run(this.context)
  }
}

export function makeRuntime(options: RuntimeOptions = {}): Runtime {
  return new Runtime(makeRuntimeContext(options))
}

export const defaultRuntime = makeRuntime()

setRuntimeHooks({
  runPromise: (effect) => defaultRuntime.runPromise(effect),
  runSync: (effect) => defaultRuntime.runSync(effect),
  runFork: (effect) => defaultRuntime.runFork(effect),
})

/** Runtime that owns a built layer and disposes it on shutdown. */
export class ManagedRuntime<A> {
  static make<A>(layer: LayerType<A, never, never>, options: RuntimeOptions = {}): ManagedRuntime<A> {
    return new ManagedRuntime(layer, options)
  }

  private context?: RuntimeContext
  readonly runtimeOptions: RuntimeOptions
  constructor(
    private readonly layer: LayerType<A, never, never>,
    options: RuntimeOptions = {},
  ) {
    this.runtimeOptions = options
  }

  async context_(): Promise<RuntimeContext> {
    if (!this.context) {
      const base = makeRuntimeContext(this.runtimeOptions)
      const built = await this.layer.build(base)
      if (built._tag !== "Success") throw new EffectFailure(built.cause as Cause<unknown>)
      this.context = base.withServices(built.value.map)
    }
    return this.context
  }

  async runPromise<B, E>(effect: import("./types.ts").Effect<B, E, unknown>): Promise<B> {
    const ctx = await this.context_()
    const exit = await effect.run(ctx)
    if (exit._tag === "Success") return exit.value
    throw new EffectFailure(exit.cause as Cause<unknown>)
  }

  async runExit<B, E>(effect: import("./types.ts").Effect<B, E, unknown>): Promise<Exit<B, E>> {
    const ctx = await this.context_()
    return effect.run(ctx)
  }

  async runFork<B, E>(effect: import("./types.ts").Effect<B, E, unknown>): Promise<Fiber<B, E>> {
    const ctx = await this.context_()
    return new Runtime(ctx).runFork(effect)
  }

  async dispose(): Promise<void> {
    this.context = undefined
  }
}



/** Builds a layer once and returns its services as a plain map. */
export async function buildLayer<A>(layer: LayerType<A, never, never>, options: RuntimeOptions = {}): Promise<ReadonlyMap<unknown, unknown>> {
  const ctx = makeRuntimeContext(options)
  const built = await Layer.build(layer, ctx)
  if (built._tag !== "Success") throw new EffectFailure(built.cause as Cause<unknown>)
  return built.value.map
}
