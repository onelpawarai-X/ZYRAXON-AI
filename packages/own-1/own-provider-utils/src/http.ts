// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  APICallError,
  AuthenticationError,
  ContextLengthError,
  ModelNotFoundError,
  RateLimitError,
  TimeoutError,
  extractErrorCode,
  extractErrorMessage,
  isAbortError,
  type JSONValue,
} from "@zyraxon-ai/own-provider"
import type { HeaderInput } from "./headers.ts"
import { buildUserAgent, mergeHeaders, normalizeHeaders, parseRateLimitHeaders } from "./headers.ts"
import { appendQuery, joinURL, redactURL } from "./url.ts"
import { DEFAULT_RETRY, computeBackoffDelay, isRetryableError, sleep, type RetryOptions } from "./retry.ts"
import type { RateLimiter } from "./rate-limit.ts"
import { KeyPool, type KeyState } from "./keys.ts"
import type { ResponseCache } from "./cache.ts"
import type { MetricsSink } from "./metrics.ts"
import { noopMetrics } from "./metrics.ts"
import type { Logger } from "./logger.ts"
import { noopLogger } from "./logger.ts"
import { parseJson } from "./json.ts"

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface HttpClientConfig {
  provider: string
  baseURL?: string
  apiKey?: string | string[] | (() => string | Promise<string>)
  keyPool?: KeyPool
  /** Builds auth headers for a resolved key (default: `Authorization: Bearer`). */
  authHeader?: (apiKey: string) => Record<string, string>
  headers?: HeaderInput | (() => HeaderInput | Promise<HeaderInput>)
  queryParams?: Record<string, string | number | boolean | undefined>
  fetch?: FetchLike
  timeoutMs?: number
  retries?: RetryOptions
  rateLimiter?: RateLimiter
  cache?: ResponseCache
  metrics?: MetricsSink
  logger?: Logger
  userAgent?: string
  generateRequestId?: () => string
  /** Hook for request signing (AWS SigV4) applied right before fetch. */
  signRequest?: (request: {
    method: string
    url: string
    headers: Record<string, string>
    body?: string
  }) => Record<string, string> | Promise<Record<string, string>>
}

export interface HttpRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  body?: JSONValue | string | Uint8Array
  headers?: HeaderInput
  query?: Record<string, string | number | boolean | undefined>
  signal?: AbortSignal
  timeoutMs?: number
  retries?: RetryOptions | false
  cache?: boolean | { ttlMs?: number; key?: string }
  /** Skip reading the body so callers can consume the stream themselves. */
  stream?: boolean
  /** Extra context for metrics and errors. */
  modelId?: string
}

export interface HttpResponse {
  status: number
  statusText: string
  ok: boolean
  headers: Record<string, string>
  url: string
  requestId: string
  attempts: number
  fromCache: boolean
  body?: ReadableStream<Uint8Array>
  text(): Promise<string>
  json<T = unknown>(): Promise<T>
}

export function hashString(input: string): string {
  let hash = 0xcbf29ce484222325n
  const prime = 0x100000001b3n
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i))
    hash = (hash * prime) & 0xffffffffffffffffn
  }
  return hash.toString(16).padStart(16, "0")
}

function mergeSignals(
  signal: AbortSignal | undefined,
  timeoutMs: number | undefined,
): { signal: AbortSignal; cleanup: () => void; timedOut: () => boolean } {
  const controller = new AbortController()
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const onAbort = () => controller.abort(signal?.reason)
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason)
    else signal.addEventListener("abort", onAbort, { once: true })
  }
  if (timeoutMs !== undefined && timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true
      controller.abort(new Error(`Request timed out after ${timeoutMs}ms`))
    }, timeoutMs)
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      if (timer) clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
    },
    timedOut: () => timedOut,
  }
}

function isContextLengthMessage(message: string): boolean {
  return /context (length|window)|maximum context|too many tokens|prompt is too long|input is too long/i.test(message)
}

