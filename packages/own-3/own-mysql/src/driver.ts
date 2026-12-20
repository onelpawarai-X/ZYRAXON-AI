// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError, Metrics, Pool, type DatabaseDriver, type DatabaseOptions, type DatabaseUrl, type ExecuteResult, type MetricsSnapshot, type QueryResult } from "@zyraxon-ai/own-db"
import { MysqlConnection, type MysqlConnectionOptions, type MysqlResultSet } from "./connection.ts"
import { escapeSql } from "./protocol.ts"

export interface MysqlOptions extends DatabaseOptions {
  host?: string
  port?: number
  user?: string
  password?: string
  database?: string
  ssl?: boolean | { ca?: string; rejectUnauthorized?: boolean }
  rowsAsArray?: boolean
  bigIntAsString?: boolean
}

export function mysqlConnectionOptions(url: DatabaseUrl, options: MysqlOptions): MysqlConnectionOptions {
  return {
    host: options.host ?? url.host ?? "localhost",
    port: options.port ?? url.port ?? 3306,
    user: options.user ?? url.user ?? "root",
    password: options.password ?? url.password,
    database: options.database ?? url.database,
    ssl: options.ssl ?? url.ssl,
    connectTimeoutMs: options.connectTimeoutMs,
    rowsAsArray: options.rowsAsArray,
    bigIntAsString: options.bigIntAsString,
  }
}

function toQueryResult<T>(result: MysqlResultSet | undefined, started: number): QueryResult<T> {
  return {
    rows: (result?.rows ?? []) as T[],
    fields: (result?.fields ?? []).map((field) => ({ name: field.name, dataType: String(field.type) })),
    rowCount: result?.rows.length ?? 0,
    insertId: result?.insertId === undefined ? undefined : result.insertId,
    durationMs: performance.now() - started,
  }
}

/** Pooled MySQL driver implementing the unified `DatabaseDriver` contract. */
export function openMysqlDriver(url: DatabaseUrl, options: MysqlOptions = {}): DatabaseDriver {
  const metrics = options.metrics ?? new Metrics()
  const config = mysqlConnectionOptions(url, options)
  const pool = new Pool<MysqlConnection>({
    name: "mysql",
    max: options.maxConnections ?? 10,
    min: options.minConnections ?? 0,
    idleTimeoutMs: options.idleTimeoutMs ?? 30_000,
    acquireTimeoutMs: options.acquireTimeoutMs ?? 10_000,
    metrics,
    create: () => MysqlConnection.connect(config),
    destroy: (connection) => connection.close(),
    validate: (connection) => !connection.isBroken,
  })
  void pool.warm()

  const transaction = async <T>(fn: (tx: DatabaseDriver) => Promise<T>, depth = 0): Promise<T> => {
    return pool.use(async (connection) => {
      const savepoint = `zyraxon_sp_${depth}`
      await connection.query(depth === 0 ? "BEGIN" : `SAVEPOINT ${savepoint}`)
      const tx: DatabaseDriver = {
        kind: "sql",
        name: "mysql",
        dialect: "mysql",
        query: async <R = Record<string, unknown>>(text: string, params: readonly unknown[] = []) => {
          const started = performance.now()
          const results = params.length > 0 ? await connection.execute(text, params) : await connection.query(text)
          return toQueryResult<R>(results[results.length - 1], started)
        },
        execute: async (text: string, params: readonly unknown[] = []): Promise<ExecuteResult> => {
          const started = performance.now()
          const results = params.length > 0 ? await connection.execute(text, params) : await connection.query(text)
          const last = results[results.length - 1]
          return { rowCount: last?.affectedRows ?? 0, insertId: last?.insertId, durationMs: performance.now() - started }
        },
        transaction: (inner) => transaction(inner, depth + 1),
        metrics: (): MetricsSnapshot => metrics.snapshot(),
        close: async () => undefined,
      }
      try {
        const result = await fn(tx)
        await connection.query(depth === 0 ? "COMMIT" : `RELEASE SAVEPOINT ${savepoint}`)
        metrics.increment("mysql.commits")
        return result
      } catch (error) {
        try {
          await connection.query(depth === 0 ? "ROLLBACK" : `ROLLBACK TO SAVEPOINT ${savepoint}`)
        } catch {
          void error
        }
        metrics.increment("mysql.rollbacks")
        throw error
      }
    })
  }

  return {
    kind: "sql",
    name: "mysql",
    dialect: "mysql",
    query: async <T = Record<string, unknown>>(text: string, params: readonly unknown[] = []): Promise<QueryResult<T>> => {
      const started = performance.now()
      try {
        const results = await pool.use((connection) => (params.length > 0 ? connection.execute(text, params) : connection.query(text)))
        metrics.increment("mysql.queries")
        metrics.observe("mysql.queryMs", performance.now() - started)
        return toQueryResult<T>(results[results.length - 1], started)
      } catch (error) {
        metrics.increment("mysql.errors")
        throw DbError.from(error, { sql: text, driver: "mysql" })
      }
    },
    execute: async (text: string, params: readonly unknown[] = []): Promise<ExecuteResult> => {
      const started = performance.now()
      try {
        const results = await pool.use((connection) => (params.length > 0 ? connection.execute(text, params) : connection.query(text)))
        const last = results[results.length - 1]
        metrics.increment("mysql.executes")
        return { rowCount: last?.affectedRows ?? 0, insertId: last?.insertId, durationMs: performance.now() - started }
      } catch (error) {
        metrics.increment("mysql.errors")
        throw DbError.from(error, { sql: text, driver: "mysql" })
      }
    },
    transaction,
    metrics: (): MetricsSnapshot => metrics.snapshot(),
    close: async () => {
      await pool.drain()
    },
  }
}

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

