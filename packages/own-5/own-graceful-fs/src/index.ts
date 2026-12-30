// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Retrying `fs` wrapper: queues work under a concurrency cap and retries the
 * transient failures (`EMFILE`, `ENFILE`, `EAGAIN`, `EBUSY`, `ETIMEDOUT`,
 * `EINTR`) that make naive filesystem code flaky under load.
 */

import * as fs from "node:fs"
import { createRequire } from "node:module"

export const RETRY_CODES = new Set(["EMFILE", "ENFILE", "EAGAIN", "EBUSY", "ETIMEDOUT", "EINTR"])

export interface GracefulFsConfig {
  /** Retries per operation. Default 3. */
  maxRetries?: number
  /** Maximum in-flight asynchronous operations. Default 256. */
  maxConcurrent?: number
  /** Base delay between retries in milliseconds. Default 2. */
  retryDelay?: number
}

export interface GracefulFsMetrics {
  calls: number
  retries: number
  failures: number
  queued: number
  active: number
  peakActive: number
  syncRetries: number
}

const config: Required<GracefulFsConfig> = { maxRetries: 3, maxConcurrent: 256, retryDelay: 2 }

export const metrics: GracefulFsMetrics = {
  calls: 0,
  retries: 0,
  failures: 0,
  queued: 0,
  active: 0,
  peakActive: 0,
  syncRetries: 0,
}

export function configure(next: GracefulFsConfig): void {
  if (next.maxRetries !== undefined) config.maxRetries = next.maxRetries
  if (next.maxConcurrent !== undefined) config.maxConcurrent = Math.max(1, next.maxConcurrent)
  if (next.retryDelay !== undefined) config.retryDelay = Math.max(0, next.retryDelay)
}

export function resetMetrics(): void {
  metrics.calls = 0
  metrics.retries = 0
  metrics.failures = 0
  metrics.queued = 0
  metrics.active = 0
  metrics.peakActive = 0
  metrics.syncRetries = 0
}

export function queueStats(): { queued: number; active: number; peakActive: number } {
  return { queued: metrics.queued, active: metrics.active, peakActive: metrics.peakActive }
}

export function isRetryable(error: unknown): boolean {
  const code = (error as { code?: string })?.code
  return typeof code === "string" && RETRY_CODES.has(code)
}

const waiting: Array<() => void> = []

function acquire(task: () => void): void {
  if (metrics.active < config.maxConcurrent) {
    metrics.active++
    metrics.peakActive = Math.max(metrics.peakActive, metrics.active)
    task()
    return
  }
  metrics.queued++
  waiting.push(() => {
    metrics.queued--
    metrics.active++
    metrics.peakActive = Math.max(metrics.peakActive, metrics.active)
    task()
  })
}

function release(): void {
  metrics.active = Math.max(0, metrics.active - 1)
  const next = waiting.shift()
  if (next) next()
}

function sleepSync(ms: number): void {
  if (ms <= 0) return
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

type NodeCallback = (error: NodeJS.ErrnoException | null, ...results: unknown[]) => void

/** Runs a callback-style filesystem operation with retries and concurrency limiting. */
export function callWithRetry(
  operation: (...args: unknown[]) => void,
  args: readonly unknown[],
  callback: NodeCallback,
): void {
  metrics.calls++
  acquire(() => {
    const attempt = (retriesLeft: number): void => {
      operation(...args, (error: NodeJS.ErrnoException | null, ...results: unknown[]) => {
        if (error && isRetryable(error) && retriesLeft > 0) {
          metrics.retries++
          setTimeout(() => attempt(retriesLeft - 1), config.retryDelay * (config.maxRetries - retriesLeft + 1))
          return
        }
        if (error) metrics.failures++
        release()
        callback(error, ...results)
      })
    }
    attempt(config.maxRetries)
  })
}

/** Runs a synchronous filesystem operation with retries. */
export function callSyncWithRetry<T>(operation: (...args: unknown[]) => T, args: readonly unknown[]): T {
  metrics.calls++
  let attempt = 0
  for (;;) {
    try {
      return operation(...args)
    } catch (error) {
      if (!isRetryable(error) || attempt >= config.maxRetries) {
        metrics.failures++
        throw error
      }
      attempt++
      metrics.syncRetries++
      sleepSync(config.retryDelay * attempt)
    }
  }
}

/** Wraps a callback-style function so it retries transient filesystem errors. */
export function wrapFunction<T extends (...args: never[]) => void>(operation: T): T {
  return function wrapped(this: unknown, ...args: unknown[]) {
    const callback = args.pop() as NodeCallback
    if (typeof callback !== "function") throw new TypeError("expected a callback as the last argument")
    callWithRetry(operation as unknown as (...args: unknown[]) => void, args, callback)
  } as unknown as T
}

/** Wraps a promise-returning function with the same retry policy. */
export function wrapPromiseFunction<T extends (...args: never[]) => Promise<unknown>>(operation: T): T {
  return async function wrapped(this: unknown, ...args: unknown[]) {
    let attempt = 0
    for (;;) {
      try {
        return await operation(...(args as never[]))
      } catch (error) {
        if (!isRetryable(error) || attempt >= config.maxRetries) {
          metrics.failures++
          throw error
        }
        attempt++
        metrics.retries++
        await new Promise((resolve) => setTimeout(resolve, config.retryDelay * attempt))
      }
    }
  } as unknown as T
}

const ASYNC_METHODS = [
  "access",
  "appendFile",
  "chmod",
  "chown",
  "close",
  "copyFile",
  "cp",
  "fchmod",
  "fchown",
  "fdatasync",
  "fstat",
  "fsync",
  "ftruncate",
  "futimes",
  "lchmod",
  "lchown",
  "link",
  "lstat",
  "lutimes",
  "mkdir",
  "mkdtemp",
  "open",
  "opendir",
  "read",
  "readdir",
  "readFile",
  "readlink",
  "realpath",
  "rename",
  "rm",
  "rmdir",
  "stat",
  "symlink",
  "truncate",
  "unlink",
  "utimes",
  "write",
  "writeFile",
] as const

const SYNC_METHODS = ASYNC_METHODS.map((name) => `${name}Sync`)

const SKIP = new Set([
  "promises",
  "exists",
  "existsSync",
  "watch",
  "watchFile",
  "unwatchFile",
  "createReadStream",
  "createWriteStream",
  "Stats",
  "ReadStream",
  "WriteStream",
  "Dir",
  "Dirent",
  "constants",
  "default",
])

type AnyRecord = Record<string, unknown>

const originalFns = new Map<string, unknown>()

// ESM namespace objects are frozen in Bun, so patching targets the mutable
// CommonJS exports object (what `require("node:fs")` consumers observe).
const mutableFs = createRequire(import.meta.url)("node:fs") as AnyRecord

export class PatchError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PatchError"
  }
}

