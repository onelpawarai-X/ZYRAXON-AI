// Copyright (c) 2026 onelpawarai. All rights reserved.

import { randomUUID } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { DbError, splitStatements } from "@zyraxon-ai/own-db"
import { loadNativeSqlite, type NativeDatabase, type NativeStatement } from "./native.ts"

export type SqlValue = number | string | Uint8Array | null
export type SqlParams = readonly unknown[] | Record<string, unknown>

export interface QueryExecResult {
  columns: string[]
  values: SqlValue[][]
}

export interface DatabaseOptions {
  /** Open an existing file instead of a private temporary database. */
  path?: string
  /** Keep the backing file when the database is closed (file-backed databases). */
  persistent?: boolean
}

/** sql.js-compatible statement. Rows are materialised on first `step()`. */
export class Statement {
  private native: NativeStatement | undefined
  private rows: SqlValue[][] | undefined
  private index = -1
  private bound: unknown[] = []
  private columns: string[] = []
  private freed = false

  constructor(
    private readonly database: Database,
    readonly sql: string,
  ) {}

  get columnsNames(): string[] {
    return this.getColumnNames()
  }

  getColumnNames(): string[] {
    if (this.columns.length === 0) this.ensureNative()
    return [...this.columns]
  }

  bind(params: SqlParams): boolean {
    this.assertAlive()
    this.bound = this.database.normalizeParams(this.sql, params)
    this.rows = undefined
    this.index = -1
    return true
  }

  step(): boolean {
    this.assertAlive()
    if (!this.rows) {
      const native = this.ensureNative()
      let raw: unknown[]
      try {
        raw = native.all(...this.bound)
      } catch (error) {
        throw this.database.mapNativeError(error, this.sql)
      }
      if (this.columns.length === 0 && raw.length > 0) {
        const first = raw[0]
        this.columns = first && typeof first === "object" ? Object.keys(first as Record<string, unknown>) : []
      }
      this.rows = raw.map((row) => this.database.rowToValues(row, this.columns))
      this.index = -1
    }
    if (this.index + 1 >= this.rows.length) {
      this.index = this.rows.length
      return false
    }
    this.index += 1
    return true
  }

  get(): SqlValue[] {
    this.assertAlive()
    if (this.index < 0 || !this.rows || this.index >= this.rows.length) return []
    return [...this.rows[this.index]!]
  }

  getAsObject(params?: SqlParams): Record<string, SqlValue> {
    if (params) this.bind(params)
    if (this.index < 0) this.step()
    const values = this.get()
    const object: Record<string, SqlValue> = {}
    this.getColumnNames().forEach((column, position) => {
      object[column] = values[position] ?? null
    })
    return object
  }

  run(params?: SqlParams): this {
    this.assertAlive()
    if (params) this.bind(params)
    const native = this.ensureNative()
    try {
      const result = native.run(...this.bound)
      this.database.recordChanges(result.changes, result.lastInsertRowid)
    } catch (error) {
      throw this.database.mapNativeError(error, this.sql)
    }
    return this
  }

  reset(): boolean {
    this.assertAlive()
    this.rows = undefined
    this.index = -1
    return true
  }

  free(): boolean {
    if (this.freed) return true
    this.freed = true
    this.native?.finalize?.()
    this.native = undefined
    this.rows = undefined
    this.database.forgetStatement(this)
    return true
  }

  getNormalizedSQL(): string {
    return this.sql
  }

  private ensureNative(): NativeStatement {
    if (this.native) return this.native
    const native = this.database.prepareNative(this.sql)
    const names = native.columnNames?.() ?? []
    if (names.length > 0) this.columns = names
    this.native = native
    return native
  }

  private assertAlive(): void {
    if (this.freed) throw new DbError({ code: "SQLJS_STATEMENT_FREED", category: "internal", message: "statement has been freed" })
  }
}

/**
 * sql.js-compatible database handle. Backed by `bun:sqlite` or `node:sqlite`;
 * `export()` returns the raw SQLite file bytes, `new Database(bytes)` reopens
 * a copy of them.
 */
export class Database {
  private native: NativeDatabase
  private statements = new Set<Statement>()
  private temporaryPath: string | undefined
  private changes = 0
  private lastInsertRowid: number | bigint = 0
  private closed = false