export function buildApiError(options: {
  url: string
  status: number
  statusText: string
  body: string
  headers: Record<string, string>
  provider: string
  modelId?: string
  attempt: number
  requestBodyValues?: JSONValue
}): APICallError {
  const { url, status, statusText, body, headers, provider, modelId, attempt } = options
  const rateLimit = parseRateLimitHeaders(headers)
  const message = extractErrorMessage(body) ?? `${provider} request failed with ${status} ${statusText}`
  const base = {
    url: redactURL(url),
    statusCode: status,
    responseHeaders: headers,
    responseBody: body,
    provider,
    modelId,
    attempt,
    code: extractErrorCode(body),
    retryAfterSeconds: rateLimit.retryAfterMs !== undefined ? rateLimit.retryAfterMs / 1000 : undefined,
    requestBodyValues: options.requestBodyValues,
  }
  if (status === 429) return new RateLimitError(message, { ...base, limit: rateLimit.limit, remaining: rateLimit.remaining, resetAt: rateLimit.resetAt })
  if (status === 401 || status === 403) return new AuthenticationError(message, base)
  if (status === 404) return new ModelNotFoundError(message, base)
  if (isContextLengthMessage(message)) return new ContextLengthError(message, base)
  return new APICallError(message, base)
}

function safeJsonValue(text: string): JSONValue {
  try {
    return JSON.parse(text) as JSONValue
  } catch {
    return text
  }
}

/**
 * Shared HTTP layer for every own-stack provider: retries with jittered
 * backoff, Retry-After support, timeouts, rate limiting, key rotation,
 * response caching, metrics and structured errors.
 */
export class HttpClient {
  readonly provider: string
  readonly baseURL: string
  private readonly config: HttpClientConfig
  private readonly fetchImpl: FetchLike
  private readonly metrics: MetricsSink
  private readonly logger: Logger
  private readonly keyPool?: KeyPool
  private requestCounter = 0

  constructor(config: HttpClientConfig) {
    this.provider = config.provider
    this.baseURL = config.baseURL ?? ""
    this.config = config
    this.fetchImpl = config.fetch ?? ((input, init) => fetch(input, init))
    this.metrics = config.metrics ?? noopMetrics
    this.logger = config.logger ?? noopLogger
    if (config.keyPool) this.keyPool = config.keyPool
    else if (Array.isArray(config.apiKey) && config.apiKey.length > 1) this.keyPool = new KeyPool(config.apiKey)
  }

  private nextRequestId(): string {
    if (this.config.generateRequestId) return this.config.generateRequestId()
    this.requestCounter++
    return `${this.provider}-${Date.now().toString(36)}-${this.requestCounter.toString(36)}`
  }

  private async resolveAuth(): Promise<{ headers: Record<string, string>; state?: KeyState }> {
    const authHeader = this.config.authHeader ?? ((key: string) => ({ Authorization: `Bearer ${key}` }))
    if (this.keyPool) {
      const state = this.keyPool.next()
      return { headers: authHeader(state.key), state }
    }
    const source = this.config.apiKey
    if (!source) return { headers: {} }
    const key = typeof source === "function" ? await source() : Array.isArray(source) ? source[0] : source
    if (!key) return { headers: {} }
    return { headers: authHeader(key) }
  }

  private async baseHeaders(): Promise<Record<string, string>> {
    const dynamic = typeof this.config.headers === "function" ? await this.config.headers() : this.config.headers
    return mergeHeaders(
      { "user-agent": buildUserAgent([this.config.userAgent, `zyraxon-own/${this.provider}`]), accept: "application/json" },
      dynamic,
    )
  }

