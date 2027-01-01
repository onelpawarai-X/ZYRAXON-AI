// Copyright (c) 2027 onelpawarai. All rights reserved.

import { APICallError, RetryError, isAbortError } from "./errors.ts"

export interface RetryOptions {
  maxRetries?: number
  initialDelayMs?: number
  maxDelayMs?: number
  backoffFactor?: number
  jitter?: boolean
  /** Decides whether an error is worth retrying. */
  isRetryable?: (error: unknown) => boolean
  onRetry?: (info: { attempt: number; error: unknown; delayMs: number }) => void
  abortSignal?: AbortSignal
}

const RETRYABLE_MESSAGE = /(rate.?limit|overloaded|timeout|temporar|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|fetch failed)/i

export function defaultIsRetryable(error: unknown): boolean {
  if (isAbortError(error)) return false
  if (APICallError.isInstance(error)) return error.isRetryable
  const status = (error as { status?: number; statusCode?: number })?.status ?? (error as { statusCode?: number })?.statusCode
  if (typeof status === "number") return status === 408 || status === 409 || status === 429 || status >= 500
  return RETRYABLE_MESSAGE.test((error as Error)?.message ?? "")
}

/**
 * Exponential backoff with optional jitter, honouring provider
 * `retry-after` hints and abort signals.
 */
export async function retryWithExponentialBackoff<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const maxRetries = options.maxRetries ?? 2
  const initialDelayMs = options.initialDelayMs ?? 500
  const maxDelayMs = options.maxDelayMs ?? 30_000
  const factor = options.backoffFactor ?? 2
  const isRetryable = options.isRetryable ?? defaultIsRetryable
  const errors: unknown[] = []

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options.abortSignal?.aborted) throw new DOMException("aborted", "AbortError")
    try {
      return await fn()
    } catch (error) {
      errors.push(error)
      if (attempt === maxRetries || !isRetryable(error)) {
        if (errors.length > 1) throw new RetryError((error as Error)?.message ?? "unknown error", errors)
        throw error
      }
      const hinted = APICallError.isInstance(error) ? error.retryAfterMs : undefined
      const base = Math.min(initialDelayMs * factor ** attempt, maxDelayMs)
      const delay = hinted ?? (options.jitter === false ? base : Math.round(base / 2 + Math.random() * (base / 2)))
      options.onRetry?.({ attempt, error, delayMs: delay })
      await sleepWithSignal(delay, options.abortSignal)
    }
  }
  throw new RetryError("retry loop exited unexpectedly", errors)
}

export function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("aborted", "AbortError"))
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException("aborted", "AbortError"))
    }
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

/** Reads an SSE/JSON error body into a structured `APICallError`. */
export async function toAPICallError(options: {
  url: string
  response: Response
  requestBodyValues?: unknown
}): Promise<APICallError> {
  const body = await options.response.text().catch(() => "")
  let data: unknown
  try {
    data = body ? JSON.parse(body) : undefined
  } catch {
    data = undefined
  }
  const message =
    (data as { error?: { message?: string } })?.error?.message ??
    (data as { message?: string })?.message ??
    `HTTP ${options.response.status} ${options.response.statusText}`.trim()
  const headers: Record<string, string> = {}
  options.response.headers.forEach((value, key) => {
    headers[key] = value
  })
  return new APICallError({
    message,
    url: options.url,
    requestBodyValues: options.requestBodyValues,
    statusCode: options.response.status,
    responseHeaders: headers,
    responseBody: body,
    data,
  })
}