  constructor(data?: Uint8Array | ArrayLike<number> | string, options: DatabaseOptions = {}) {
    const factory = loadNativeSqlite()
    if (data === undefined) {
      const path = options.path ?? ":memory:"
      this.native = factory.open(path)
      return
    }
    if (typeof data === "string") {
      this.native = factory.open(data)
      return
    }
    const bytes = data instanceof Uint8Array ? data : Uint8Array.from(data)
    const directory = mkdtempSync(join(tmpdir(), "own-sqljs-"))
    const path = join(directory, `${randomUUID()}.sqlite`)
    writeFileSync(path, bytes)
    this.native = factory.open(path)
    this.temporaryPath = path
  }

  static fromFile(path: string): Database {
    return new Database(undefined, { path })
  }

  get kind(): string {
    return this.native.kind
  }

  get path(): string {
    return this.native.path
  }

  get inTransaction(): boolean {
    return this.isTransactionActive()
  }

  get lastInsertId(): number {
    return Number(this.lastInsertRowid)
  }

  run(sql: string, params?: SqlParams): this {
    this.assertOpen()
    if (params === undefined) {
      for (const statement of splitStatements(sql, { backslashEscapes: false })) this.executeStatement(statement)
      return this
    }
    const statement = this.prepare(sql, params)
    try {
      statement.run()
    } finally {
      statement.free()
    }
    return this
  }

  exec(sql: string, params?: SqlParams): QueryExecResult[] {
    this.assertOpen()
    const results: QueryExecResult[] = []
    const statements = splitStatements(sql, { backslashEscapes: false })
    for (const statementSql of statements) {
      const statement = this.prepare(statementSql, params)
      try {
        const columns = statement.getColumnNames()
        const values: SqlValue[][] = []
        if (columns.length === 0) {
          statement.run()
        } else {
          while (statement.step()) values.push(statement.get())
        }
        if (columns.length > 0) results.push({ columns, values })
      } finally {
        statement.free()
      }
    }
    return results
  }

  prepare(sql: string, params?: SqlParams): Statement {
    this.assertOpen()
    const statement = new Statement(this, sql)
    if (params !== undefined) statement.bind(params)
    this.statements.add(statement)
    return statement
  }

  each(sql: string, params: SqlParams | undefined, callback: (row: Record<string, SqlValue>) => void): this {
    const statement = this.prepare(sql, params)
    try {
      while (statement.step()) callback(statement.getAsObject())
    } finally {
      statement.free()
    }
    return this
  }

  getRowsModified(): number {
    const row = this.native.prepare("SELECT changes() AS changes").get() as { changes?: number | bigint } | undefined
    return Number(row?.changes ?? this.changes)
  }

  create_function(name: string, fn: (...args: unknown[]) => unknown): void {
    this.assertOpen()
    if (!this.native.function) {
      throw DbError.unsupported("create_function", this.native.kind)
    }
    this.native.function(name, fn)
  }

  create_aggregate(name: string, definition: { start: () => unknown; step: (state: unknown, ...args: unknown[]) => unknown; result: (state: unknown) => unknown }): void {
    this.assertOpen()
    if (!this.native.aggregate) {
      throw DbError.unsupported("create_aggregate", this.native.kind)
    }
    this.native.aggregate(name, definition)
  }

