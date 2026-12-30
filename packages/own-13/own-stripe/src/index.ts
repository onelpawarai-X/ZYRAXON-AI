// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface StripeClientOptions {
  apiKey: string
  baseUrl?: string
  apiVersion?: string
  maxRetries?: number
  timeoutMs?: number
  fetch?: typeof fetch
}

export class StripeError extends Error {
  readonly status: number
  readonly code?: string
  readonly type?: string
  readonly requestId?: string

  constructor(message: string, status: number, code?: string, type?: string, requestId?: string) {
    super(message)
    this.name = "StripeError"
    this.status = status
    this.code = code
    this.type = type
    this.requestId = requestId
  }
}

export interface StripeList<T> {
  object: "list"
  data: T[]
  has_more: boolean
  url: string
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function backoff(attempt: number, retryAfter?: string | null) {
  const seconds = Number(retryAfter)
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 20_000)
  return Math.min(250 * 2 ** attempt, 8_000)
}

function flatten(value: unknown, prefix: string, out: Record<string, string>) {
  if (value === undefined || value === null) return
  if (Array.isArray(value)) {
    value.forEach((item, index) => flatten(item, `${prefix}[${index}]`, out))
    return
  }
  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      flatten(child, prefix ? `${prefix}[${key}]` : key, out)
    }
    return
  }
  out[prefix] = String(value)
}

function encodeForm(params: Record<string, unknown>) {
  const out: Record<string, string> = {}
  flatten(params, "", out)
  return new URLSearchParams(out).toString()
}

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index)
  return diff === 0
}

export class StripeClient {
  readonly apiKey: string
  readonly baseUrl: string
  readonly apiVersion: string
  readonly maxRetries: number
  readonly timeoutMs: number
  readonly fetchImpl: typeof fetch

  constructor(options: StripeClientOptions) {
    this.apiKey = options.apiKey
    this.baseUrl = options.baseUrl ?? "https://api.stripe.com/v1/"
    this.apiVersion = options.apiVersion ?? "2026-01-01"
    this.maxRetries = options.maxRetries ?? 2
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.fetchImpl = options.fetch ?? fetch
  }

  async request<T>(
    method: string,
    path: string,
    params?: Record<string, unknown>,
    options: { idempotencyKey?: string; headers?: Record<string, string> } = {},
  ): Promise<T> {
    const url = new URL(path.replace(/^\//, ""), this.baseUrl)
    const body = method === "GET" || method === "DELETE" ? undefined : encodeForm(params ?? {})
    if (method === "GET" && params) {
      const query: Record<string, string> = {}
      flatten(params, "", query)
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
    }

    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), this.timeoutMs)
      try {
        const response = await this.fetchImpl(url, {
          method,
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            "Stripe-Version": this.apiVersion,
            "Content-Type": "application/x-www-form-urlencoded",
            ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
            ...options.headers,
          },
          body,
          signal: controller.signal,
        })
        const requestId = response.headers.get("request-id") ?? undefined
        const text = await response.text()
        const data: unknown = text ? JSON.parse(text) : {}
        if (!response.ok) {
          const envelope = data as { error?: { message?: string; code?: string; type?: string } }
          const retryable = response.status === 429 || response.status >= 500
          if (retryable && attempt < this.maxRetries) {
            await sleep(backoff(attempt, response.headers.get("retry-after")))
            continue
          }
          throw new StripeError(
            envelope.error?.message ?? `Stripe request failed (${response.status})`,
            response.status,
            envelope.error?.code,
            envelope.error?.type,
            requestId,
          )
        }
        return data as T
      } catch (error) {
        if (error instanceof StripeError) throw error
        if (attempt >= this.maxRetries) throw error
        await sleep(backoff(attempt))
      } finally {
        clearTimeout(timer)
      }
    }
  }

  get<T>(path: string, params?: Record<string, unknown>) {
    return this.request<T>("GET", path, params)
  }

  post<T>(path: string, params?: Record<string, unknown>, options?: { idempotencyKey?: string }) {
    return this.request<T>("POST", path, params, options)
  }

  delete<T>(path: string, params?: Record<string, unknown>) {
    return this.request<T>("DELETE", path, params)
  }

  async *autoPaging<T extends { id?: string }>(path: string, params: Record<string, unknown> = {}): AsyncGenerator<T> {
    let startingAfter: string | undefined
    for (;;) {
      const page = await this.get<StripeList<T>>(path, {
        ...params,
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      })
      for (const item of page.data) yield item
      if (!page.has_more || page.data.length === 0) return
      const last = page.data[page.data.length - 1]
      if (!last?.id) return
      startingAfter = last.id
    }
  }
}

export async function verifyWebhook(payload: string, signature: string, secret: string, toleranceSeconds = 300): Promise<void> {
  const parts = new Map<string, string>()
  for (const part of signature.split(",")) {
    const [key, value] = part.split("=", 2)
    if (key && value) parts.set(key, value)
  }
  const timestamp = Number(parts.get("t"))
  const provided = parts.get("v1")
  if (!Number.isFinite(timestamp) || !provided) throw new StripeError("Invalid Stripe signature header", 400)
  if (Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) {
    throw new StripeError("Stripe signature timestamp is outside the tolerance", 400)
  }
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${payload}`))
  const expected = [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, "0")).join("")
  if (!constantTimeEqual(expected, provided)) throw new StripeError("Stripe signature verification failed", 400)
}

export async function constructEvent<T>(payload: string, signature: string, secret: string): Promise<T> {
  await verifyWebhook(payload, signature, secret)
  return JSON.parse(payload) as T
}

export * as Stripe from "."
