// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError, Metrics, Pool, type DatabaseDriver, type DatabaseOptions, type DatabaseUrl, type ExecuteResult, type MetricsSnapshot, type QueryResult } from "@zyraxon-ai/own-db"
import { PgConnection, type PgNotification, type PgQueryResult, type PostgresConnectionOptions } from "./connection.ts"

export interface PostgresOptions extends DatabaseOptions {
  host?: string
  port?: number
  user?: string
  password?: string
  database?: string
  ssl?: boolean | { ca?: string; rejectUnauthorized?: boolean }
  applicationName?: string
  bigIntAsString?: boolean
  onNotice?: (fields: Record<string, unknown>) => void
}

export interface PgResult<T = Record<string, unknown>> extends QueryResult<T> {
  command: string
}

function connectionOptions(url: DatabaseUrl, options: PostgresOptions): PostgresConnectionOptions {
  return {
    host: options.host ?? url.host ?? "localhost",
    port: options.port ?? url.port ?? 5432,
    user: options.user ?? url.user ?? "postgres",
    password: options.password ?? url.password,
    database: options.database ?? url.database,
    ssl: options.ssl ?? url.ssl,
    applicationName: options.applicationName ?? (url.params.application_name as string | undefined),
    connectTimeoutMs: options.connectTimeoutMs,
    statementTimeoutMs: options.statementTimeoutMs,
    bigIntAsString: options.bigIntAsString,
    onNotice: options.onNotice as PostgresConnectionOptions["onNotice"],
  }
}

/** Pooled PostgreSQL driver implementing the unified `DatabaseDriver` contract. */
export function openPostgresDriver(url: DatabaseUrl, options: PostgresOptions = {}): DatabaseDriver {
  const metrics = options.metrics ?? new Metrics()
  const config = connectionOptions(url, options)
  const pool = new Pool<PgConnection>({
    name: "postgres",
    max: options.maxConnections ?? 10,
    min: options.minConnections ?? 0,
    idleTimeoutMs: options.idleTimeoutMs ?? 30_000,
    acquireTimeoutMs: options.acquireTimeoutMs ?? 10_000,
    metrics,
    create: () => PgConnection.connect(config),
    destroy: (connection) => connection.close(),
    validate: (connection) => !connection.isBroken,
  })
  void pool.warm()

  const toResult = <T>(results: PgQueryResult[], started: number): PgResult<T> => {
    const last = results[results.length - 1]
    return {
      rows: (last?.rows ?? []) as T[],
      fields: (last?.fields ?? []).map((field) => ({ name: field.name, dataType: String(field.dataTypeOid) })),
      rowCount: last?.rowCount ?? 0,
      durationMs: performance.now() - started,
      command: last?.command ?? "",
    }
  }

  const transaction = async <T>(fn: (tx: DatabaseDriver) => Promise<T>, depth = 0): Promise<T> => {
    return pool.use(async (connection) => {
      const savepoint = `zyraxon_sp_${depth}`
      await connection.query(depth === 0 ? "BEGIN" : `SAVEPOINT ${savepoint}`)
      const tx: DatabaseDriver = {
        kind: "sql",
        name: "postgres",
        dialect: "postgres",
        query: async <R = Record<string, unknown>>(text: string, params: readonly unknown[] = []) => {
          const started = performance.now()
          return toResult<R>(await connection.query(text, params), started)
        },
        execute: async (text: string, params: readonly unknown[] = []): Promise<ExecuteResult> => {
          const started = performance.now()
          const result = toResult(await connection.query(text, params), started)
          return { rowCount: result.rowCount, durationMs: result.durationMs }
        },
        transaction: (inner) => transaction(inner, depth + 1),
        metrics: () => metrics.snapshot(),
        close: async () => undefined,
      }
      try {
        const result = await fn(tx)
        await connection.query(depth === 0 ? "COMMIT" : `RELEASE SAVEPOINT ${savepoint}`)
        metrics.increment("postgres.commits")
        return result
      } catch (error) {
        try {
          await connection.query(depth === 0 ? "ROLLBACK" : `ROLLBACK TO SAVEPOINT ${savepoint}`)
        } catch {
          void error
        }
        metrics.increment("postgres.rollbacks")
        throw error
      }
    })
  }

  return {
    kind: "sql",
    name: "postgres",
    dialect: "postgres",
    query: async <T = Record<string, unknown>>(text: string, params: readonly unknown[] = []): Promise<QueryResult<T>> => {
      const started = performance.now()
      try {
        const result = await pool.use((connection) => connection.query(text, params))
        metrics.increment("postgres.queries")
        metrics.observe("postgres.queryMs", performance.now() - started)
        return toResult<T>(result, started)
      } catch (error) {
        metrics.increment("postgres.errors")
        throw DbError.from(error, { sql: text, driver: "postgres" })
      }
    },
    execute: async (text: string, params: readonly unknown[] = []): Promise<ExecuteResult> => {
      const started = performance.now()
      try {
        const result = await pool.use((connection) => connection.query(text, params))
        metrics.increment("postgres.executes")
        return { rowCount: toResult(result, started).rowCount, durationMs: performance.now() - started }
      } catch (error) {
        metrics.increment("postgres.errors")
        throw DbError.from(error, { sql: text, driver: "postgres" })
      }
    },
    transaction,
    metrics: (): MetricsSnapshot => metrics.snapshot(),
    close: async () => {
      await pool.drain()
    },
  }
}

