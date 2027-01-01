// Copyright (c) 2027 onelpawarai. All rights reserved.

import { Aws4FetchError } from "./errors.ts"
import { AwsV4Signer, type AwsBody, type AwsCredentials, type AwsV4SignerInit } from "./signer.ts"

export interface AwsClientMetrics {
  requests: number
  retries: number
  failures: number
  totalDurationMs: number
  lastStatus?: number
}

export interface AwsClientOptions extends AwsCredentials {
  service?: string
  region?: string
  /** Number of retries after the first attempt. */
  retries?: number
  initRetryMs?: number
  maxRetryMs?: number
  fetch?: typeof globalThis.fetch
  headers?: Record<string, string>
  onRetry?: (info: { attempt: number; status?: number; error?: unknown; delayMs: number }) => void
  /** Fixed clock for deterministic signatures. */
  now?: () => Date
}

export interface AwsRequestOptions extends RequestInit {
  service?: string
  region?: string
  unsignedPayload?: boolean
  signQuery?: boolean
  expiresIn?: number
  allHeaders?: boolean
  singleEncode?: boolean
  /** Overrides the `Host` header used for signing (virtual-host style S3). */
  host?: string
}

const RETRYABLE_CODES = new Set(["ECONNRESET", "ETIMEDOUT", "EPIPE", "ECONNREFUSED", "EAI_AGAIN", "ENOTFOUND", "UND_ERR_SOCKET"])

export class AwsClient {
  readonly credentials: AwsCredentials
  readonly service: string
  readonly region: string
  readonly retries: number
  readonly initRetryMs: number
  readonly maxRetryMs: number
  readonly metrics: AwsClientMetrics = { requests: 0, retries: 0, failures: 0, totalDurationMs: 0 }
  private readonly fetchImpl: typeof globalThis.fetch
  private readonly defaultHeaders: Record<string, string>
  private readonly onRetry?: AwsClientOptions["onRetry"]
  private readonly now: () => Date