  async request(path: string, options: HttpRequestOptions = {}): Promise<HttpResponse> {
    const method = options.method ?? "GET"
    const url = appendQuery(joinURL(this.baseURL, path), { ...(this.config.queryParams ?? {}), ...(options.query ?? {}) })
    const requestId = this.nextRequestId()
    const startedAt = Date.now()
    const retryOptions: RetryOptions =
      options.retries === false ? { maxRetries: 0 } : { ...DEFAULT_RETRY, ...(this.config.retries ?? {}), ...(options.retries ?? {}) }
    const binaryBody = options.body instanceof Uint8Array ? options.body : undefined
    const bodyText =
      binaryBody !== undefined
        ? undefined
        : typeof options.body === "string"
          ? options.body
          : options.body === undefined
            ? undefined
            : JSON.stringify(options.body)
    const headers = await this.baseHeaders()
    if (bodyText !== undefined && !("content-type" in headers)) headers["content-type"] = "application/json"

    const cacheEnabled = method === "GET" && options.cache !== false && this.config.cache !== undefined
    const cacheKey = typeof options.cache === "object" && options.cache.key ? options.cache.key : hashString(`${method} ${url} ${bodyText ?? ""}`)
    if (cacheEnabled) {
      const cached = this.config.cache?.get(cacheKey)
      if (cached) {
        this.metrics.record({ name: "cache.hit", timestamp: Date.now(), provider: this.provider, modelId: options.modelId, requestId })
        return this.responseFromCache(cached, requestId)
      }
      this.metrics.record({ name: "cache.miss", timestamp: Date.now(), provider: this.provider, modelId: options.modelId, requestId })
    }

    let lastError: unknown
    const maxAttempts = Math.max(1, (retryOptions.maxRetries ?? 0) + 1)

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const auth = await this.resolveAuth()
      let requestHeaders = mergeHeaders(headers, auth.headers, options.headers)
      if (this.config.signRequest) {
        const signed = await this.config.signRequest({ method, url, headers: requestHeaders, body: bodyText })
        requestHeaders = mergeHeaders(requestHeaders, signed)
      }
      this.metrics.record({
        name: "request.start",
        timestamp: Date.now(),
        provider: this.provider,
        modelId: options.modelId,
        requestId,
        attempt,
        labels: { method },
      })
      this.logger.debug("http request", { requestId, method, url: redactURL(url), attempt, provider: this.provider })

      if (this.config.rateLimiter) await this.config.rateLimiter.acquire(options.signal)
      const timeoutMs = options.timeoutMs ?? this.config.timeoutMs
      const timeout = mergeSignals(options.signal, timeoutMs)
      let response: Response
      try {
        response = await this.fetchImpl(url, {
          method,
          headers: requestHeaders,
          body: (binaryBody ?? bodyText) as never,
          signal: timeout.signal,
        })
      } catch (error) {
        timeout.cleanup()
        if (options.signal?.aborted) throw options.signal.reason ?? error
        if (timeout.timedOut()) {
          lastError = new TimeoutError(`Request to ${this.provider} timed out after ${timeoutMs}ms`, {
            timeoutMs: timeoutMs ?? 0,
            url: redactURL(url),
            cause: error,
          })
        } else if (isAbortError(error)) {
          lastError = error
        } else {
          lastError = new APICallError(`Network error calling ${this.provider}: ${(error as Error).message}`, {
            url: redactURL(url),
            provider: this.provider,
            modelId: options.modelId,
            cause: error,
            isRetryable: true,
            attempt,
          })
        }
        this.metrics.record({
          name: "request.error",
          timestamp: Date.now(),
          provider: this.provider,
          modelId: options.modelId,
          requestId,
          attempt,
          durationMs: Date.now() - startedAt,
          error: lastError,
        })
        if (attempt < maxAttempts && isRetryableError(lastError)) {
          const delayMs = computeBackoffDelay(attempt, retryOptions)
          this.metrics.record({
            name: "request.retry",
            timestamp: Date.now(),
            provider: this.provider,
            modelId: options.modelId,
            requestId,
            attempt,
            durationMs: delayMs,
            error: lastError,
          })
          retryOptions.onRetry?.({ attempt, maxRetries: retryOptions.maxRetries ?? 0, delayMs, error: lastError, reason: "network" })
          await sleep(delayMs, options.signal)
          continue
        }
        throw lastError
      }

      timeout.cleanup()
      const responseHeaders = normalizeHeaders(response.headers)
      if (!response.ok) {
        const errorBody = await response.text().catch(() => "")
        const error = buildApiError({
          url,
          status: response.status,
          statusText: response.statusText,
          body: errorBody,
          headers: responseHeaders,
          provider: this.provider,
          modelId: options.modelId,
          attempt,
          requestBodyValues: bodyText ? safeJsonValue(bodyText) : undefined,
        })
        if (auth.state) {
          this.keyPool?.recordFailure(auth.state, {
            rateLimited: response.status === 429,
            unauthorized: response.status === 401 || response.status === 403,
          })
        }
        if (response.status === 429) {
          const rateLimit = parseRateLimitHeaders(responseHeaders)
          this.metrics.record({
            name: "rate_limit",
            timestamp: Date.now(),
            provider: this.provider,
            modelId: options.modelId,
            requestId,
            attempt,
            status: 429,
            value: rateLimit.retryAfterMs,
          })
          const limiter = this.config.rateLimiter as { onRateLimited?: (ms?: number) => void } | undefined
          limiter?.onRateLimited?.(rateLimit.retryAfterMs)
        }
        this.metrics.record({
          name: "request.error",
          timestamp: Date.now(),
          provider: this.provider,
          modelId: options.modelId,
          requestId,
          attempt,
          status: response.status,
          durationMs: Date.now() - startedAt,
          error,
        })
        this.logger.warn("http error", { requestId, status: response.status, provider: this.provider, message: error.message, attempt })

        const canRotateKey = Boolean(auth.state) && (response.status === 429 || response.status === 401 || response.status === 403)
        if (attempt < maxAttempts && (error.isRetryable || canRotateKey)) {
          const rateLimit = parseRateLimitHeaders(responseHeaders)
          const delayMs =
            rateLimit.retryAfterMs !== undefined && rateLimit.retryAfterMs > 0
              ? Math.min(retryOptions.maxRetryAfterMs ?? 60_000, rateLimit.retryAfterMs)
              : computeBackoffDelay(attempt, retryOptions)
          this.metrics.record({
            name: "request.retry",
            timestamp: Date.now(),
            provider: this.provider,
            modelId: options.modelId,
            requestId,
            attempt,
            durationMs: delayMs,
            status: response.status,
          })
          retryOptions.onRetry?.({ attempt, maxRetries: retryOptions.maxRetries ?? 0, delayMs, error, reason: `status ${response.status}` })
          if (canRotateKey) this.metrics.record({ name: "key.rotate", timestamp: Date.now(), provider: this.provider, requestId, attempt })
          await sleep(delayMs, options.signal)
          continue
        }
        throw error
      }

      if (auth.state) this.keyPool?.recordSuccess(auth.state, Date.now() - startedAt)
      const limiter = this.config.rateLimiter as { onSuccess?: () => void; updateFromHeaders?: (h: unknown) => void } | undefined
      limiter?.onSuccess?.()
      const rateLimit = parseRateLimitHeaders(responseHeaders)
      limiter?.updateFromHeaders?.(rateLimit)

      const body = options.stream ? (response.body ?? undefined) : undefined
      const text = options.stream ? undefined : await response.text()

      if (cacheEnabled && text !== undefined) {
        const ttlMs = typeof options.cache === "object" ? options.cache.ttlMs : undefined
        this.config.cache?.set(
          cacheKey,
          { status: response.status, statusText: response.statusText, headers: responseHeaders, body: text, url },
          ttlMs,
        )
      }

      this.metrics.record({
        name: "request.end",
        timestamp: Date.now(),
        provider: this.provider,
        modelId: options.modelId,
        requestId,
        attempt,
        status: response.status,
        durationMs: Date.now() - startedAt,
      })

      return {
        status: response.status,
        statusText: response.statusText,
        ok: true,
        headers: responseHeaders,
        url,
        requestId,
        attempts: attempt,
        fromCache: false,
        body,
        text: async () => {
          if (text !== undefined) return text
          throw new Error("Body already consumed as a stream")
        },
        json: async <T = unknown>() => parseJson<T>(text ?? ""),
      }
    }