function buildAsync(): AnyRecord {
  const result: AnyRecord = {}
  for (const name of ASYNC_METHODS) {
    const original = (fs as unknown as AnyRecord)[name]
    if (typeof original !== "function") continue
    result[name] = wrapFunction(original as (...args: never[]) => void)
  }
  return result
}

function buildSync(): AnyRecord {
  const result: AnyRecord = {}
  for (const name of SYNC_METHODS) {
    const original = (fs as unknown as AnyRecord)[name]
    if (typeof original !== "function") continue
    result[name] = (...args: unknown[]) => callSyncWithRetry(original as (...args: unknown[]) => unknown, args)
  }
  return result
}

function buildPromises(): AnyRecord {
  const result: AnyRecord = {}
  for (const name of ASYNC_METHODS) {
    const original = (fs.promises as unknown as AnyRecord)[name]
    if (typeof original !== "function") continue
    result[name] = wrapPromiseFunction((original as (...args: never[]) => Promise<unknown>).bind(fs.promises) as never)
  }
  return result
}

export interface GracefulFs extends Record<string, unknown> {
  promises: AnyRecord
  patch: () => void
  unpatch: () => void
  metrics: GracefulFsMetrics
  configure: typeof configure
  resetMetrics: typeof resetMetrics
  queueStats: typeof queueStats
  wrapFunction: typeof wrapFunction
  wrapPromiseFunction: typeof wrapPromiseFunction
  callWithRetry: typeof callWithRetry
  callSyncWithRetry: typeof callSyncWithRetry
}

function createGracefulFs(): GracefulFs {
  const base: AnyRecord = {}
  for (const key of Object.keys(fs)) {
    if (SKIP.has(key)) continue
    base[key] = (fs as unknown as AnyRecord)[key]
  }
  return {
    ...base,
    ...buildAsync(),
    ...buildSync(),
    promises: buildPromises(),
    patch,
    unpatch,
    metrics,
    configure,
    resetMetrics,
    queueStats,
    wrapFunction,
    wrapPromiseFunction,
    callWithRetry,
    callSyncWithRetry,
  } as GracefulFs
}

export function patch(): void {
  for (const name of [...ASYNC_METHODS, ...SYNC_METHODS]) {
    const replacement = (gracefulFs as AnyRecord)[name]
    if (typeof replacement !== "function") continue
    if (!originalFns.has(name)) originalFns.set(name, mutableFs[name])
    try {
      mutableFs[name] = replacement
    } catch (error) {
      throw new PatchError(`cannot patch fs.${name}: ${(error as Error).message}`)
    }
  }
}

export function unpatch(): void {
  for (const [name, original] of originalFns) {
    try {
      mutableFs[name] = original
    } catch {
      // restoring a frozen binding is a no-op
    }
  }
  originalFns.clear()
}

export const gracefulFs: GracefulFs = createGracefulFs()

export default gracefulFs