  constructor(options: AwsClientOptions) {
    if (!options.accessKeyId || !options.secretAccessKey)
      throw new Aws4FetchError("MISSING_CREDENTIALS", "AwsClient requires accessKeyId and secretAccessKey")
    this.credentials = {
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
      sessionToken: options.sessionToken,
    }
    this.service = options.service ?? "s3"
    this.region = options.region ?? "us-east-1"
    this.retries = options.retries ?? 2
    this.initRetryMs = options.initRetryMs ?? 50
    this.maxRetryMs = options.maxRetryMs ?? 5_000
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis)
    this.defaultHeaders = options.headers ?? {}
    this.onRetry = options.onRetry
    this.now = options.now ?? (() => new Date())
  }

  /** Signs a request without sending it. */
  async sign(input: RequestInfo | URL, init: AwsRequestOptions = {}): Promise<Request> {
    const request = new Request(input, init as RequestInit)
    const body = request.method === "GET" || request.method === "HEAD" ? undefined : await readBody(request, init.body as AwsBody | undefined)
    const headers = { ...this.defaultHeaders }
    request.headers.forEach((value, key) => {
      headers[key] = value
    })
    const signer = await AwsV4Signer.create({
      ...this.credentials,
      url: request.url,
      method: request.method,
      headers,
      body: body as unknown as BodyInit | undefined,
      region: init.region ?? this.region,
      service: init.service ?? this.service,
      datetime: this.now(),
      signQuery: init.signQuery,
      allHeaders: init.allHeaders,
      singleEncode: init.singleEncode,
      unsignedPayload: init.unsignedPayload,
      expiresIn: init.expiresIn,
      host: init.host,
    })
    const signed = await signer.sign()
    return new Request(signed.url, {
      method: signed.method,
      headers: signed.headers,
      body: body === undefined ? undefined : (body as unknown as BodyInit),
      signal: request.signal,
    })
  }

  async presign(input: RequestInfo | URL, init: AwsRequestOptions & { expiresIn?: number } = {}): Promise<string> {
    const request = new Request(input, init as RequestInit)
    const signer = await AwsV4Signer.create({
      ...this.credentials,
      url: request.url,
      method: request.method,
      headers: { ...this.defaultHeaders },
      region: init.region ?? this.region,
      service: init.service ?? this.service,
      datetime: this.now(),
      host: init.host,
    })
    return signer.presign(init.expiresIn ?? 86400)
  }

  /**
   * Signs and sends a request, retrying transient failures with exponential
   * backoff and jitter. Non-2xx responses are returned (callers decide), while
   * exhausted retries and transport errors surface as `Aws4FetchError`.
   */
  async fetch(input: RequestInfo | URL, init: AwsRequestOptions = {}): Promise<Response> {
    let lastError: unknown
    let lastStatus: number | undefined
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      const startedAt = Date.now()
      try {
        const request = await this.sign(input, init)
        this.metrics.requests++
        const response = await this.fetchImpl(request)
        this.metrics.totalDurationMs += Date.now() - startedAt
        this.metrics.lastStatus = response.status
        if (Aws4FetchError.isRetryableStatus(response.status) && attempt < this.retries) {
          const delay = this.retryDelay(attempt, response.headers.get("retry-after"))
          this.metrics.retries++
          this.onRetry?.({ attempt, status: response.status, delayMs: delay })
          await response.body?.cancel().catch(() => {})
          await sleep(delay, request.signal)
          continue
        }
        return response
      } catch (error) {
        lastError = error
        lastStatus = undefined
        this.metrics.totalDurationMs += Date.now() - startedAt
        if (isAbort(error) || attempt >= this.retries) break
        const delay = this.retryDelay(attempt)
        this.metrics.retries++
        this.onRetry?.({ attempt, error, delayMs: delay })
        await sleep(delay)
      }
    }
    this.metrics.failures++
    if (isAbort(lastError)) throw new Aws4FetchError("ABORTED", "request aborted", { cause: lastError })
    throw new Aws4FetchError(
      "RETRY_EXHAUSTED",
      `request failed after ${this.metrics.retries + 1} attempts: ${(lastError as Error)?.message ?? "unknown error"}`,
      { status: lastStatus, retryable: true, attempts: this.retries + 1, cause: lastError },
    )
  }

  /** Convenience helper that throws on non-2xx responses. */
  async fetchOk(input: RequestInfo | URL, init: AwsRequestOptions = {}): Promise<Response> {
    const response = await this.fetch(input, init)
    if (!response.ok) {
      this.metrics.failures++
      const body = await response.text().catch(() => "")
      throw new Aws4FetchError("HTTP_ERROR", `HTTP ${response.status} ${response.statusText}: ${body.slice(0, 512)}`, {
        status: response.status,
        requestId: response.headers.get("x-amzn-requestid") ?? undefined,
        retryable: Aws4FetchError.isRetryableStatus(response.status),
        attempts: this.metrics.requests,
      })
    }
    return response
  }

  private retryDelay(attempt: number, retryAfter?: string | null): number {
    if (retryAfter) {
      const seconds = Number(retryAfter)
      if (!Number.isNaN(seconds)) return Math.min(seconds * 1000, this.maxRetryMs)
      const at = Date.parse(retryAfter)
      if (!Number.isNaN(at)) return Math.min(Math.max(at - Date.now(), 0), this.maxRetryMs)
    }
    const base = Math.min(this.initRetryMs * 2 ** attempt, this.maxRetryMs)
    return Math.round(base / 2 + Math.random() * (base / 2))
  }
}

async function readBody(request: Request, explicit?: AwsBody): Promise<Uint8Array | undefined> {
  if (explicit !== undefined && explicit !== null) return bodyToBytes(explicit)
  if (!request.body) return undefined
  return new Uint8Array(await request.clone().arrayBuffer())
}

async function bodyToBytes(body: AwsBody): Promise<Uint8Array> {
  if (typeof body === "string") return new TextEncoder().encode(body)
  if (body instanceof Uint8Array) return body
  if (body instanceof ArrayBuffer) return new Uint8Array(body)
  if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
  if (body instanceof URLSearchParams) return new TextEncoder().encode(body.toString())
  if (typeof Blob !== "undefined" && body instanceof Blob) return new Uint8Array(await body.arrayBuffer())
  if (typeof ReadableStream !== "undefined" && body instanceof ReadableStream) {
    const chunks: Uint8Array[] = []
    const reader = body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(new Uint8Array(value as Uint8Array))
    }
    const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)
    const out = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      out.set(chunk, offset)
      offset += chunk.byteLength
    }
    return out
  }
  return new TextEncoder().encode(String(body))
}

function isAbort(error: unknown): boolean {
  return (error as Error)?.name === "AbortError"
}

export function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

export type { AwsV4SignerInit }
