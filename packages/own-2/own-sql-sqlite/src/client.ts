// Copyright (c) 2027 onelpawarai. All rights reserved.

import { SqliteError, type SqlValue, type SqliteAdapter } from "./adapter.ts"
import { openAdapter as native } from "./native.ts"

export type SqlFragment = { readonly sql: string; readonly params: SqlValue[] }

export interface QueryResult<T = Record<string, unknown>> {
  readonly rows: T[]
  readonly changes: number
  readonly lastInsertRowid: number | bigint
}

export interface TaggedQuery<T = Record<string, unknown>> extends PromiseLike<T[]> {
  readonly sql: string
  readonly params: SqlValue[]
  all(): Promise<T[]>
  get(): Promise<T | undefined>
  run(): Promise<{ changes: number; lastInsertRowid: number | bigint }>
  values(): Promise<unknown[][]>
  /** Synchronous variants for hot paths and migration runners. */
  allSync(): T[]
  getSync(): T | undefined
  runSync(): { changes: number; lastInsertRowid: number | bigint }
  valuesSync(): unknown[][]
}

export interface Migration {
  id: string
  up: string | ((client: SqliteClient) => void)
  down?: string | ((client: SqliteClient) => void)
}

export interface MigrationRecord {
  id: string
  checksum: string
  appliedAt: number
}

export interface SqliteClientOptions {
  path?: string
  adapter?: SqliteAdapter
  readonly?: boolean
  busyTimeoutMs?: number
  statementCacheSize?: number
  /** Retries transactions that fail with SQLITE_BUSY. */
  busyRetries?: number
  onQuery?: (info: { sql: string; params: SqlValue[]; durationMs: number }) => void
}

function hashString(value: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16)
}

/**
 * SQLite client with tagged-template queries, prepared-statement caching,
 * nested transactions (savepoints), busy retries and a migration runner.
 */
export class SqliteClient {
  readonly adapter: SqliteAdapter
  readonly path: string
  private transactionDepth = 0
  private savepointCounter = 0
  private readonly metrics = { queries: 0, errors: 0, totalDurationMs: 0 }
  private readonly options: SqliteClientOptions

  constructor(options: SqliteClientOptions & { adapter: SqliteAdapter })
  constructor(options: SqliteClientOptions & { path: string })
  constructor(options: SqliteClientOptions) {
    this.options = options
    if (options.adapter) {
      this.adapter = options.adapter
      this.path = options.path ?? ":memory:"
    } else {
      this.path = options.path ?? ":memory:"
      this.adapter = native(this.path, {
        readonly: options.readonly,
        timeoutMs: options.busyTimeoutMs ?? 5_000,
      })
    }
  }

  static open(path = ":memory:", options: Omit<SqliteClientOptions, "path" | "adapter"> = {}): SqliteClient {
    return new SqliteClient({ ...options, path })
  }

