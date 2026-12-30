// Copyright (c) 2026 onelpawarai. All rights reserved.

import { BrowserError, isRetryableError } from "./errors"

export interface RetryOptions {
  attempts?: number
  baseDelayMs?: number
  maxDelayMs?: number
  factor?: number
  jitter?: number
  signal?: AbortSignal
  isRetryable?: (error: unknown, attempt: number) => boolean
  onRetry?: (info: { attempt: number; error: unknown; delayMs: number }) => void
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new BrowserError("aborted", { code: "closed" }))
    }
    if (signal?.aborted) return onAbort()
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

/** Exponential backoff with full jitter, abort-aware. */
export function backoffDelay(attempt: number, options: RetryOptions = {}): number {
  const { baseDelayMs = 50, maxDelayMs = 2_000, factor = 2, jitter = 0.25 } = options
  const raw = Math.min(maxDelayMs, baseDelayMs * factor ** Math.max(0, attempt - 1))
  const spread = raw * jitter
  return Math.max(0, Math.round(raw - spread + Math.random() * spread * 2))
}

export async function retry<T>(fn: (attempt: number) => Promise<T> | T, options: RetryOptions = {}): Promise<T> {
  const { attempts = 3, signal } = options
  const isRetryable = options.isRetryable ?? ((error) => isRetryableError(error))
  let lastError: unknown
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (signal?.aborted) throw new BrowserError("aborted", { code: "closed" })
    try {
      return await fn(attempt)
    } catch (error) {
      lastError = error
      if (attempt === attempts || !isRetryable(error, attempt)) throw error
      const delayMs = backoffDelay(attempt, options)
      options.onRetry?.({ attempt, error, delayMs })
      await sleep(delayMs, signal)
    }
  }
  throw lastError
}

export interface PollOptions {
  timeoutMs?: number
  intervalMs?: number
  signal?: AbortSignal
  message?: string
}

/** Polls `predicate` until it returns a truthy value; used for actionability waits. */
export async function poll<T>(predicate: () => Promise<T | undefined | null | false> | T | undefined | null | false, options: PollOptions = {}): Promise<T> {
  const { timeoutMs = 30_000, intervalMs = 100, signal, message } = options
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  while (Date.now() <= deadline) {
    if (signal?.aborted) throw new BrowserError("aborted", { code: "closed" })
    try {
      const value = await predicate()
      if (value) return value as T
      lastError = undefined
    } catch (error) {
      lastError = error
    }
    await sleep(intervalMs, signal)
  }
  const suffix = lastError instanceof Error ? `: ${lastError.message}` : ""
  throw new BrowserError(message ?? `condition not met within ${timeoutMs}ms${suffix}`, {
    code: "timeout",
    cause: lastError,
    details: { timeoutMs },
  })
}
