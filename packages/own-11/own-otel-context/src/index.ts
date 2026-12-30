// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Async context propagation.
 *
 * `AsyncLocalStorageContextManager` keeps the active `Context` across awaits,
 * timers, promises and callbacks. `bind` freezes the context at bind time so
 * event handlers registered inside one request keep that request's span.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  ROOT_CONTEXT,
  setContextManager,
  type Context,
  type ContextManager,
} from '@zyraxon-ai/own-otel-api'

export { ROOT_CONTEXT, createContext, createContextKey } from '@zyraxon-ai/own-otel-api'
export type { Context, ContextKey, ContextManager } from '@zyraxon-ai/own-otel-api'

export interface AsyncContextOptions {
  /** Storage used to hold the active context (default: a new `AsyncLocalStorage`). */
  storage?: AsyncLocalStorage<Context>
}

export class AsyncLocalStorageContextManager implements ContextManager {
  private readonly storage: AsyncLocalStorage<Context>
  private enabled = false
  private readonly previous: ContextManager | null

  constructor(options: AsyncContextOptions = {}) {
    this.storage = options.storage ?? new AsyncLocalStorage<Context>()
    this.previous = null
  }

  active(): Context {
    return this.storage.getStore() ?? ROOT_CONTEXT
  }

  with<A, T = unknown>(ctx: Context, fn: (this: T, ...args: never[]) => A, thisArg?: T, ...args: unknown[]): A {
    return this.storage.run(ctx, () => (fn as (...inner: unknown[]) => A).apply(thisArg as T, args))
  }

  /** Bind a callback (or class instance) to a fixed context. */
  bind<T>(ctx: Context, target: T): T {
    if (typeof target === 'function') {
      const fn = target as unknown as (...args: unknown[]) => unknown
      return ((...args: unknown[]) => this.storage.run(ctx, () => fn(...args))) as unknown as T
    }
    return target
  }

  enable(): void {
    if (this.enabled) return
    this.enabled = true
    setContextManager(this)
  }

  disable(): void {
    if (!this.enabled) return
    this.enabled = false
    setContextManager(
      this.previous ?? {
        active: () => ROOT_CONTEXT,
        with: (ctx, fn, thisArg, ...args) => fn.apply(thisArg, args),
        bind: (_ctx, target) => target,
        enable: () => {},
        disable: () => {},
      },
    )
  }

  get isEnabled(): boolean {
    return this.enabled
  }

  /** Snapshot of the raw store, useful for diagnostics. */
  getStore(): Context | undefined {
    return this.storage.getStore()
  }
}

/** Create and enable a manager in one call. */
export function createContextManager(options: AsyncContextOptions = {}): AsyncLocalStorageContextManager {
  const manager = new AsyncLocalStorageContextManager(options)
  manager.enable()
  return manager
}

/** Enabled singleton used by `register()`. */
export const contextManager = new AsyncLocalStorageContextManager()

/** Install the singleton as the global context manager. */
export function register(): void {
  contextManager.enable()
}

/** Remove the global manager (falls back to the no-op implementation). */
export function unregister(): void {
  contextManager.disable()
}