  /** Raw SQLite database bytes, exactly like `sql.js`'s `export()`. */
  export(): Uint8Array {
    this.assertOpen()
    if (this.native.serialize) return this.native.serialize()
    const directory = mkdtempSync(join(tmpdir(), "own-sqljs-export-"))
    const path = join(directory, "export.sqlite")
    try {
      this.native.exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`)
      return new Uint8Array(readFileSync(path))
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }

  exportToFile(path: string): void {
    writeFileSync(path, this.export())
  }

  transaction<T>(fn: () => T): T {
    this.run("BEGIN IMMEDIATE")
    try {
      const result = fn()
      this.run("COMMIT")
      return result
    } catch (error) {
      try {
        this.run("ROLLBACK")
      } catch {
        void error
      }
      throw error
    }
  }

  savepoint<T>(name: string, fn: () => T): T {
    const identifier = name.replace(/[^A-Za-z0-9_]/g, "_")
    this.run(`SAVEPOINT ${identifier}`)
    try {
      const result = fn()
      this.run(`RELEASE ${identifier}`)
      return result
    } catch (error) {
      this.run(`ROLLBACK TO ${identifier}`)
      this.run(`RELEASE ${identifier}`)
      throw error
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    for (const statement of this.statements) statement.free()
    this.statements.clear()
    this.native.close()
    if (this.temporaryPath) {
      try {
        rmSync(this.temporaryPath, { force: true })
        rmSync(dirname(this.temporaryPath), { recursive: true, force: true })
      } catch {
        void 0
      }
    }
  }

  /** @internal */
  prepareNative(sql: string): NativeStatement {
    try {
      return this.native.prepare(sql)
    } catch (error) {
      throw this.mapNativeError(error, sql)
    }
  }

  /** @internal */
  forgetStatement(statement: Statement): void {
    this.statements.delete(statement)
  }

  /** @internal */
  recordChanges(changes: number | bigint, lastInsertRowid: number | bigint): void {
    this.changes = Number(changes)
    this.lastInsertRowid = lastInsertRowid
  }

  /** @internal */
  rowToValues(row: unknown, columns: string[]): SqlValue[] {
    if (Array.isArray(row)) return row.map((value) => normalizeValue(value))
    const object = row as Record<string, unknown>
    const keys = columns.length > 0 ? columns : Object.keys(object)
    return keys.map((key) => normalizeValue(object[key]))
  }

  /** @internal */
  normalizeParams(sql: string, params: SqlParams): unknown[] {
    if (Array.isArray(params)) return params.map((value) => normalizeValue(value))
    const values: unknown[] = []
    const seen = new Map<string, number>()
    let text = ""
    let index = 0
    while (index < sql.length) {
      const char = sql[index]!
      if (char === "'" || char === '"' || char === "`") {
        const quote = char
        text += char
        index += 1
        while (index < sql.length) {
          const inner = sql[index]!
          text += inner
          index += 1
          if (inner === quote) {
            if (sql[index] === quote) {
              text += quote
              index += 1
              continue
            }
            break
          }
        }
        continue
      }
      if ((char === ":" || char === "@" || char === "$") && /[A-Za-z_]/.test(sql[index + 1] ?? "")) {
        const match = /^[:@$]([A-Za-z_][A-Za-z0-9_]*)/.exec(sql.slice(index))!
        const name = match[1]!
        if (!(name in (params as Record<string, unknown>))) {
          throw new DbError({ code: "SQLJS_MISSING_PARAM", category: "internal", message: `missing named parameter ${match[0]}`, sql })
        }
        void seen
        values.push(normalizeValue((params as Record<string, unknown>)[name]))
        text += "?"
        index += match[0].length
        continue
      }
      text += char
      index += 1
    }
    void text
    return values
  }

  private executeStatement(sql: string): void {
    const native = this.prepareNative(sql)
    try {
      native.all()
    } catch (error) {
      throw this.mapNativeError(error, sql)
    } finally {
      native.finalize?.()
    }
  }

  private isTransactionActive(): boolean {
    try {
      const row = this.native.prepare("SELECT sqlite3_get_autocommit() AS autocommit").get() as { autocommit?: number } | undefined
      return row?.autocommit === 0
    } catch {
      return false
    }
  }

  /** @internal */
  mapNativeError(error: unknown, sql: string): DbError {
    const message = error instanceof Error ? error.message : String(error)
    const nativeCode = String((error as { code?: unknown } | null)?.code ?? "")
    const unique = /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE/i.test(`${nativeCode} ${message}`)
    const busy = /database is locked|SQLITE_BUSY/i.test(`${nativeCode} ${message}`)
    const noTable = /no such table|SQLITE_ERROR: no such table/i.test(message)
    const syntax = /syntax error|SQLITE_ERROR: near/i.test(message)
    const code = unique ? "SQLJS_UNIQUE" : noTable ? "SQLJS_NO_TABLE" : syntax ? "SQLJS_SYNTAX" : busy ? "SQLJS_BUSY" : "SQLJS_ERROR"
    return new DbError({
      code,
      category: code === "SQLJS_UNIQUE" ? "constraint" : code === "SQLJS_BUSY" ? "conflict" : code === "SQLJS_SYNTAX" ? "syntax" : "internal",
      message,
      sql,
      cause: error,
      retryable: code === "SQLJS_BUSY",
    })
  }

  private assertOpen(): void {
    if (this.closed) throw new DbError({ code: "SQLJS_CLOSED", category: "connection", message: "database is closed" })
  }
}

function normalizeValue(value: unknown): SqlValue {
  if (value === undefined || value === null) return null
  if (typeof value === "boolean") return value ? 1 : 0
  if (typeof value === "bigint") return Number(value)
  if (value instanceof Date) return value.toISOString()
  if (value instanceof Uint8Array) return value
  if (typeof value === "object") return JSON.stringify(value)
  if (typeof value === "number" || typeof value === "string") return value
  return String(value)
}