/** postgres.js-style lazy query: the statement runs when the value is awaited. */
function lazyQuery<T>(start: () => Promise<T>, text: string, params: unknown[]): Promise<T> & { text: string; params: unknown[] } {
  let promise: Promise<T> | undefined
  const run = () => (promise ??= start())
  const thenable = {
    text,
    params,
    then: <R1 = T, R2 = never>(onFulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null, onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null) =>
      run().then(onFulfilled, onRejected),
    catch: <R2 = never>(onRejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null) => run().catch(onRejected),
    finally: (onFinally?: (() => void) | null) => run().finally(onFinally),
    [Symbol.toStringTag]: "Promise",
  }
  return thenable as unknown as Promise<T> & { text: string; params: unknown[] }
}

export interface SqlFragmentLike {
  text: string
  params: readonly unknown[]
}

export interface SqlTag {
  (strings: TemplateStringsArray | readonly string[], ...values: unknown[]): Promise<Record<string, unknown>[]> & { text: string; params: unknown[] }
  unsafe<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<T[]>
  raw(text: string, ...params: unknown[]): SqlFragmentLike
}

export interface PostgresClient {
  sql: SqlTag
  driver: DatabaseDriver
  query<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<QueryResult<T>>
  begin<T>(fn: (tx: DatabaseDriver) => Promise<T>): Promise<T>
  listen(channel: string, listener: (notification: PgNotification) => void): Promise<() => Promise<void>>
  end(): Promise<void>
}

/** Builds `$n` SQL from a tagged template, inlining nested fragments. */
export function buildQuery(strings: readonly string[], values: readonly unknown[]): { text: string; params: unknown[] } {
  let text = ""
  const params: unknown[] = []
  for (let index = 0; index < strings.length; index += 1) {
    text += strings[index] ?? ""
    if (index >= values.length) continue
    const value = values[index]
    if (isFragment(value)) {
      const offset = params.length
      text += value.text.replace(/\$(\d+)/g, (_match, position: string) => `$${offset + Number(position)}`)
      params.push(...value.params)
    } else if (Array.isArray(value) && value.every(isFragment)) {
      text += value
        .map((fragment) => {
          const offset = params.length
          params.push(...fragment.params)
          return fragment.text.replace(/\$(\d+)/g, (_match, position: string) => `$${offset + Number(position)}`)
        })
        .join(", ")
    } else {
      params.push(value)
      text += `$${params.length}`
    }
  }
  return { text, params }
}

export function isFragment(value: unknown): value is SqlFragmentLike {
  return typeof value === "object" && value !== null && typeof (value as SqlFragmentLike).text === "string" && Array.isArray((value as SqlFragmentLike).params)
}

/** postgres.js-style client over the own driver. */
export function createPostgresClient(url: DatabaseUrl, options: PostgresOptions = {}): PostgresClient {
  const driver = openPostgresDriver(url, options)
  const config = connectionOptions(url, options)
  const listeners = new Set<PgConnection>()
  const sql = ((strings: TemplateStringsArray | readonly string[], ...values: unknown[]) => {
    const { text, params } = buildQuery(strings as readonly string[], values)
    return lazyQuery(() => driver.query(text, params).then((result) => result.rows), text, params)
  }) as SqlTag
  sql.unsafe = async <T = Record<string, unknown>>(text: string, params: readonly unknown[] = []) => (await driver.query<T>(text, params)).rows
  sql.raw = (text: string, ...params: unknown[]) => ({ text, params })
  return {
    sql,
    driver,
    query: (text, params) => driver.query(text, params),
    begin: (fn) => driver.transaction(fn),
    listen: async (channel, listener) => {
      const connection = await PgConnection.connect(config)
      listeners.add(connection)
      const unlisten = await connection.listen(channel, listener)
      return async () => {
        await unlisten()
        listeners.delete(connection)
        await connection.close()
      }
    },
    end: async () => {
      await Promise.all([...listeners].map((connection) => connection.close()))
      listeners.clear()
      await driver.close()
    },
  }
}