  /**
   * Tagged template: `client.sql\`select * from t where id = ${id}\``.
   * `SqlFragment` values are inlined with their own parameters.
   */
  get sql(): <T = Record<string, unknown>>(
    strings: TemplateStringsArray,
    ...values: Array<SqlValue | SqlFragment>
  ) => TaggedQuery<T> {
    return <T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: Array<SqlValue | SqlFragment>) => {
      const fragment = sqlFragment(strings, ...values)
      return this.query<T>(fragment.sql, fragment.params)
    }
  }

  query<T = Record<string, unknown>>(sql: string, params: SqlValue[] = []): TaggedQuery<T> {
    const client = this
    const execute = <R>(fn: () => R): R => {
      const started = performance.now()
      try {
        return fn()
      } catch (error) {
        client.metrics.errors++
        throw new SqliteError((error as Error).message, { sql, params, cause: error })
      } finally {
        client.metrics.queries++
        const durationMs = performance.now() - started
        client.metrics.totalDurationMs += durationMs
        client.options.onQuery?.({ sql, params, durationMs })
      }
    }
    const allSync = () => execute(() => client.adapter.prepare(sql).all<T>(params))
    const getSync = () => execute(() => client.adapter.prepare(sql).get<T>(params) ?? undefined)
    const runSync = () => execute(() => client.adapter.prepare(sql).run(params))

    const result: TaggedQuery<T> = {
      sql,
      params,
      all: async () => allSync(),
      get: async () => getSync(),
      run: async () => runSync(),
      values: async () => execute(() => client.adapter.prepare(sql).values(params)),
      allSync,
      getSync,
      runSync,
      valuesSync: () => execute(() => client.adapter.prepare(sql).values(params)),
      then: (onFulfilled, onRejected) => Promise.resolve(allSync()).then(onFulfilled, onRejected),
    }
    return result
  }

  /** Runs raw SQL that may contain multiple statements (migrations, DDL). */
  exec(sql: string): void {
    try {
      this.adapter.exec(sql)
    } catch (error) {
      this.metrics.errors++
      throw new SqliteError((error as Error).message, { sql, cause: error })
    }
  }

  prepare(sql: string) {
    return this.adapter.prepare(sql)
  }

  /**
   * Runs `fn` inside a transaction. Nested calls use savepoints, so inner
   * failures roll back only their own work.
   */
  transaction<T>(fn: (tx: SqliteClient) => T, options: { immediate?: boolean } = {}): T {
    if (this.transactionDepth > 0) {
      const name = `sp_${++this.savepointCounter}`
      this.exec(`SAVEPOINT ${name}`)
      this.transactionDepth++
      try {
        const result = fn(this)
        this.exec(`RELEASE ${name}`)
        return result
      } catch (error) {
        this.exec(`ROLLBACK TO ${name}`)
        this.exec(`RELEASE ${name}`)
        throw error
      } finally {
        this.transactionDepth--
      }
    }

    const retries = this.options.busyRetries ?? 0
    for (let attempt = 0; ; attempt++) {
      try {
        this.transactionDepth++
        try {
          return this.adapter.transaction(() => fn(this), options)
        } finally {
          this.transactionDepth--
        }
      } catch (error) {
        if (attempt >= retries || !SqliteError.isBusy(error)) throw error
        const backoff = 5 * 2 ** attempt
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, backoff)
      }
    }
  }

  /** Async transaction: awaits `fn` and commits/rolls back around it. */
  async transactionAsync<T>(fn: (tx: SqliteClient) => Promise<T>, options: { immediate?: boolean } = {}): Promise<T> {
    this.exec(options.immediate ? "BEGIN IMMEDIATE" : "BEGIN")
    try {
      const result = await fn(this)
      this.exec("COMMIT")
      return result
    } catch (error) {
      try {
        this.exec("ROLLBACK")
      } catch {}
      throw error
    }
  }

  pragma(name: string, value?: string | number | boolean): unknown {
    const statement = value === undefined ? `PRAGMA ${name}` : `PRAGMA ${name} = ${typeof value === "boolean" ? Number(value) : value}`
    return this.adapter.prepare(statement).all()
  }

  get metrics_() {
    return {
      ...this.metrics,
      averageDurationMs: this.metrics.queries === 0 ? 0 : this.metrics.totalDurationMs / this.metrics.queries,
    }
  }

  /** Applies pending migrations and returns the newly applied ids. */
  migrate(migrations: Migration[], options: { table?: string } = {}): MigrationRecord[] {
    const table = options.table ?? "_migrations"
    this.exec(
      `CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at INTEGER NOT NULL)`,
    )
    const applied = new Map<string, MigrationRecord>()
    for (const row of this.query<{ id: string; checksum: string; applied_at: number }>(`SELECT * FROM ${table}`).allSync()) {
      applied.set(row.id, { id: row.id, checksum: row.checksum, appliedAt: row.applied_at })
    }
    const appliedNow: MigrationRecord[] = []
    for (const migration of migrations) {
      const source = typeof migration.up === "string" ? migration.up : migration.up.toString()
      const checksum = hashString(source)
      const existing = applied.get(migration.id)
      if (existing) {
        if (existing.checksum !== checksum)
          throw new SqliteError(`migration "${migration.id}" was modified after it was applied`, { code: "MIGRATION_CHECKSUM_MISMATCH" })
        continue
      }
      this.transaction(() => {
        if (typeof migration.up === "string") this.exec(migration.up)
        else migration.up(this)
        this.query(`INSERT INTO ${table} (id, checksum, applied_at) VALUES (?, ?, ?)`, [migration.id, checksum, Date.now()]).runSync()
      })
      const record = { id: migration.id, checksum, appliedAt: Date.now() }
      appliedNow.push(record)
      applied.set(migration.id, record)
    }
    return appliedNow
  }

  /** Rolls back the newest applied migrations down to `targetId` (exclusive). */
  rollback(migrations: Migration[], options: { table?: string; targetId?: string } = {}): string[] {
    const table = options.table ?? "_migrations"
    const byId = new Map(migrations.map((migration) => [migration.id, migration]))
    const applied = this.query<{ id: string }>(`SELECT id FROM ${table} ORDER BY applied_at DESC, rowid DESC`).allSync()
    const reverted: string[] = []
    for (const { id } of applied) {
      if (options.targetId && id === options.targetId) break
      const migration = byId.get(id)
      if (!migration?.down) continue
      this.transaction(() => {
        if (typeof migration.down === "string") this.exec(migration.down!)
        else migration.down!(this)
        this.query(`DELETE FROM ${table} WHERE id = ?`, [id]).runSync()
      })
      reverted.push(id)
    }
    return reverted
  }

  appliedMigrations(table = "_migrations"): MigrationRecord[] {
    return this.query<{ id: string; checksum: string; applied_at: number }>(`SELECT * FROM ${table} ORDER BY applied_at`).allSync().map((row) => ({
      id: row.id,
      checksum: row.checksum,
      appliedAt: row.applied_at,
    }))
  }

  async close(): Promise<void> {
    this.adapter.close()
  }
}

/** Builds an `IN (?, ?, ...)` fragment safely. */
export function inList(values: ReadonlyArray<SqlValue>): SqlFragment {
  if (values.length === 0) return { sql: "(NULL)", params: [] }
  return { sql: `(${values.map(() => "?").join(", ")})`, params: [...values] }
}

export function sqlFragment(parts: TemplateStringsArray, ...values: Array<SqlValue | SqlFragment>): SqlFragment {
  let text = ""
  const params: SqlValue[] = []
  parts.forEach((part, index) => {
    text += part
    const value = values[index]
    if (value === undefined) return
    if (typeof value === "object" && value !== null && "sql" in value) {
      text += value.sql
      params.push(...value.params)
    } else {
      text += "?"
      params.push(value as SqlValue)
    }
  })
  return { sql: text, params }
}

export function openMemoryDatabase(options: Omit<SqliteClientOptions, "path"> = {}): SqliteClient {
  return new SqliteClient({ ...options, path: ":memory:" })
}

export function openFileDatabase(path: string, options: Omit<SqliteClientOptions, "path"> = {}): SqliteClient {
  return new SqliteClient({ ...options, path })
}
