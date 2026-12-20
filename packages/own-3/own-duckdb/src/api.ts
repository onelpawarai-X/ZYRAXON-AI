// Copyright (c) 2026 onelpawarai. All rights reserved.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { DuckEngine, type Column, type ColumnType, type EngineSnapshot, type QueryResultSet, type SqlValue } from "./engine.ts"

export type DuckValue = SqlValue

/** Materialised result compatible with `@duckdb/node-api`. */
export class DuckDBMaterializedResult {
  constructor(private readonly result: QueryResultSet) {}

  get rowCount(): number {
    return this.result.rowCount
  }

  get chunkCount(): number {
    return this.result.rowCount === 0 ? 0 : 1
  }

  getRowObjects(): Record<string, unknown>[] {
    return this.result.rows.map((row) => {
      const object: Record<string, unknown> = {}
      this.result.fields.forEach((field, index) => {
        object[field.name] = row[index] ?? null
      })
      return object
    })
  }

  getRowObjectsJS(): Record<string, unknown>[] {
    return this.getRowObjects()
  }

  getRows(): DuckValue[][] {
    return this.result.rows
  }

  getRowsJS(): DuckValue[][] {
    return this.result.rows
  }

  columnNames(): string[] {
    return this.result.fields.map((field) => field.name)
  }

  columnTypes(): { typeId: string; alias: string }[] {
    return this.result.fields.map((field) => ({ typeId: field.type, alias: field.type }))
  }

  toArray(): Record<string, unknown>[] {
    return this.getRowObjects()
  }

  toString(): string {
    const header = this.columnNames().join(" | ")
    const rows = this.result.rows.map((row) => row.map((value) => (value === null ? "NULL" : String(value))).join(" | "))
    return [header, ...rows].join("\n")
  }
}

export class DuckDBPreparedStatement {
  constructor(
    private readonly connection: DuckDBConnection,
    private readonly sql: string,
  ) {}

  async run(values: readonly DuckValue[] = []): Promise<DuckDBMaterializedResult> {
    return this.connection.runAndReadAll(this.sql, values)
  }

  async runAndReadAll(values: readonly DuckValue[] = []): Promise<DuckDBMaterializedResult> {
    return this.connection.runAndReadAll(this.sql, values)
  }
}

export class DuckDBAppender {
  private buffer: SqlValue[][] = []

  constructor(
    private readonly connection: DuckDBConnection,
    private readonly table: string,
  ) {}

  appendRow(...values: DuckValue[]): void {
    this.buffer.push(values)
  }

  flushSync(): void {
    if (this.buffer.length === 0) return
    const rows = this.buffer
    this.buffer = []
    const columns = this.connection.engine.table(this.table)?.columns.map((column) => column.name) ?? []
    const placeholders = columns.map(() => "?").join(", ")
    for (const row of rows) this.connection.engine.execute(`INSERT INTO ${this.table} (${columns.join(", ")}) VALUES (${placeholders})`, row)
    this.connection.persist()
  }

  closeSync(): void {
    this.flushSync()
  }
}

export class DuckDBConnection {
  constructor(
    readonly engine: DuckEngine,
    private readonly instance: DuckDBInstance,
  ) {}

  async run(sql: string, values: readonly DuckValue[] = []): Promise<DuckDBMaterializedResult> {
    const results = this.engine.execute(sql, values)
    this.persist()
    return new DuckDBMaterializedResult(results[results.length - 1] ?? { fields: [], rows: [], rowCount: 0, command: "OK" })
  }

  async runAndReadAll(sql: string, values: readonly DuckValue[] = []): Promise<DuckDBMaterializedResult> {
    return this.run(sql, values)
  }

  async prepare(sql: string): Promise<DuckDBPreparedStatement> {
    this.engine.prepare(sql)
    return new DuckDBPreparedStatement(this, sql)
  }

  async *stream(sql: string, values: readonly DuckValue[] = []): AsyncIterableIterator<DuckDBMaterializedResult> {
    const results = this.engine.execute(sql, values)
    for (const result of results) yield new DuckDBMaterializedResult(result)
  }

  createAppender(table: string): DuckDBAppender {
    return new DuckDBAppender(this, table)
  }

  persist(): void {
    this.instance.persist()
  }

  disconnectSync(): void {
    this.persist()
  }

  async close(): Promise<void> {
    this.persist()
  }
}

export class DuckDBInstance {
  private constructor(
    readonly engine: DuckEngine,
    private readonly path: string,
  ) {}

  static async create(path = ":memory:"): Promise<DuckDBInstance> {
    const engine = new DuckEngine()
    const instance = new DuckDBInstance(engine, path)
    if (path !== ":memory:" && existsSync(path)) {
      engine.import(readFileSync(path, "utf8"))
    }
    return instance
  }

  async connect(): Promise<DuckDBConnection> {
    return new DuckDBConnection(this.engine, this)
  }

  snapshot(): EngineSnapshot {
    return this.engine.toSnapshot()
  }

  persist(): void {
    if (this.path === ":memory:") return
    mkdirSync(dirname(this.path), { recursive: true })
    const temporary = `${this.path}.${process.pid}.tmp`
    writeFileSync(temporary, this.engine.export())
    renameSync(temporary, this.path)
  }

  closeSync(): void {
    this.persist()
  }

  async close(): Promise<void> {
    this.persist()
  }
}

export type { Column, ColumnType }
