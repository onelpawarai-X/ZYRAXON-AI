// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError, Metrics, type DatabaseDriver, type DatabaseOptions, type DatabaseUrl, type ExecuteResult, type MetricsSnapshot, type QueryResult } from "@zyraxon-ai/own-db"
import { RedisClient, type RedisClientOptions } from "./client.ts"
import { createUpstashClient, type UpstashClient } from "./rest.ts"

export interface RedisOptions extends DatabaseOptions {
  host?: string
  port?: number
  username?: string
  password?: string
  tls?: boolean
  /** Use the Upstash REST transport instead of a TCP connection. */
  upstash?: { url?: string; token?: string; fetch?: typeof fetch }
}

export interface RedisDriver extends DatabaseDriver {
  /** Sends a raw command array, e.g. `call(["GET", "k"])`. */
  call(args: readonly unknown[]): Promise<unknown>
  command(name: string, args?: readonly unknown[]): Promise<unknown>
  get(key: string): Promise<string | null>
  set(key: string, value: unknown, options?: { ex?: number; nx?: boolean; xx?: boolean }): Promise<"OK" | null>
  del(...keys: string[]): Promise<number>
  publish(channel: string, payload: unknown): Promise<number>
  subscribe(channel: string, handler: (message: { channel: string; payload: string }) => void): Promise<() => Promise<void>>
}

function connectionOptions(url: DatabaseUrl, options: RedisOptions): RedisClientOptions {
  return {
    host: options.host ?? url.host ?? "127.0.0.1",
    port: options.port ?? url.port ?? 6379,
    username: options.username ?? url.user,
    password: options.password ?? url.password,
    database: Number(url.database ?? url.params.db ?? 0) || undefined,
    tls: options.tls ?? url.tls,
    protocol: url.params.protocol === "2" ? 2 : 3,
    clientName: "zyraxon-own-redis",
    connectTimeoutMs: options.connectTimeoutMs,
    commandTimeoutMs: options.statementTimeoutMs,
    metrics: options.metrics,
  }
}

/**
 * Redis adapter. The unified driver surface exposes `command` plus KV helpers;
 * SQL-style `query`/`execute` are unsupported by design.
 */
export function openRedisDriver(url: DatabaseUrl, options: RedisOptions = {}): RedisDriver {
  const metrics = options.metrics ?? new Metrics()
  const useRest = Boolean(options.upstash?.url ?? url.params.upstash)
  let client: RedisClient | undefined
  let rest: UpstashClient | undefined
  if (useRest) {
    rest = createUpstashClient({
      url: options.upstash?.url ?? url.params.url ?? `https://${url.host}`,
      token: options.upstash?.token ?? options.password ?? url.password ?? "",
      fetch: options.upstash?.fetch,
      retries: options.retries,
      metrics,
    })
  } else {
    client = new RedisClient(connectionOptions(url, options))
  }

  const backend = {
    call: (args: readonly unknown[]) => (rest ? rest.command(args) : client!.command(args)),
    get: (key: string) => (rest ? rest.get(key) : client!.get(key)),
    set: (key: string, value: unknown, setOptions: { ex?: number; nx?: boolean; xx?: boolean } = {}) =>
      rest ? rest.set(key, value, setOptions) : client!.set(key, value, setOptions),
    del: (...keys: string[]) => (rest ? rest.del(...keys) : client!.del(...keys)),
  }

  const unsupported = (): never => {
    throw DbError.unsupported("SQL queries on a Redis driver; use command()/get()/set()", "redis")
  }

  return {
    kind: "kv",
    name: useRest ? "upstash" : "redis",
    dialect: "kv",
    call: backend.call,
    command: async (name: string, args: readonly unknown[] = []) => backend.call([name, ...args]),
    get: backend.get,
    set: backend.set,
    del: backend.del,
    publish: async (channel, payload) => backend.call(["PUBLISH", channel, payload]) as Promise<number>,
    subscribe: async (channel, handler) => {
      if (rest) throw DbError.unsupported("pub/sub over the Upstash REST transport", "redis")
      return client!.subscribe(channel, handler)
    },
    query: async <T = Record<string, unknown>>(): Promise<QueryResult<T>> => unsupported(),
    execute: async (): Promise<ExecuteResult> => unsupported(),
    transaction: async <T>(fn: (tx: DatabaseDriver) => Promise<T>): Promise<T> => {
      throw DbError.unsupported(`transactions on a Redis driver (use MULTI via ${useRest ? "multi()" : "client.multi()"})`, "redis")
      void fn
    },
    metrics: (): MetricsSnapshot => (rest ? rest.metricsSnapshot() : client!.metricsSnapshot()),
    close: async () => {
      await client?.close()
    },
  }
}

/** Upstash REST transport adapter (token auth, HTTP). */
export function openUpstashDriver(url: DatabaseUrl, options: RedisOptions = {}): RedisDriver {
  return openRedisDriver(url, {
    ...options,
    upstash: {
      url: options.upstash?.url ?? url.params.url ?? `https://${url.host ?? "localhost"}`,
      token: options.upstash?.token ?? options.password ?? url.password ?? "",
      fetch: options.upstash?.fetch,
    },
  })
}
