// Copyright (c) 2027 onelpawarai. All rights reserved.

import { InvalidArgumentError } from "./errors.ts"
import { RawSQL, quoteIdentifier, sql, type SQL, type SqlValue } from "./sql.ts"

export type ColumnDataType = "string" | "number" | "bigint" | "boolean" | "json" | "date" | "buffer" | "custom"

export interface ColumnConfig {
  primaryKey?: boolean
  autoIncrement?: boolean
  notNull?: boolean
  unique?: boolean
  default?: SqlValue | SQL | (() => unknown)
  defaultFn?: () => unknown
  references?: () => { table: Table; column: Column }
  onDelete?: "cascade" | "set null" | "restrict" | "no action"
  onUpdate?: "cascade" | "set null" | "restrict" | "no action"
  /** `boolean`, `json` and `timestamp` decode/encode values. */
  mode?: "boolean" | "json" | "timestamp" | "number" | "string"
  sqlType?: string
  enumValues?: readonly string[]
}

export class Column<T = unknown> {
  readonly _type!: T
  constructor(
    readonly name: string,
    readonly dataType: ColumnDataType,
    readonly config: ColumnConfig = {},
    public table?: Table,
  ) {}

  getSQL(): SQL {
    if (!this.table) return new RawSQL([{ value: quoteIdentifier(this.name) }])
    return new RawSQL([{ value: `${quoteIdentifier(this.table.tableName)}.${quoteIdentifier(this.name)}` }])
  }

  /** Qualified reference used in WHERE clauses: `table.column`. */
  get fullName(): string {
    return this.table ? `${this.table.tableName}.${this.name}` : this.name
  }

  as(alias: string): SQL {
    return new RawSQL([{ nested: this.getSQL() }, { value: ` as ${quoteIdentifier(alias)}` }])
  }

  $type<U>(): Column<U> {
    return this as unknown as Column<U>
  }

  /** SQL DDL type for this column. */
  get sqlType(): string {
    if (this.config.sqlType) return this.config.sqlType
    if (this.dataType === "boolean") return "integer"
    if (this.dataType === "json") return "text"
    if (this.dataType === "date") return "integer"
    if (this.dataType === "buffer") return "blob"
    if (this.dataType === "custom") return "text"
    if (this.dataType === "number" || this.dataType === "bigint") return "integer"
    if (this.dataType === "string") return "text"
    return this.dataType
  }

  /** Converts a JS value to the value stored in SQLite. */
  encode(value: unknown): SqlValue {
    if (value === undefined || value === null) return null
    if (this.dataType === "boolean" || this.config.mode === "boolean") return value ? 1 : 0
    if (this.dataType === "json" || this.config.mode === "json") return JSON.stringify(value)
    if (this.dataType === "date" || this.config.mode === "timestamp")
      return value instanceof Date ? value.getTime() : Number(value)
    return value as SqlValue
  }

  /** Converts a stored value back to the JS representation. */
  decode(value: unknown): T {
    if (value === null || value === undefined) return value as T
    if (this.dataType === "boolean" || this.config.mode === "boolean") return Boolean(value) as T
    if (this.dataType === "json" || this.config.mode === "json") {
      if (typeof value !== "string") return value as T
      try {
        return JSON.parse(value) as T
      } catch {
        return value as T
      }
    }
    if (this.dataType === "date" || this.config.mode === "timestamp") return new Date(Number(value)) as T
    if (this.dataType === "bigint") return (typeof value === "bigint" ? value : BigInt(value as number)) as T
    return value as T
  }
}

function makeColumn<T>(name: string, dataType: ColumnDataType, config: ColumnConfig = {}): Column<T> {
  return new Column<T>(name, dataType, config)
}

export const text = <T = string>(name: string, config: ColumnConfig = {}) => makeColumn<T>(name, "string", config)
export const integer = <T = number>(name: string, config: ColumnConfig = {}) => makeColumn<T>(name, "number", config)
export const real = <T = number>(name: string, config: ColumnConfig = {}) => makeColumn<T>(name, "number", { ...config, sqlType: "real" })
export const numeric = <T = number>(name: string, config: ColumnConfig = {}) => makeColumn<T>(name, "number", { ...config, sqlType: "numeric" })
export const blob = <T = Uint8Array>(name: string, config: ColumnConfig = {}) => makeColumn<T>(name, "buffer", config)
export const boolean = <T = boolean>(name: string, config: ColumnConfig = {}) =>
  makeColumn<T>(name, "boolean", { ...config, mode: "boolean" })
export const json = <T = unknown>(name: string, config: ColumnConfig = {}) => makeColumn<T>(name, "json", { ...config, mode: "json" })
export const timestamp = <T = Date>(name: string, config: ColumnConfig = {}) =>
  makeColumn<T>(name, "date", { ...config, mode: "timestamp" })
export const bigint = <T = bigint>(name: string, config: ColumnConfig = {}) => makeColumn<T>(name, "bigint", config)
export const customType = <T = unknown>(name: string, sqlTypeName: string, config: ColumnConfig = {}) =>
  makeColumn<T>(name, "custom", { ...config, sqlType: sqlTypeName })

export interface IndexConfig {
  name?: string
  columns: Column[]
  unique?: boolean
  where?: SQL
}

