// Copyright (c) 2026 onelpawarai. All rights reserved.

/** HTTP client with retries, timeouts, JSON helpers and SSE/NDJSON streaming. */

export class HttpClientError extends Error {
  readonly code: string
  readonly status?: number
  readonly url: string
  readonly body?: string
  constructor(message: string, options: { code?: string; status?: number; url: string; body?: string; cause?: unknown }) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "HttpClientError"
    this.code = options.code ?? "HTTP_ERROR"
    this.status = options.status
    this.url = options.url
    this.body = options.body
  }
}

export interface RetryConfig {
  maxAttempts: number
  baseDelayMs: number
  maxDelayMs: number
  jitter: boolean
  retryOnStatus: number[]
}

export interface HttpClientOptions {
  baseUrl?: string
  headers?: Record<string, string>
  timeoutMs?: number
  retry?: Partial<RetryConfig>
  fetch?: typeof fetch
}

export interface RequestOptions {
  method?: string
  headers?: Record<string, string>
  query?: Record<string, string | number | boolean | undefined>
  body?: unknown
  signal?: AbortSignal
  timeoutMs?: number
  retries?: number
}

const defaultRetry: RetryConfig = {
  maxAttempts: 3,
  baseDelayMs: 200,
  maxDelayMs: 5_000,
  jitter: true,
  retryOnStatus: [408, 425, 429, 500, 502, 503, 504],
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export class HttpClient {
  private readonly options: HttpClientOptions
  private readonly retry: RetryConfig

  constructor(options: HttpClientOptions = {}) {
    this.options = options
    this.retry = { ...defaultRetry, ...options.retry }
  }

  private url(path: string, query?: RequestOptions["query"]): string {
    const base = this.options.baseUrl ?? ""
    const target = path.startsWith("http://") || path.startsWith("https://") ? path : `${base}${path}`
    if (!query) return target
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query)) if (value !== undefined) params.set(key, String(value))
    const qs = params.toString()
    return qs ? `${target}${target.includes("?") ? "&" : "?"}${qs}` : target
  }

  async request(path: string, options: RequestOptions = {}): Promise<Response> {
    const fetchImpl = this.options.fetch ?? fetch
    const url = this.url(path, options.query)
    const maxAttempts = options.retries ?? this.retry.maxAttempts
    const timeoutMs = options.timeoutMs ?? this.options.timeoutMs
    let lastError: unknown

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const controller = new AbortController()
      const onAbort = () => controller.abort(options.signal?.reason)
      options.signal?.addEventListener("abort", onAbort, { once: true })
      const timer = timeoutMs === undefined ? undefined : setTimeout(() => controller.abort(new Error("timeout")), timeoutMs)
      try {
        const response = await fetchImpl(url, {
          method: options.method ?? (options.body === undefined ? "GET" : "POST"),
          headers: {
            ...(options.body === undefined ? {} : { "content-type": "application/json" }),
            ...this.options.headers,
            ...options.headers,
          },
          body: options.body === undefined ? undefined : typeof options.body === "string" ? options.body : JSON.stringify(options.body),
          signal: controller.signal,
        })
        if (!response.ok) {
          const body = await response.text().catch(() => "")
          if (attempt < maxAttempts && this.retry.retryOnStatus.includes(response.status)) {
            lastError = new HttpClientError(`HTTP ${response.status}`, { status: response.status, url, body, code: "HTTP_STATUS" })
            await sleep(this.delay(attempt, response.headers.get("retry-after")))
            continue
          }
          throw new HttpClientError(`HTTP ${response.status} for ${url}${body ? `: ${body.slice(0, 500)}` : ""}`, {
            status: response.status,
            url,
            body,
            code: "HTTP_STATUS",
          })
        }
        return response
      } catch (error) {
        lastError = error
        const retryable =
          !(error instanceof HttpClientError) || error.code === "HTTP_STATUS" || error.code === "HTTP_NETWORK"
        if (attempt >= maxAttempts || !retryable) {
          if (error instanceof HttpClientError) throw error
          throw new HttpClientError(`request to ${url} failed: ${(error as Error).message}`, {
            code: "HTTP_NETWORK",
            url,
            cause: error,
          })
        }
        await sleep(this.delay(attempt))
      } finally {
        if (timer) clearTimeout(timer)
        options.signal?.removeEventListener("abort", onAbort)
      }
    }
    throw new HttpClientError(`request to ${url} failed`, { code: "HTTP_NETWORK", url, cause: lastError })
  }

  private delay(attempt: number, retryAfter?: string | null): number {
    if (retryAfter) {
      const seconds = Number(retryAfter)
      if (Number.isFinite(seconds)) return Math.min(seconds * 1000, this.retry.maxDelayMs)
    }
    const exponential = Math.min(this.retry.baseDelayMs * 2 ** (attempt - 1), this.retry.maxDelayMs)
    return this.retry.jitter ? exponential / 2 + Math.random() * (exponential / 2) : exponential
  }

  async json<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const response = await this.request(path, options)
    const text = await response.text()
    if (!text) return undefined as T
    try {
      return JSON.parse(text) as T
    } catch (error) {
      throw new HttpClientError(`invalid JSON from ${path}`, { code: "HTTP_INVALID_JSON", url: path, body: text, cause: error })
    }
  }

  async text(path: string, options: RequestOptions = {}): Promise<string> {
    return (await this.request(path, options)).text()
  }

  async bytes(path: string, options: RequestOptions = {}): Promise<Uint8Array> {
    return new Uint8Array(await (await this.request(path, options)).arrayBuffer())
  }

  /** Yields `data:` payloads from a server-sent event stream. */
  async *sse(path: string, options: RequestOptions = {}): AsyncGenerator<string, void> {
    const response = await this.request(path, {
      ...options,
      headers: { accept: "text/event-stream", ...options.headers },
    })
    if (!response.body) throw new HttpClientError(`empty stream from ${path}`, { code: "HTTP_NO_BODY", url: path })
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let index = buffer.indexOf("\n\n")
      while (index !== -1) {
        const chunk = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        const data = chunk
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart())
          .join("\n")
        if (data) yield data
        index = buffer.indexOf("\n\n")
      }
    }
    const tail = buffer
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n")
    if (tail) yield tail
  }

  /** Yields one decoded JSON value per newline-delimited line. */
  async *ndjson<T>(path: string, options: RequestOptions = {}): AsyncGenerator<T, void> {
    const response = await this.request(path, options)
    if (!response.body) throw new HttpClientError(`empty stream from ${path}`, { code: "HTTP_NO_BODY", url: path })
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ""
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let index = buffer.indexOf("\n")
      while (index !== -1) {
        const line = buffer.slice(0, index).trim()
        buffer = buffer.slice(index + 1)
        if (line) yield JSON.parse(line) as T
        index = buffer.indexOf("\n")
      }
    }
    const tail = buffer.trim()
    if (tail) yield JSON.parse(tail) as T
  }
}
