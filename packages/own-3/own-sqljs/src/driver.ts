// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError, LruCache, Metrics, Pool, type DatabaseDriver, type DatabaseOptions, type ExecuteResult, type MetricsSnapshot, type QueryField, type QueryResult } from "@zyraxon-ai/own-db"
import { Database, type SqlValue } from "./database.ts"

export interface SqliteDriverOptions extends DatabaseOptions {
  /** File path or `:memory:`. */
  path?: string
  poolSize?: number
  statementCacheSize?: number
  busyTimeoutMs?: number
  journalMode?: "wal" | "delete" | "truncate" | "persist" | "memory" | "off"
  synchronous?: "off" | "normal" | "full"
  /** Extra PRAGMAs executed when a connection is opened. */
  pragmas?: string[]
}

interface Shared {
  metrics: Metrics
  cacheSize: number
  counter: { value: number }
}

/** One connection, one prepared-statement cache, nested transactions. */
export class SqliteConnectionDriver implements DatabaseDriver {
  readonly kind = "sql" as const
  readonly name: string
  readonly dialect = "sqlite" as const
  private readonly cache: LruCache<ReturnType<Database["prepare"]>>
  private closed = false

  constructor(
    readonly db: Database,
    private readonly shared: Shared,
    private readonly depth = 0,
  ) {
    this.name = db.path === ":memory:" ? "sqlite:memory" : `sqlite:${db.path}`
    this.cache = new LruCache<ReturnType<Database["prepare"]>>({
      max: shared.cacheSize,
      onEvict: (_key, statement) => statement.free(),
    })
  }

  async query<T = Record<string, unknown>>(sql: string, params: readonly unknown[] = []): Promise<QueryResult<T>> {
    this.assertOpen()
    const started = performance.now()
    const statement = this.statement(sql)
    try {
      statement.bind([...params])
      const fields: QueryField[] = statement.getColumnNames().map((name) => ({ name }))
      const rows: T[] = []
      while (statement.step()) rows.push(statement.getAsObject() as T)
      this.shared.metrics.increment("sqlite.queries")
      this.shared.metrics.observe("sqlite.queryMs", performance.now() - started)
      return { rows, fields, rowCount: rows.length, durationMs: performance.now() - started }
    } catch (error) {
      this.shared.metrics.increment("sqlite.errors")
      this.cache.delete(sql)
      throw DbError.from(error, { sql, driver: this.name })
    } finally {
      if (!this.closed) statement.reset()
    }
  }

  async execute(sql: string, params: readonly unknown[] = []): Promise<ExecuteResult> {
    this.assertOpen()
    const started = performance.now()
    const statement = this.statement(sql)
    try {
      statement.bind([...params])
      statement.run()
      const rowCount = this.db.getRowsModified()
      this.shared.metrics.increment("sqlite.executes")
      this.shared.metrics.observe("sqlite.executeMs", performance.now() - started)
      return { rowCount, insertId: this.db.lastInsertId, durationMs: performance.now() - started }
    } catch (error) {
      this.shared.metrics.increment("sqlite.errors")
      this.cache.delete(sql)
      throw DbError.from(error, { sql, driver: this.name })
    } finally {
      if (!this.closed) statement.reset()
    }
  }

  async transaction<T>(fn: (tx: DatabaseDriver) => Promise<T>): Promise<T> {
    this.assertOpen()
    const savepoint = `zyraxon_sp_${this.shared.counter.value++}`
    const nested = new SqliteConnectionDriver(this.db, this.shared, this.depth + 1)
    if (this.depth === 0) this.db.run("BEGIN IMMEDIATE")
    else this.db.run(`SAVEPOINT ${savepoint}`)
    this.shared.metrics.increment("sqlite.transactions")
    try {
      const result = await fn(nested)
      if (this.depth === 0) this.db.run("COMMIT")
      else this.db.run(`RELEASE ${savepoint}`)
      return result
    } catch (error) {
      try {
        if (this.depth === 0) this.db.run("ROLLBACK")
        else {
          this.db.run(`ROLLBACK TO ${savepoint}`)
          this.db.run(`RELEASE ${savepoint}`)
        }
      } catch (rollbackError) {
        void rollbackError
      }
      this.shared.metrics.increment("sqlite.rollbacks")
      throw DbError.from(error, { driver: this.name })
    }
  }

