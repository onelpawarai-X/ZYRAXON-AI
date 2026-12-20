// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError, Metrics, retry, type MetricsSnapshot, type RetryOptions } from "@zyraxon-ai/own-db"
import { castRows, encodeParam, type CastOptions, type FieldDescription, type RawResult } from "./cast.ts"

export interface PlanetScaleConfig {
  /** Database host, e.g. `aws.connect.psdb.cloud`. */
  host: string
  username?: string
  password?: string
  /** Override the transport (tests, proxies, Cloudflare Workers). */
  fetch?: typeof fetch
  /** `array` returns row arrays, `object` (default) returns row objects. */
  format?: "array" | "object"
  /** Protocol version header; defaults to `planetscale_driver`. */
  clientName?: string
  /** Request timeout in milliseconds. */
  timeoutMs?: number
  retries?: number
  retry?: RetryOptions
  cast?: CastOptions
  metrics?: Metrics
  /** Use HTTPS (default) or plain HTTP for local proxies. */
  protocol?: "https" | "http"
}

export interface ExecuteOptions {
  /** Server-side session for transactions. */
  session?: string | null
  as?: "array" | "object"
}

export interface PlanetScaleResult<T = Record<string, unknown>> {
  rows: T[]
  fields: FieldDescription[]
  insertId: string | null
  rowsAffected: number
  size: number
  time: number
  session: string | null
  /** Raw wire result, useful for custom casting. */
  raw: RawResult
}

export interface Transaction {
  execute<T = Record<string, unknown>>(sql: string, args?: readonly unknown[]): Promise<PlanetScaleResult<T>>
  commit(): Promise<void>
  rollback(): Promise<void>
  readonly session: string
}

interface WireResponse {
  session?: string | null
  result?: RawResult
  error?: { code?: string; message?: string }
}

/**
 * PlanetScale serverless driver: stateless HTTP requests, sessions for
 * transactions, automatic retries for retryable transport/server failures.
 */
export class PlanetScaleConnection {
  private readonly metrics: Metrics
  private readonly fetchImpl: typeof fetch
  private readonly endpoint: string
  private readonly headers: Record<string, string>

  constructor(private readonly config: PlanetScaleConfig) {
    this.metrics = config.metrics ?? new Metrics()
    const fetchImpl = config.fetch ?? globalThis.fetch
    if (!fetchImpl) throw new DbError({ code: "PS_NO_FETCH", category: "unsupported", message: "no fetch implementation available" })
    this.fetchImpl = fetchImpl
    const protocol = config.protocol ?? "https"
    this.endpoint = `${protocol}://${config.host}`
    const credentials = config.username && config.password ? `${config.username}:${config.password}` : undefined
    this.headers = {
      "content-type": "application/json",
      "user-agent": config.clientName ?? "zyraxon-own-planetscale/0.1.0",
      ...(credentials ? { authorization: `Basic ${encodeBase64(new TextEncoder().encode(credentials))}` } : {}),
    }
  }

  get metricsSnapshot(): MetricsSnapshot {
    return this.metrics.snapshot()
  }

  async execute<T = Record<string, unknown>>(sql: string, args: readonly unknown[] = [], options: ExecuteOptions = {}): Promise<PlanetScaleResult<T>> {
    const started = performance.now()
    const body: Record<string, unknown> = {
      query: sql,
      params: args.map((value) => encodeParam(value)),
    }
    if (options.session) body.session = options.session
    const format = options.as ?? this.config.format ?? "object"
    if (format === "array") body.format = "array"

    try {
      const response = await retry(() => this.request(body, sql), {
        attempts: this.config.retries ?? 3,
        minDelayMs: 50,
        maxDelayMs: 2_000,
        ...this.config.retry,
      })
      const raw = response.result ?? {}
      const rows = format === "array" ? (raw.rows ?? []) : (castRows<T>(raw, this.config.cast) as T[])
      this.metrics.increment("planetscale.queries")
      this.metrics.observe("planetscale.queryMs", performance.now() - started)
      this.metrics.increment("planetscale.rows", raw.rows?.length ?? 0)
      return {
        rows: rows as T[],
        fields: raw.fields ?? [],
        insertId: raw.insertId ?? null,
        rowsAffected: raw.rowsAffected ?? 0,
        size: raw.size ?? 0,
        time: raw.time ?? performance.now() - started,
        session: response.session ?? options.session ?? null,
        raw,
      }
    } catch (error) {
      this.metrics.increment("planetscale.errors")
      throw DbError.from(error, { sql, driver: "planetscale" })
    }
  }

