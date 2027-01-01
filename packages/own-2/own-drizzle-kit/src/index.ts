// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createIndexSQL, createTableSQL, type Table } from "@zyraxon-ai/own-drizzle"

export class KitError extends Error {
  readonly code: string
  constructor(message: string, code = "KIT_ERROR", options: { cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "KitError"
    this.code = code
  }
}

export interface ColumnSnapshot {
  name: string
  type: string
  notNull: boolean
  primaryKey: boolean
  defaultValue?: string
}

export interface TableSnapshot {
  name: string
  columns: ColumnSnapshot[]
  indexes: Array<{ name: string; unique: boolean; columns: string[] }>
  foreignKeys: Array<{ column: string; table: string; toColumn: string; onDelete?: string }>
}

export interface SchemaSnapshot {
  version: string
  dialect: "sqlite"
  tables: Record<string, TableSnapshot>
}

export interface MigrationStatement {
  sql: string
  /** Destructive statements are flagged so `--strict` runs can refuse them. */
  destructive: boolean
}

export function snapshotTable(table: Table): TableSnapshot {
  return {
    name: table.tableName,
    columns: Object.values(table.columns).map((column) => ({
      name: column.name,
      type: column.sqlType,
      notNull: Boolean(column.config.notNull),
      primaryKey: Boolean(column.config.primaryKey),
      defaultValue: normalizeDefault(column.config.default),
    })),
    indexes: (table.options.indexes ?? []).map((index) => ({
      name: index.name ?? `${table.tableName}_${index.columns.map((column) => column.name).join("_")}_idx`,
      unique: Boolean(index.unique),
      columns: index.columns.map((column) => column.name),
    })),
    foreignKeys: Object.values(table.columns)
      .filter((column) => column.config.references)
      .map((column) => {
        const target = column.config.references!()
        return {
          column: column.name,
          table: target.table.tableName,
          toColumn: target.column.name,
          onDelete: column.config.onDelete,
        }
      }),
  }
}

export function buildSnapshot(tables: Table[], version = new Date().toISOString()): SchemaSnapshot {
  return {
    version,
    dialect: "sqlite",
    tables: Object.fromEntries(tables.map((table) => [table.tableName, snapshotTable(table)])),
  }
}

function normalizeDefault(value: unknown): string | undefined {
  if (value === undefined || typeof value === "function" || typeof value === "object") return undefined
  if (typeof value === "string") return `'${value}'`
  if (typeof value === "boolean") return value ? "1" : "0"
  return String(value)
}

function columnDefinition(column: ColumnSnapshot): string {
  const parts = [`"${column.name}"`, column.type]
  if (column.primaryKey) parts.push("primary key")
  if (column.notNull && !column.primaryKey) parts.push("not null")
  if (column.defaultValue !== undefined) parts.push(`default ${column.defaultValue}`)
  return parts.join(" ")
}

/** Diffs two snapshots into ordered, replayable SQL statements. */
export function diffSnapshots(previous: SchemaSnapshot | undefined, next: SchemaSnapshot): MigrationStatement[] {
  const statements: MigrationStatement[] = []
  const previousTables = previous?.tables ?? {}

  for (const [name, table] of Object.entries(next.tables)) {
    const before = previousTables[name]
    if (!before) {
      const definitions = table.columns.map(columnDefinition)
      statements.push({
        sql: `CREATE TABLE "${name}" (\n  ${definitions.join(",\n  ")}\n);`,
        destructive: false,
      })
      for (const index of table.indexes) {
        statements.push({
          sql: `CREATE ${index.unique ? "UNIQUE " : ""}INDEX IF NOT EXISTS "${index.name}" ON "${name}" (${index.columns.map((column) => `"${column}"`).join(", ")});`,
          destructive: false,
        })
      }
      continue
    }

    const beforeColumns = new Map(before.columns.map((column) => [column.name, column]))
    for (const column of table.columns) {
      const existing = beforeColumns.get(column.name)
      if (!existing) {
        statements.push({ sql: `ALTER TABLE "${name}" ADD COLUMN ${columnDefinition(column)};`, destructive: false })
      } else if (existing.type !== column.type || (!column.primaryKey && existing.notNull !== column.notNull)) {
        // SQLite cannot alter column types in place; rebuild the table.
        statements.push({
          sql: `-- column "${column.name}" changed from ${existing.type}${existing.notNull ? " not null" : ""} to ${column.type}${column.notNull ? " not null" : ""}`,
          destructive: false,
        })
        statements.push(...rebuildTable(name, table))
      }
    }
    for (const existing of before.columns) {
      if (!table.columns.some((column) => column.name === existing.name))
        statements.push({ sql: `ALTER TABLE "${name}" DROP COLUMN "${existing.name}";`, destructive: true })
    }
    const nextIndexNames = new Set(table.indexes.map((index) => index.name))
    for (const index of before.indexes) {
      if (!nextIndexNames.has(index.name)) statements.push({ sql: `DROP INDEX IF EXISTS "${index.name}";`, destructive: true })
    }
    for (const index of table.indexes) {
      if (!before.indexes.some((existing) => existing.name === index.name))
        statements.push({
          sql: `CREATE ${index.unique ? "UNIQUE " : ""}INDEX IF NOT EXISTS "${index.name}" ON "${name}" (${index.columns.map((column) => `"${column}"`).join(", ")});`,
          destructive: false,
        })
    }
  }

  for (const name of Object.keys(previousTables)) {
    if (!next.tables[name]) statements.push({ sql: `DROP TABLE IF EXISTS "${name}";`, destructive: true })
  }
  return statements
}

function rebuildTable(name: string, table: TableSnapshot): MigrationStatement[] {
  const temporary = `__new_${name}`
  const columns = table.columns.map((column) => `"${column.name}"`).join(", ")
  return [
    { sql: `CREATE TABLE "${temporary}" (\n  ${table.columns.map(columnDefinition).join(",\n  ")}\n);`, destructive: false },
    { sql: `INSERT INTO "${temporary}" (${columns}) SELECT ${columns} FROM "${name}";`, destructive: false },
    { sql: `DROP TABLE "${name}";`, destructive: true },
    { sql: `ALTER TABLE "${temporary}" RENAME TO "${name}";`, destructive: false },
  ]
}

export interface PushResult {
  applied: string[]
  skipped: string[]
}

/**
 * Applies the schema directly to a live database (drizzle-kit `push`), skipping
 * statements that are already reflected in the database.
 */
export function push(
  client: { exec(sql: string): void; query<T = Record<string, unknown>>(sql: string, params?: unknown[]): { allSync(): T[] } },
  tables: Table[],
  options: { strict?: boolean } = {},
): PushResult {
  const existing = new Set(
    client
      .query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
      .allSync()
      .map((row) => row.name),
  )
  const applied: string[] = []
  const skipped: string[] = []
  for (const table of tables) {
    const snapshot = snapshotTable(table)
    if (!existing.has(table.tableName)) {
      const ddl = createTableSQL(table)
      client.exec(ddl)
      applied.push(ddl)
    } else {
      const current = new Set(
        client.query<{ name: string }>(`PRAGMA table_info("${table.tableName}")`).allSync().map((row) => row.name),
      )
      for (const column of snapshot.columns) {
        if (current.has(column.name)) continue
        const ddl = `ALTER TABLE "${table.tableName}" ADD COLUMN ${columnDefinition(column)};`
        client.exec(ddl)
        applied.push(ddl)
      }
      skipped.push(`table ${table.tableName} already exists`)
    }
    for (const index of table.options.indexes ?? []) {
      const ddl = createIndexSQL(table, index)
      if (options.strict && !existing.has(table.tableName)) continue
      client.exec(ddl)
      applied.push(ddl)
    }
  }
  return { applied, skipped }
}

/** Reads the live SQLite schema back into a snapshot (drizzle-kit `introspect`). */
export function introspect(client: {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): { allSync(): T[] }
}): SchemaSnapshot {
  const tables = client
    .query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_%' ESCAPE '\\' ORDER BY name")
    .allSync()
  const snapshot: SchemaSnapshot = { version: new Date().toISOString(), dialect: "sqlite", tables: {} }
  for (const { name } of tables) {
    const columns = client
      .query<{ name: string; type: string; notnull: number; pk: number; dflt_value: string | null }>(`PRAGMA table_info("${name}")`)
      .allSync()
    const indexes = client
      .query<{ name: string; unique: number }>(`PRAGMA index_list("${name}")`)
      .allSync()
      .filter((index) => !index.name.startsWith("sqlite_autoindex"))
      .map((index) => ({
        name: index.name,
        unique: index.unique === 1,
        columns: client
          .query<{ name: string }>(`PRAGMA index_info("${index.name}")`)
          .allSync()
          .map((info) => info.name),
      }))
    const foreignKeys = client
      .query<{ from: string; table: string; to: string; on_delete: string }>(`PRAGMA foreign_key_list("${name}")`)
      .allSync()
      .map((fk) => ({ column: fk.from, table: fk.table, toColumn: fk.to, onDelete: fk.on_delete.toLowerCase() }))
    snapshot.tables[name] = {
      name,
      columns: columns.map((column) => ({
        name: column.name,
        type: column.type.toLowerCase(),
        notNull: column.notnull === 1,
        primaryKey: column.pk > 0,
        defaultValue: column.dflt_value ?? undefined,
      })),
      indexes,
      foreignKeys,
    }
  }
  return snapshot
}

export interface GenerateResult {
  statements: MigrationStatement[]
  sql: string
  snapshot: SchemaSnapshot
}

/** Generates a migration SQL script from the previous snapshot to the schema. */
export function generate(
  tables: Table[],
  options: { previous?: SchemaSnapshot; strict?: boolean } = {},
): GenerateResult {
  const snapshot = buildSnapshot(tables)
  const statements = diffSnapshots(options.previous, snapshot)
  if (options.strict && statements.some((statement) => statement.destructive))
    throw new KitError("migration contains destructive statements (run without --strict)", "DESTRUCTIVE_MIGRATION")
  const body = statements.map((statement) => statement.sql).join("\n")
  return { statements, sql: body ? `${body}\n` : "", snapshot }
}
