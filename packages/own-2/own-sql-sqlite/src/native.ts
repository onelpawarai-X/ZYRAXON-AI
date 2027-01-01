// Copyright (c) 2027 onelpawarai. All rights reserved.

import { SqliteError, loadBunSqlite, loadNodeSqlite, type SqlValue, type SqliteAdapter, type SqliteStatement } from "./adapter.ts"

interface BunStatement {
  all(...params: unknown[]): unknown[]
  get(...params: unknown[]): unknown
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint }
  values(...params: unknown[]): unknown[][]
  columnNames?: string[]
}

function normalizeParams(params?: ReadonlyArray<SqlValue> | Record<string, SqlValue>): unknown[] {
  if (!params) return []
  if (Array.isArray(params)) {
    return params.map((value) => {
      if (typeof value === "boolean") return value ? 1 : 0
      if (value === undefined) return null
      return value
    })
  }
  const named: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(params)) {
    named[key.startsWith("$") || key.startsWith(":") || key.startsWith("@") ? key : `$${key}`] = typeof value === "boolean" ? (value ? 1 : 0) : value
  }
  return [named]
}

class BunStatementAdapter implements SqliteStatement {
  constructor(
    readonly sql: string,
    private readonly statement: BunStatement,
  ) {}

  all<T>(params?: ReadonlyArray<SqlValue> | Record<string, SqlValue>): T[] {
    return this.statement.all(...normalizeParams(params)) as T[]
  }
  get<T>(params?: ReadonlyArray<SqlValue> | Record<string, SqlValue>): T | undefined {
    return this.statement.get(...normalizeParams(params)) as T | undefined
  }
  run(params?: ReadonlyArray<SqlValue> | Record<string, SqlValue>) {
    const result = this.statement.run(...normalizeParams(params))
    return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid }
  }
  values<T>(params?: ReadonlyArray<SqlValue> | Record<string, SqlValue>): T[] {
    return this.statement.values(...normalizeParams(params)) as T[]
  }
  columns() {
    return (this.statement.columnNames ?? []).map((name) => ({ name }))
  }
}

class BunAdapter implements SqliteAdapter {
  readonly name = "bun:sqlite"
  private readonly statements = new Map<string, BunStatement>()
  private closed = false

  constructor(private readonly database: {
    prepare(sql: string): BunStatement
    exec(sql: string): void
    close(): void
    transaction<T>(fn: () => T): (() => T) & { immediate(): () => T; deferred(): () => T }
  }) {}

  prepare(sql: string): SqliteStatement {
    let statement = this.statements.get(sql)
    if (!statement) {
      statement = this.database.prepare(sql)
      this.statements.set(sql, statement)
    }
    return new BunStatementAdapter(sql, statement)
  }

  exec(sql: string): void {
    this.database.exec(sql)
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.statements.clear()
    this.database.close()
  }

  transaction<T>(fn: () => T, options: { immediate?: boolean } = {}): T {
    const wrapped = this.database.transaction(fn as never) as unknown as (() => T) & { immediate(): () => T }
    const runner = options.immediate ? wrapped.immediate() : wrapped
    return runner()
  }
}

interface NodeStatement {
  all(...params: unknown[]): unknown[]
  get(...params: unknown[]): unknown
  run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint }
  columns?(): Array<{ name: string; type?: string }>
}

class NodeAdapter implements SqliteAdapter {
  readonly name = "node:sqlite"
  private readonly statements = new Map<string, NodeStatement>()
  private closed = false
  constructor(private readonly database: { prepare(sql: string): NodeStatement; exec(sql: string): void; close(): void }) {}

  prepare(sql: string): SqliteStatement {
    let statement = this.statements.get(sql)
    if (!statement) {
      statement = this.database.prepare(sql)
      this.statements.set(sql, statement)
    }
    const prepared = statement
    return {
      sql,
      all: (params) => prepared.all(...normalizeParams(params)) as never[],
      get: (params) => prepared.get(...normalizeParams(params)) as never,
      run: (params) => {
        const result = prepared.run(...normalizeParams(params))
        return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid }
      },
      values: (params) => prepared.all(...normalizeParams(params)).map((row) => Object.values(row as object)) as never[],
      columns: () => (prepared.columns?.() ?? []).map((column) => ({ name: column.name, type: column.type })),
    }
  }

  exec(sql: string): void {
    this.database.exec(sql)
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.statements.clear()
    this.database.close()
  }

  transaction<T>(fn: () => T, options: { immediate?: boolean } = {}): T {
    this.database.exec(options.immediate ? "BEGIN IMMEDIATE" : "BEGIN")
    try {
      const result = fn()
      this.database.exec("COMMIT")
      return result
    } catch (error) {
      try {
        this.database.exec("ROLLBACK")
      } catch {}
      throw error
    }
  }
}

/** Opens a SQLite database using the best available native binding. */
export function openAdapter(path: string, options: { readonly?: boolean; create?: boolean; timeoutMs?: number } = {}): SqliteAdapter {
  const bun = loadBunSqlite()
  if (bun) {
    const database = new bun.Database(path, { readonly: options.readonly ?? false, create: options.create ?? true })
    const adapter = new BunAdapter(database as never)
    if (options.timeoutMs) adapter.exec(`PRAGMA busy_timeout = ${Math.floor(options.timeoutMs)}`)
    return adapter
  }
  const node = loadNodeSqlite()
  if (node) {
    const database = new node.DatabaseSync(path)
    const adapter = new NodeAdapter(database as never)
    if (options.timeoutMs) adapter.exec(`PRAGMA busy_timeout = ${Math.floor(options.timeoutMs)}`)
    return adapter
  }
  throw new SqliteError("no SQLite binding available (expected bun:sqlite or node:sqlite)", { code: "SQLITE_UNSUPPORTED" })
}
