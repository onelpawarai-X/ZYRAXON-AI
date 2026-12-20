// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError, Metrics, retry, type MetricsSnapshot, type RetryOptions } from "@zyraxon-ai/own-db"

export interface UpstashOptions {
  url: string
  token: string
  fetch?: typeof fetch
  retries?: number
  retry?: RetryOptions
  timeoutMs?: number
  metrics?: Metrics
}

interface UpstashResponse {
  result?: unknown
  error?: string
}

/** Upstash Redis REST client (single command, pipeline and transaction endpoints). */
export class UpstashClient {
  private readonly metrics: Metrics
  private readonly fetchImpl: typeof fetch
  private readonly base: string

  constructor(private readonly options: UpstashOptions) {
    const fetchImpl = options.fetch ?? globalThis.fetch
    if (!fetchImpl) throw new DbError({ code: "UPSTASH_NO_FETCH", category: "unsupported", message: "no fetch implementation available" })
    this.fetchImpl = fetchImpl
    this.metrics = options.metrics ?? new Metrics()
    this.base = options.url.replace(/\/$/, "")
  }

  metricsSnapshot(): MetricsSnapshot {
    return this.metrics.snapshot()
  }

  async command<T = unknown>(args: readonly unknown[]): Promise<T> {
    const response = await this.request<T>("", args)
    return response
  }

  async pipeline<T = unknown>(commands: readonly (readonly unknown[])[]): Promise<(T | null)[]> {
    return this.request<(T | null)[]>("pipeline", commands)
  }

  async multi<T = unknown>(commands: readonly (readonly unknown[])[]): Promise<(T | null)[]> {
    return this.request<(T | null)[]>("multi-exec", commands)
  }

  async get(key: string): Promise<string | null> {
    return this.command<string | null>(["GET", key])
  }

  async set(key: string, value: unknown, options: { ex?: number; nx?: boolean; xx?: boolean } = {}): Promise<"OK" | null> {
    const args: unknown[] = ["SET", key, value]
    if (options.ex !== undefined) args.push("EX", options.ex)
    if (options.nx) args.push("NX")
    if (options.xx) args.push("XX")
    return this.command<"OK" | null>(args)
  }

  async del(...keys: string[]): Promise<number> {
    return this.command<number>(["DEL", ...keys])
  }

  async incr(key: string, by = 1): Promise<number> {
    return this.command<number>(by === 1 ? ["INCR", key] : ["INCRBY", key, by])
  }

  async hgetall(key: string): Promise<Record<string, string>> {
    return this.command<Record<string, string>>(["HGETALL", key])
  }

  async hset(key: string, values: Record<string, unknown>): Promise<number> {
    const args: unknown[] = ["HSET", key]
    for (const [field, value] of Object.entries(values)) args.push(field, value)
    return this.command<number>(args)
  }

  async expire(key: string, seconds: number): Promise<number> {
    return this.command<number>(["EXPIRE", key, seconds])
  }

  async ttl(key: string): Promise<number> {
    return this.command<number>(["TTL", key])
  }

  async ping(): Promise<string> {
    return this.command<string>(["PING"])
  }

  private async request<T>(path: string, body: unknown): Promise<T> {
    const url = path ? `${this.base}/${path}` : this.base
    const result = await retry(
      async () => {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 30_000)
        timeout.unref?.()
        try {
          const response = await this.fetchImpl(url, {
            method: "POST",
            headers: {
              authorization: `Bearer ${this.options.token}`,
              "content-type": "application/json",
              "user-agent": "zyraxon-own-redis/0.1.0",
            },
            body: JSON.stringify(body),
            signal: controller.signal,
          })
          const text = await response.text()
          let json: unknown = {}
          if (text.length > 0) {
            try {
              json = JSON.parse(text)
            } catch {
              throw new DbError({ code: "UPSTASH_BAD_RESPONSE", category: "protocol", message: `invalid JSON: ${text.slice(0, 200)}` })
            }
          }
          if (!response.ok) {
            const message = (json as UpstashResponse).error ?? `Upstash request failed with HTTP ${response.status}`
            throw new DbError({
              code: (json as UpstashResponse).error ? "UPSTASH_ERROR" : `UPSTASH_HTTP_${response.status}`,
              category: response.status === 401 || response.status === 403 ? "auth" : response.status === 429 ? "conflict" : response.status >= 500 ? "connection" : "internal",
              message,
              driver: "upstash",
              retryable: response.status === 429 || response.status >= 500,
              details: { status: response.status },
            })
          }
          return json
        } catch (error) {
          if ((error as { name?: string }).name === "AbortError") {
            throw new DbError({ code: "UPSTASH_TIMEOUT", category: "timeout", message: "Upstash request timed out", retryable: true })
          }
          throw error
        } finally {
          clearTimeout(timeout)
        }
      },
      { attempts: this.options.retries ?? 3, minDelayMs: 50, maxDelayMs: 2_000, ...this.options.retry },
    )
    this.metrics.increment("upstash.commands")
    if (path === "") {
      const single = result as UpstashResponse
      if (single.error) throw new DbError({ code: "UPSTASH_ERROR", category: "internal", message: single.error, driver: "upstash" })
      return single.result as T
    }
    const list = result as UpstashResponse[]
    return list.map((entry) => {
      if (entry.error) throw new DbError({ code: "UPSTASH_ERROR", category: "internal", message: entry.error, driver: "upstash" })
      return entry.result as T | null
    }) as unknown as T
  }
}

export function createUpstashClient(options: UpstashOptions): UpstashClient {
  return new UpstashClient(options)
}