export class Table {
  constructor(
    readonly tableName: string,
    readonly columns: Record<string, Column>,
    readonly options: { indexes?: IndexConfig[]; primaryKeys?: Column[]; schema?: string } = {},
  ) {
    for (const column of Object.values(columns)) column.table = this
  }

  get [Symbol.toStringTag]() {
    return "Table"
  }

  get primaryKeys(): Column[] {
    if (this.options.primaryKeys) return this.options.primaryKeys
    return Object.values(this.columns).filter((column) => column.config.primaryKey)
  }

  column(name: string): Column {
    const column = this.columns[name]
    if (!column) throw new InvalidArgumentError(`column "${name}" does not exist on table "${this.tableName}"`)
    return column
  }

  getSQL(): SQL {
    return new RawSQL([{ value: quoteIdentifier(this.tableName) }])
  }
}

export function sqliteTable<TColumns extends Record<string, Column<any>>>(
  name: string,
  columns: TColumns,
  extra: (helpers: typeof tableHelpers) => { indexes?: IndexConfig[]; primaryKeys?: Column[] } = () => ({}),
): Table & TColumns & { $inferSelect: { [K in keyof TColumns]: TColumns[K] extends Column<infer T> ? T : never } } & {
  $inferInsert: { [K in keyof TColumns]?: TColumns[K] extends Column<infer T> ? T : never }
} {
  const extras = extra(tableHelpers)
  const table = new Table(name, columns, extras)
  // Column accessors (`users.email`) mirror drizzle-orm's table objects.
  return Object.assign(table, columns) as never
}

export const tableHelpers = {
  index: (name: string) => (columns: Column[], options: { unique?: boolean; where?: SQL } = {}): IndexConfig => ({
    name,
    columns,
    unique: options.unique,
    where: options.where,
  }),
  primaryKey: (options: { columns: Column[]; name?: string }) => options,
  uniqueIndex: (name: string) => (columns: Column[], options: { where?: SQL } = {}): IndexConfig => ({
    name,
    columns,
    unique: true,
    where: options.where,
  }),
}

export type InferSelect<T> = T extends { $inferSelect: infer S } ? S : never
export type InferInsert<T> = T extends { $inferInsert: infer S } ? S : never

export interface RelationDefinition {
  type: "one" | "many"
  table: () => Table
  fields: Column[]
  references: Column[]
}

export function relations<T extends Table, R extends Record<string, RelationDefinition>>(
  table: T,
  build: (helpers: { one: typeof one; many: typeof many }) => R,
): { table: T; relations: R } {
  return { table, relations: build({ one, many }) }
}

const one = (table: () => Table, config: { fields: Column[]; references: Column[] }): RelationDefinition => ({
  type: "one",
  table,
  fields: config.fields,
  references: config.references,
})

const many = (table: () => Table, config: { fields: Column[]; references: Column[] }): RelationDefinition => ({
  type: "many",
  table,
  fields: config.fields,
  references: config.references,
})

/** Generates `CREATE TABLE` DDL for a table (used by the kit and tests). */
export function createTableSQL(table: Table): string {
  const definitions = Object.values(table.columns).map((column) => {
    const parts = [quoteIdentifier(column.name), column.sqlType]
    if (column.config.primaryKey) parts.push("primary key")
    if (column.config.autoIncrement) parts.push("autoincrement")
    if (column.config.notNull && !column.config.primaryKey) parts.push("not null")
    if (column.config.unique) parts.push("unique")
    const defaultValue = column.config.defaultFn ? column.config.defaultFn() : column.config.default
    if (defaultValue !== undefined) {
      if (typeof defaultValue === "object" && defaultValue !== null && "toQuery" in defaultValue) {
        parts.push(`default ${(defaultValue as SQL).toQuery().sql}`)
      } else if (typeof defaultValue === "string") parts.push(`default '${defaultValue.replace(/'/g, "''")}'`)
      else if (defaultValue === null) parts.push("default null")
      else parts.push(`default ${column.encode(defaultValue)}`)
    }
    if (column.config.references) {
      const target = column.config.references()
      parts.push(`references ${quoteIdentifier(target.table.tableName)}(${quoteIdentifier(target.column.name)})`)
      if (column.config.onDelete) parts.push(`on delete ${column.config.onDelete}`)
      if (column.config.onUpdate) parts.push(`on update ${column.config.onUpdate}`)
    }
    return parts.join(" ")
  })
  const primaryKeys = table.options.primaryKeys
  if (primaryKeys && primaryKeys.length > 1)
    definitions.push(`primary key (${primaryKeys.map((column) => quoteIdentifier(column.name)).join(", ")})`)
  return `create table if not exists ${quoteIdentifier(table.tableName)} (\n  ${definitions.join(",\n  ")}\n)`
}

export function createIndexSQL(table: Table, index: IndexConfig): string {
  const name = index.name ?? `${table.tableName}_${index.columns.map((column) => column.name).join("_")}_idx`
  const columns = index.columns.map((column) => quoteIdentifier(column.name)).join(", ")
  const where = index.where ? ` where ${index.where.toQuery().sql}` : ""
  return `create ${index.unique ? "unique " : ""}index if not exists ${quoteIdentifier(name)} on ${quoteIdentifier(table.tableName)} (${columns})${where}`
}

export { sql, type SqlValue }
