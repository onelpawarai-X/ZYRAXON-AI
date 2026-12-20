// Copyright (c) 2026 onelpawarai. All rights reserved.

import { QueryCache } from "./cache.ts"
import { DbError } from "./errors.ts"
import { Metrics, type MetricsSnapshot } from "./metrics.ts"
import { Migrator, type Migration, type MigrationDriver } from "./migrator.ts"
import { retry, type RetryOptions } from "./retry.ts"
import { type DriverDialect, type SqlDialect } from "./sql.ts"
import { parseDatabaseUrl, type DatabaseUrl } from "./url.ts"

export type DriverKind = "sql" | "kv"

export interface QueryField {
  name: string
  dataType?: string
  type?: string
}

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[]
  fields: QueryField[]
  rowCount: number
  insertId?: number | string | bigint
  durationMs: number
  /** True when the statement was served from the query cache. */
  cached?: boolean
}

export interface ExecuteResult {
  rowCount: number
  insertId?: number | string | bigint
  durationMs: number
}

export interface DatabaseDriver {
  readonly kind: DriverKind
  readonly name: string
  readonly dialect: DriverDialect
  query<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<QueryResult<T>>
  execute(text: string, params?: readonly unknown[]): Promise<ExecuteResult>
  transaction<T>(fn: (tx: DatabaseDriver) => Promise<T>): Promise<T>
  /** Key/value drivers (Redis) expose their native command surface here. */
  command?(name: string, args?: readonly unknown[]): Promise<unknown>
  metrics(): MetricsSnapshot
  close(): Promise<void>
}

export interface DatabaseOptions {
  metrics?: Metrics
  retries?: number
  retry?: RetryOptions
  cache?: boolean
  cacheTtlMs?: number
  cacheMax?: number
  maxConnections?: number
  minConnections?: number
  acquireTimeoutMs?: number
  idleTimeoutMs?: number
  connectTimeoutMs?: number
  statementTimeoutMs?: number
  ssl?: boolean | { ca?: string; rejectUnauthorized?: boolean }
  applicationName?: string
  /** Driver specific options are forwarded verbatim. */
  [key: string]: unknown
}

export type DriverFactory = (config: { url: DatabaseUrl; options: DatabaseOptions }) => Promise<DatabaseDriver> | DatabaseDriver

export class DriverRegistry {
  private readonly factories = new Map<string, DriverFactory>()

  register(driver: DatabaseUrl["driver"], factory: DriverFactory): this {
    this.factories.set(driver, factory)
    return this
  }

  has(driver: string): boolean {
    return this.factories.has(driver as DatabaseUrl["driver"])
  }

  list(): string[] {
    return [...this.factories.keys()].sort()
  }

  async open(input: string | DatabaseUrl, options: DatabaseOptions = {}): Promise<Database> {
    const url = typeof input === "string" ? parseDatabaseUrl(input) : input
    const factory = this.factories.get(url.driver)
    if (!factory) {
      throw new DbError({
        code: "DB_DRIVER_MISSING",
        category: "unsupported",
        message: `no driver registered for "${url.driver}" (available: ${this.list().join(", ") || "none"})`,
      })
    }
    const driver = await factory({ url, options })
    return new Database(driver, options)
  }
}

/** Registry pre-populated with every own persistence driver. */
export const drivers = new DriverRegistry()

drivers.register("sqlite", async ({ url, options }) => {
  const { openSqliteDriver } = await import("@zyraxon-ai/own-sqljs")
  return openSqliteDriver({ path: url.path ?? ":memory:", ...options })
})

drivers.register("duckdb", async ({ url, options }) => {
  const { openDuckdbDriver } = await import("@zyraxon-ai/own-duckdb")
  return openDuckdbDriver({ path: url.path ?? ":memory:", ...options })
})

drivers.register("postgres", async ({ url, options }) => {
  const { openPostgresDriver } = await import("@zyraxon-ai/own-postgres")
  return openPostgresDriver(url, options)
})

drivers.register("mysql", async ({ url, options }) => {
  const { openMysqlDriver } = await import("@zyraxon-ai/own-mysql")
  return openMysqlDriver(url, options)
})

drivers.register("planetscale", async ({ url, options }) => {
  const { openPlanetScaleDriver } = await import("@zyraxon-ai/own-planetscale")
  return openPlanetScaleDriver(url, options)
})

drivers.register("redis", async ({ url, options }) => {
  const { openRedisDriver } = await import("@zyraxon-ai/own-redis")
  return openRedisDriver(url, options)
})

drivers.register("upstash", async ({ url, options }) => {
  const { openUpstashDriver } = await import("@zyraxon-ai/own-redis")
  return openUpstashDriver(url, options)
})

const WRITE_STATEMENT = /^\s*(?:insert|update|delete|replace|merge|create|drop|alter|truncate|vacuum|grant|revoke|comment|refresh)\b/i

/**
 * Unified database handle: retries, metrics, query caching and migrations on
 * top of any `DatabaseDriver` (SQL or key/value).
 */
export class Database {
  private readonly metrics: Metrics
  private readonly cache: QueryCache | undefined
  private closed = false