export interface MysqlSqlTag {
  (strings: TemplateStringsArray | readonly string[], ...values: unknown[]): Promise<Record<string, unknown>[]> & { text: string; params: unknown[] }
  unsafe<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<T[]>
  escape(value: string): string
}

export interface MysqlClient {
  sql: MysqlSqlTag
  driver: DatabaseDriver
  query<T = Record<string, unknown>>(text: string, params?: readonly unknown[]): Promise<QueryResult<T>>
  execute(text: string, params?: readonly unknown[]): Promise<ExecuteResult>
  begin<T>(fn: (tx: DatabaseDriver) => Promise<T>): Promise<T>
  end(): Promise<void>
}

/** Builds `?` SQL from a tagged template, inlining fragments. */
export function buildMysqlQuery(strings: readonly string[], values: readonly unknown[]): { text: string; params: unknown[] } {
  let text = ""
  const params: unknown[] = []
  for (let index = 0; index < strings.length; index += 1) {
    text += strings[index] ?? ""
    if (index >= values.length) continue
    const value = values[index]
    if (isMysqlFragment(value)) {
      text += value.text
      params.push(...value.params)
    } else if (Array.isArray(value) && value.every(isMysqlFragment)) {
      text += value.map((fragment) => fragment.text).join(", ")
      for (const fragment of value) params.push(...fragment.params)
    } else {
      text += "?"
      params.push(value)
    }
  }
  return { text, params }
}

export function isMysqlFragment(value: unknown): value is { text: string; params: readonly unknown[] } {
  return typeof value === "object" && value !== null && typeof (value as { text?: unknown }).text === "string" && Array.isArray((value as { params?: unknown }).params)
}

export function createMysqlClient(url: DatabaseUrl, options: MysqlOptions = {}): MysqlClient {
  const driver = openMysqlDriver(url, options)
  const sql = ((strings: TemplateStringsArray | readonly string[], ...values: unknown[]) => {
    const { text, params } = buildMysqlQuery(strings as readonly string[], values)
    return lazyQuery(() => driver.query(text, params).then((result) => result.rows), text, params)
  }) as MysqlSqlTag
  sql.unsafe = async <T = Record<string, unknown>>(text: string, params: readonly unknown[] = []) => (await driver.query<T>(text, params)).rows
  sql.escape = escapeSql
  return {
    sql,
    driver,
    query: (text, params) => driver.query(text, params),
    execute: (text, params) => driver.execute(text, params),
    begin: (fn) => driver.transaction(fn),
    end: () => driver.close(),
  }
}