  /** Prepared statement handle; executes with `?` placeholders. */
  prepare<T = Record<string, unknown>>(sql: string): { execute: (args?: readonly unknown[]) => Promise<PlanetScaleResult<T>> } {
    return {
      execute: (args = []) => this.execute<T>(sql, args),
    }
  }

  async transaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    const session = await this.begin()
    const tx: Transaction = {
      session,
      execute: <R = Record<string, unknown>>(sql: string, args: readonly unknown[] = []) => this.execute<R>(sql, args, { session }),
      commit: async () => {
        await this.execute("COMMIT", [], { session })
        this.metrics.increment("planetscale.commits")
      },
      rollback: async () => {
        await this.execute("ROLLBACK", [], { session })
        this.metrics.increment("planetscale.rollbacks")
      },
    }
    try {
      const result = await fn(tx)
      await tx.commit()
      return result
    } catch (error) {
      try {
        await tx.rollback()
      } catch {
        void error
      }
      throw error
    }
  }

  private async begin(): Promise<string> {
    const response = await retry(
      async () => {
        const res = await this.fetchImpl(`${this.endpoint}/transaction`, { method: "POST", headers: this.headers })
        const json = (await res.json()) as WireResponse
        if (!res.ok || json.error) {
          throw this.toError(res, json)
        }
        return json
      },
      { attempts: this.config.retries ?? 3, minDelayMs: 50, maxDelayMs: 1_000, ...this.config.retry },
    )
    if (!response.session) throw new DbError({ code: "PS_NO_SESSION", category: "protocol", message: "server did not return a transaction session" })
    return response.session
  }

  private async request(body: Record<string, unknown>, sql: string): Promise<WireResponse> {
    const controller = new AbortController()
    const timeoutMs = this.config.timeoutMs ?? 30_000
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    timer.unref?.()
    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: this.headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      const text = await response.text()
      let json: WireResponse = {}
      if (text.length > 0) {
        try {
          json = JSON.parse(text) as WireResponse
        } catch {
          throw new DbError({
            code: "PS_BAD_RESPONSE",
            category: "protocol",
            message: `invalid JSON from PlanetScale: ${text.slice(0, 200)}`,
            sql,
          })
        }
      }
      if (!response.ok || json.error) throw this.toError(response, json, sql)
      return json
    } catch (error) {
      if ((error as { name?: string }).name === "AbortError") {
        throw new DbError({ code: "PS_TIMEOUT", category: "timeout", message: `request timed out after ${timeoutMs}ms`, sql, retryable: true })
      }
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  private toError(response: Response, json: WireResponse, sql?: string): DbError {
    const status = response.status
    const retryAfter = Number(response.headers.get("retry-after") ?? 0)
    const retryable = status === 429 || status >= 500 || status === 408
    return new DbError({
      code: json.error?.code ?? `PS_HTTP_${status}`,
      category: status === 429 ? "conflict" : status >= 500 ? "connection" : status === 401 || status === 403 ? "auth" : "internal",
      message: json.error?.message ?? `PlanetScale request failed with HTTP ${status}`,
      sql,
      driver: "planetscale",
      retryable,
      details: {
        status,
        ...(retryAfter > 0 ? { retryAfterMs: retryAfter * 1_000 } : {}),
      },
    })
  }
}

function encodeBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64")
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export function connect(config: PlanetScaleConfig): PlanetScaleConnection {
  return new PlanetScaleConnection(config)
}
