// Copyright (c) 2026 onelpawarai. All rights reserved.

import { APICallError, TimeoutError, isAbortError } from "@zyraxon-ai/own-provider"

export interface RetryOptions {
  maxRetries?: number
  initialDelayMs?: number
  maxDelayMs?: number
  backoff?: "exponential" | "linear" | "fixed"
  jitter?: boolean
  /** Hard ceiling for a server-supplied Retry-After. */
  maxRetryAfterMs?: number
  respectRetryAfter?: boolean
  retryOn?: (error: unknown, attempt: number) => boolean
  /** Random source, injectable for deterministic tests. */
  random?: () => number
  onRetry?: (info: RetryInfo) => void
}

export interface RetryInfo {
  attempt: number
  maxRetries: number
  delayMs: number
  error: unknown
  reason: string
}

export const DEFAULT_RETRY: Required<Omit<RetryOptions, "retryOn" | "onRetry" | "random">> = {
  maxRetries: 3,
  initialDelayMs: 500,
  maxDelayMs: 20_000,
  backoff: "exponential",
  jitter: true,
  maxRetryAfterMs: 60_000,
  respectRetryAfter: true,
}

export function isRetryableError(error: unknown): boolean {
  if (APICallError.isInstance(error)) return error.isRetryable
  if (error instanceof TimeoutError) return true
  if (isAbortError(error)) return false
  if (error instanceof TypeError) return true // fetch network failure
  const code = (error as { code?: string } | undefined)?.code
  if (typeof code === "string") {
    return /ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|UND_ERR|EPIPE/i.test(code)
  }
  return false
}

export function computeBackoffDelay(attempt: number, options: RetryOptions = {}): number {
  const config = { ...DEFAULT_RETRY, ...options }
  const random = options.random ?? Math.random
  const base =
    config.backoff === "exponential"
      ? config.initialDelayMs * 2 ** (attempt - 1)
      : config.backoff === "linear"
        ? config.initialDelayMs * attempt
        : config.initialDelayMs
  const jitter = config.jitter ? base * (0.5 + random() * 0.5) : base
  return Math.min(config.maxDelayMs, Math.round(jitter))
}

export function retryDelayFor(error: unknown, attempt: number, options: RetryOptions = {}): number {
  const config = { ...DEFAULT_RETRY, ...options }
  if (config.respectRetryAfter && APICallError.isInstance(error)) {
    const hinted = error.retryAfterSeconds !== undefined ? error.retryAfterSeconds * 1000 : undefined
    if (hinted !== undefined && hinted > 0) return Math.min(config.maxRetryAfterMs, Math.round(hinted))
  }
  return computeBackoffDelay(attempt, options)
}

export function shouldRetry(error: unknown, attempt: number, options: RetryOptions = {}): boolean {
  const maxRetries = options.maxRetries ?? DEFAULT_RETRY.maxRetries
  if (attempt > maxRetries) return false
  if (isAbortError(error)) return false
  if (options.retryOn) return options.retryOn(error, attempt)
  return isRetryableError(error)
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("Aborted"))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new Error("Aborted"))
    }
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

/** Runs `fn` with retries, reporting each retry through `options.onRetry`. */
export async function withRetries<T>(fn: (attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  let attempt = 1
  for (;;) {
    try {
      return await fn(attempt)
    } catch (error) {
      if (!shouldRetry(error, attempt, options)) throw error
      const delayMs = retryDelayFor(error, attempt, options)
      options.onRetry?.({
        attempt,
        maxRetries: options.maxRetries ?? DEFAULT_RETRY.maxRetries,
        delayMs,
        error,
        reason: error instanceof Error ? error.message : String(error),
      })
      await sleep(delayMs)
      attempt++
    }
  }
}