  constructor(readonly driver: DatabaseDriver, private readonly options: DatabaseOptions = {}) {
    this.metrics = options.metrics ?? new Metrics()
    this.cache = options.cache ? new QueryCache({ max: options.cacheMax ?? 256, ttlMs: options.cacheTtlMs ?? 1_000 }) : undefined
  }

  get name(): string {
    return this.driver.name
  }

  get dialect(): DriverDialect {
    return this.driver.dialect
  }

  get kind(): DriverKind {
    return this.driver.kind
  }

  async query<T = Record<string, unknown>>(text: string, params: readonly unknown[] = []): Promise<QueryResult<T>> {
    this.assertOpen()
    const started = performance.now()
    try {
      const result = await retry(() => this.driver.query<T>(text, params), this.retryOptions())
      this.metrics.increment("db.queries")
      this.metrics.observe("db.queryMs", performance.now() - started)
      if (WRITE_STATEMENT.test(text)) this.cache?.invalidate()
      return result
    } catch (error) {
      this.metrics.increment("db.errors")
      throw DbError.from(error, { sql: text, driver: this.driver.name })
    }
  }

  async execute(text: string, params: readonly unknown[] = []): Promise<ExecuteResult> {
    this.assertOpen()
    const started = performance.now()
    try {
      const result = await retry(() => this.driver.execute(text, params), this.retryOptions())
      this.metrics.increment("db.executes")
      this.metrics.observe("db.executeMs", performance.now() - started)
      if (WRITE_STATEMENT.test(text)) this.cache?.invalidate()
      return result
    } catch (error) {
      this.metrics.increment("db.errors")
      throw DbError.from(error, { sql: text, driver: this.driver.name })
    }
  }

  async queryCached<T = Record<string, unknown>>(text: string, params: readonly unknown[] = [], ttlMs?: number): Promise<QueryResult<T>> {
    if (!this.cache) return this.query<T>(text, params)
    const key = QueryCache.key(text, params)
    const result = await this.cache.get<QueryResult<T>>(key, () => this.query<T>(text, params))
    void ttlMs
    return { ...result, cached: true }
  }

  transaction<T>(fn: (tx: DatabaseDriver) => Promise<T>): Promise<T> {
    this.assertOpen()
    return this.driver.transaction(async (tx) => {
      try {
        return await fn(tx)
      } finally {
        this.cache?.invalidate()
      }
    })
  }

  async command<T = unknown>(name: string, args: readonly unknown[] = []): Promise<T> {
    this.assertOpen()
    if (!this.driver.command) {
      throw DbError.unsupported(`command(${name})`, this.driver.name)
    }
    return (await this.driver.command(name, args)) as T
  }

  migrator(migrations: readonly Migration[], options: { table?: string; lockTimeoutMs?: number } = {}): Migrator {
    const migrationDriver: MigrationDriver = {
      dialect: this.driver.dialect,
      query: async <T = Record<string, unknown>>(text: string, params?: readonly unknown[]) => (await this.query<T>(text, params)).rows,
      execute: async (text: string, params?: readonly unknown[]) => this.execute(text, params),
      transaction: (fn) =>
        this.driver.transaction(async (tx) =>
          fn({
            dialect: tx.dialect,
            query: async <T = Record<string, unknown>>(text: string, params?: readonly unknown[]) => (await tx.query<T>(text, params)).rows,
            execute: async (text: string, params?: readonly unknown[]) => tx.execute(text, params),
            transaction: (inner) =>
              tx.transaction(async (nested) =>
                inner({
                  dialect: nested.dialect,
                  query: async <T = Record<string, unknown>>(text: string, params?: readonly unknown[]) => (await nested.query<T>(text, params)).rows,
                  execute: async (text: string, params?: readonly unknown[]) => nested.execute(text, params),
                  transaction: (deepest) => deepest as never,
                }),
              ),
          }),
        ),
    }
    return new Migrator(migrationDriver, migrations, { table: options.table, lockTimeoutMs: options.lockTimeoutMs, metrics: this.metrics })
  }

  async healthCheck(): Promise<{ ok: boolean; latencyMs: number; error?: DbError }> {
    const started = performance.now()
    try {
      if (this.kind === "kv") await this.command("PING")
      else await this.driver.query("SELECT 1")
      return { ok: true, latencyMs: performance.now() - started }
    } catch (error) {
      return { ok: false, latencyMs: performance.now() - started, error: DbError.from(error, { driver: this.driver.name }) }
    }
  }

  cacheStats(): ReturnType<QueryCache["stats"]> | undefined {
    return this.cache?.stats()
  }

  metricsSnapshot(): MetricsSnapshot {
    return this.metrics.snapshot()
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.cache?.invalidate()
    await this.driver.close()
  }

  private assertOpen(): void {
    if (this.closed) throw new DbError({ code: "DB_CLOSED", category: "connection", message: "database is closed" })
  }

  private retryOptions(): RetryOptions {
    return { attempts: this.options.retries ?? 1, ...this.options.retry }
  }
}

export async function createDatabase(input: string | DatabaseUrl, options: DatabaseOptions = {}): Promise<Database> {
  return drivers.open(input, options)
}