    throw lastError ?? new Error("Request failed")
  }

  private responseFromCache(
    cached: { status: number; statusText: string; headers: Record<string, string>; body: string; url: string },
    requestId: string,
  ): HttpResponse {
    return {
      status: cached.status,
      statusText: cached.statusText,
      ok: cached.status >= 200 && cached.status < 300,
      headers: cached.headers,
      url: cached.url,
      requestId,
      attempts: 0,
      fromCache: true,
      text: async () => cached.body,
      json: async <T = unknown>() => parseJson<T>(cached.body),
    }
  }

  async requestJson<T = unknown>(path: string, options: HttpRequestOptions = {}): Promise<{ data: T; response: HttpResponse }> {
    const response = await this.request(path, options)
    return { data: await response.json<T>(), response }
  }

  async postJson<T = unknown>(path: string, body: JSONValue, options: HttpRequestOptions = {}): Promise<{ data: T; response: HttpResponse }> {
    return this.requestJson<T>(path, { ...options, method: "POST", body })
  }

  /** Opens a streaming POST; the caller is responsible for consuming the body. */
  async stream(path: string, body: JSONValue, options: HttpRequestOptions = {}): Promise<HttpResponse> {
    return this.request(path, { ...options, method: "POST", body, stream: true })
  }
}

export function createHttpClient(config: HttpClientConfig): HttpClient {
  return new HttpClient(config)
}
