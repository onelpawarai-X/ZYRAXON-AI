// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError, isRetryable } from "./errors.ts"

export interface RetryOptions {
  attempts?: number
  minDelayMs?: number
  maxDelayMs?: number
  factor?: number
  jitter?: boolean
  isRetryable?: (error: unknown) => boolean
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void
  signal?: AbortSignal
  random?: () => number
}

export interface RetryContext {
  attempt: number
  startedAt: number
  elapsedMs: number
}

export class RetryExhaustedError extends DbError {
  constructor(readonly attempts: number, readonly lastError: unknown) {
    super({
      code: "DB_RETRY_EXHAUSTED",
      category: "connection",
      message: `operation failed after ${attempts} attempt${attempts === 1 ? "" : "s"}: ${
        lastError instanceof Error ? lastError.message : String(lastError)
      }`,
      retryable: false,
      cause: lastError,
      details: { attempts },
    })
    this.name = "RetryExhaustedError"
  }
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DbError({ code: "DB_ABORTED", category: "internal", message: "operation aborted", cause: signal.reason }))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DbError({ code: "DB_ABORTED", category: "internal", message: "operation aborted", cause: signal?.reason }))
    }
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

export function retryDelay(attempt: number, options: RetryOptions = {}, error?: unknown): number {
  const min = options.minDelayMs ?? 50
  const max = options.maxDelayMs ?? 2_000
  const factor = options.factor ?? 2
  const retryAfter = (error as { details?: { retryAfterMs?: unknown } } | undefined)?.details?.retryAfterMs
  const base = Math.min(max, min * factor ** Math.max(0, attempt - 1))
  const jittered = options.jitter === false ? base : base * (0.5 + (options.random ?? Math.random)() * 0.5)
  const delay = typeof retryAfter === "number" && Number.isFinite(retryAfter) ? Math.max(retryAfter, jittered) : jittered
  return Math.round(Math.min(max * 10, delay))
}

export async function retry<T>(fn: (context: RetryContext) => Promise<T> | T, options: RetryOptions = {}): Promise<T> {
  const attempts = Math.max(1, options.attempts ?? 3)
  const shouldRetry = options.isRetryable ?? isRetryable
  const startedAt = Date.now()
  let lastError: unknown
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await fn({ attempt, startedAt, elapsedMs: Date.now() - startedAt })
    } catch (error) {
      lastError = error
      if (!shouldRetry(error)) throw error
      if (attempt >= attempts) break
      const delay = retryDelay(attempt, options, error)
      options.onRetry?.(error, attempt, delay)
      await sleep(delay, options.signal)
    }
  }
  if (lastError instanceof RetryExhaustedError) throw lastError
  throw new RetryExhaustedError(attempts, lastError)
}