  metrics(): MetricsSnapshot {
    return this.shared.metrics.snapshot()
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.cache.clear()
  }

  /** Raw sql.js-compatible handle for callers that need it. */
  get handle(): Database {
    return this.db
  }

  private statement(sql: string) {
    const cached = this.cache.get(sql)
    if (cached) return cached
    const statement = this.db.prepare(sql)
    this.cache.set(sql, statement)
    return statement
  }

  private assertOpen(): void {
    if (this.closed) throw new DbError({ code: "SQLITE_DRIVER_CLOSED", category: "connection", message: "sqlite driver is closed" })
  }
}

export function openSqliteDriver(options: SqliteDriverOptions = {}): DatabaseDriver {
  const path = options.path ?? ":memory:"
  const memory = path === ":memory:"
  const size = memory ? 1 : Math.max(1, options.poolSize ?? options.maxConnections ?? 1)
  const metrics = options.metrics ?? new Metrics()
  const shared: Shared = { metrics, cacheSize: options.statementCacheSize ?? 64, counter: { value: 0 } }
  const drivers = new WeakMap<Database, SqliteConnectionDriver>()

  const configure = (db: Database): Database => {
    if (options.busyTimeoutMs !== undefined) db.run(`PRAGMA busy_timeout = ${Math.max(0, Math.floor(options.busyTimeoutMs))}`)
    if (options.journalMode && !memory) db.run(`PRAGMA journal_mode = ${options.journalMode}`)
    if (options.synchronous) db.run(`PRAGMA synchronous = ${options.synchronous}`)
    for (const pragma of options.pragmas ?? []) db.run(pragma)
    return db
  }

  const pool = new Pool<Database>({
    name: "sqlite",
    max: size,
    min: size === 1 ? 1 : 0,
    idleTimeoutMs: options.idleTimeoutMs ?? 30_000,
    acquireTimeoutMs: options.acquireTimeoutMs ?? 5_000,
    metrics,
    create: () => configure(new Database(undefined, { path })),
    destroy: (db) => db.close(),
    validate: (db) => !db.inTransaction,
  })

  const driverFor = (db: Database): SqliteConnectionDriver => {
    let driver = drivers.get(db)
    if (!driver) {
      driver = new SqliteConnectionDriver(db, shared)
      drivers.set(db, driver)
    }
    return driver
  }

  void pool.warm()

  const root: DatabaseDriver = {
    kind: "sql",
    name: memory ? "sqlite:memory" : `sqlite:${path}`,
    dialect: "sqlite",
    query: async <T = Record<string, unknown>>(sql: string, params: readonly unknown[] = []) => {
      if (size === 1) return driverFor(await ensureSingle()).query<T>(sql, params)
      return pool.use((db) => driverFor(db).query<T>(sql, params))
    },
    execute: async (sql: string, params: readonly unknown[] = []) => {
      if (size === 1) return driverFor(await ensureSingle()).execute(sql, params)
      return pool.use((db) => driverFor(db).execute(sql, params))
    },
    transaction: async <T>(fn: (tx: DatabaseDriver) => Promise<T>) => {
      if (size === 1) return driverFor(await ensureSingle()).transaction(fn)
      return pool.use((db) => driverFor(db).transaction(fn))
    },
    metrics: () => metrics.snapshot(),
    close: async () => {
      await pool.drain()
    },
  }

  let single: Database | undefined
  async function ensureSingle(): Promise<Database> {
    if (single) return single
    const entry = await pool.acquire()
    single = entry.resource
    await pool.release(entry)
    return single
  }

  return root
}

/** Wraps an existing sql.js-compatible database in the shared driver interface. */
export function sqliteDriverFromDatabase(db: Database, options: { statementCacheSize?: number; metrics?: Metrics } = {}): DatabaseDriver {
  const shared: Shared = { metrics: options.metrics ?? new Metrics(), cacheSize: options.statementCacheSize ?? 64, counter: { value: 0 } }
  return new SqliteConnectionDriver(db, shared)
}

export function sqlValueToJs(value: SqlValue): unknown {
  return value
}
