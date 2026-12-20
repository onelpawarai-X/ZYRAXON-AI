// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError } from "./errors.ts"
import { formatPlaceholders, quoteQualifiedIdent, type SqlDialect } from "./sql.ts"

export interface SqlFragment {
  readonly text: string
  readonly params: readonly unknown[]
}

export interface CompiledQuery {
  text: string
  params: unknown[]
}

export function raw(text: string, ...params: unknown[]): SqlFragment {
  return { text, params }
}

/** Tagged template: interpolated fragments are inlined, values become `?`. */
export function sql(strings: TemplateStringsArray | readonly string[], ...values: unknown[]): SqlFragment {
  let text = ""
  const params: unknown[] = []
  for (let index = 0; index < strings.length; index += 1) {
    text += strings[index] ?? ""
    if (index >= values.length) continue
    const value = values[index]
    if (isFragment(value)) {
      text += value.text
      params.push(...value.params)
    } else if (Array.isArray(value) && value.every(isFragment)) {
      text += value.map((fragment) => fragment.text).join(", ")
      for (const fragment of value) params.push(...fragment.params)
    } else {
      text += "?"
      params.push(value)
    }
  }
  return { text, params }
}

export function isFragment(value: unknown): value is SqlFragment {
  return typeof value === "object" && value !== null && typeof (value as SqlFragment).text === "string" && Array.isArray((value as SqlFragment).params)
}

export function joinFragments(fragments: readonly SqlFragment[], separator = ", "): SqlFragment {
  return {
    text: fragments.map((fragment) => fragment.text).join(separator),
    params: fragments.flatMap((fragment) => fragment.params),
  }
}

export type Condition = SqlFragment | { column: string; op: ComparisonOperator; value?: unknown } | { column: string; isNull: boolean }

export type ComparisonOperator = "=" | "<>" | "!=" | ">" | ">=" | "<" | "<=" | "like" | "ilike" | "in" | "not in" | "is" | "is not"

export const eq = (column: string, value: unknown): Condition => ({ column, op: "=", value })
export const ne = (column: string, value: unknown): Condition => ({ column, op: "<>", value })
export const gt = (column: string, value: unknown): Condition => ({ column, op: ">", value })
export const gte = (column: string, value: unknown): Condition => ({ column, op: ">=", value })
export const lt = (column: string, value: unknown): Condition => ({ column, op: "<", value })
export const lte = (column: string, value: unknown): Condition => ({ column, op: "<=", value })
export const like = (column: string, value: unknown): Condition => ({ column, op: "like", value })
export const inList = (column: string, values: readonly unknown[]): Condition => ({ column, op: "in", value: values })
export const isNull = (column: string): Condition => ({ column, isNull: true })
export const isNotNull = (column: string): Condition => ({ column, isNull: false })

interface RenderContext {
  dialect: SqlDialect
}

function renderCondition(condition: Condition, context: RenderContext): SqlFragment {
  if (isFragment(condition)) return condition
  const column = quoteQualifiedIdent(condition.column, context.dialect)
  if ("isNull" in condition) return raw(`${column} IS ${condition.isNull ? "" : "NOT "}NULL`)
  if (condition.value === null || condition.value === undefined) {
    if (condition.op === "=") return raw(`${column} IS NULL`)
    if (condition.op === "<>" || condition.op === "!=") return raw(`${column} IS NOT NULL`)
    return raw(`${column} ${condition.op} ?`, null)
  }
  if (condition.op === "in" || condition.op === "not in") {
    const values = Array.isArray(condition.value) ? condition.value : [condition.value]
    if (values.length === 0) return raw(condition.op === "in" ? "1 = 0" : "1 = 1")
    return raw(`${column} ${condition.op.toUpperCase()} (${values.map(() => "?").join(", ")})`, ...values)
  }
  return raw(`${column} ${condition.op} ?`, condition.value)
}

function renderConditions(conditions: readonly Condition[], context: RenderContext, separator: "AND" | "OR"): SqlFragment {
  const rendered = conditions.map((condition) => renderCondition(condition, context))
  if (rendered.length === 0) return raw("")
  if (rendered.length === 1) return rendered[0]!
  return raw(rendered.map((fragment) => `(${fragment.text})`).join(` ${separator} `), ...rendered.flatMap((fragment) => fragment.params))
}

export interface OrderBy {
  column: string
  direction?: "asc" | "desc"
  nulls?: "first" | "last"
}

export class SelectBuilder {
  private columns: SqlFragment[] = []
  private table: string | SqlFragment | undefined
  private alias: string | undefined
  private joins: { type: "inner" | "left" | "right"; table: string | SqlFragment; alias?: string; on: Condition | SqlFragment }[] = []
  private wheres: Condition[] = []
  private groups: string[] = []
  private havings: Condition[] = []
  private orders: OrderBy[] = []
  private _limit: number | undefined
  private _offset: number | undefined
  private _distinct: boolean | string[] = false

  select(...columns: (string | SqlFragment)[]): this {
    this.columns.push(...columns.map(toFragment))
    return this
  }

  from(table: string | SqlFragment, alias?: string): this {
    this.table = table
    this.alias = alias
    return this
  }

  join(table: string | SqlFragment, on: Condition | SqlFragment, alias?: string): this {
    this.joins.push({ type: "inner", table, on, alias })
    return this
  }

  leftJoin(table: string | SqlFragment, on: Condition | SqlFragment, alias?: string): this {
    this.joins.push({ type: "left", table, on, alias })
    return this
  }

  rightJoin(table: string | SqlFragment, on: Condition | SqlFragment, alias?: string): this {
    this.joins.push({ type: "right", table, on, alias })
    return this
  }

  where(condition: Condition): this {
    this.wheres.push(condition)
    return this
  }

  andWhere(condition: Condition): this {
    this.wheres.push(condition)
    return this
  }

  orWhere(condition: Condition): this {
    this.wheres.push(raw(`(${renderCondition(condition, { dialect: "postgres" }).text})`))
    return this
  }

  whereIn(column: string, values: readonly unknown[]): this {
    this.wheres.push(inList(column, values))
    return this
  }

  whereNull(column: string): this {
    this.wheres.push(isNull(column))
    return this
  }

  whereNotNull(column: string): this {
    this.wheres.push(isNotNull(column))
    return this
  }

  groupBy(...columns: string[]): this {
    this.groups.push(...columns)
    return this
  }

  having(condition: Condition): this {
    this.havings.push(condition)
    return this
  }

  orderBy(column: string, direction: "asc" | "desc" = "asc", nulls?: "first" | "last"): this {
    this.orders.push({ column, direction, nulls })
    return this
  }

  limit(value: number): this {
    if (!Number.isInteger(value) || value < 0) throw new DbError({ code: "DB_LIMIT_INVALID", category: "internal", message: `limit must be a non-negative integer, got ${value}` })
    this._limit = value
    return this
  }

  offset(value: number): this {
    if (!Number.isInteger(value) || value < 0) throw new DbError({ code: "DB_OFFSET_INVALID", category: "internal", message: `offset must be a non-negative integer, got ${value}` })
    this._offset = value
    return this
  }

  distinct(...columns: string[]): this {
    this._distinct = columns.length > 0 ? columns : true
    return this
  }

  toQuery(dialect: SqlDialect = "postgres"): CompiledQuery {
    const context: RenderContext = { dialect }
    if (!this.table) throw new DbError({ code: "DB_QUERY_INVALID", category: "internal", message: "SELECT requires a FROM clause" })
    const parts: string[] = []
    const params: unknown[] = []

    const distinct =
      this._distinct === true
        ? "DISTINCT "
        : Array.isArray(this._distinct)
          ? `DISTINCT ON (${this._distinct.map((column) => quoteQualifiedIdent(column, dialect)).join(", ")}) `
          : ""
    const columns = this.columns.length > 0 ? this.columns : [raw("*")]
    parts.push(`SELECT ${distinct}${columns.map((fragment) => fragment.text).join(", ")}`)
    for (const fragment of columns) params.push(...fragment.params)

    const from = renderTable(this.table, this.alias, dialect)
    parts.push(`FROM ${from.text}`)
    params.push(...from.params)

    for (const join of this.joins) {
      const on = isFragment(join.on) ? join.on : renderCondition(join.on, context)
      const joined = renderTable(join.table, join.alias, dialect)
      parts.push(`${join.type === "inner" ? "INNER" : join.type === "left" ? "LEFT" : "RIGHT"} JOIN ${joined.text} ON ${on.text}`)
      params.push(...joined.params, ...on.params)
    }

    if (this.wheres.length > 0) {
      const where = renderConditions(this.wheres, context, "AND")
      parts.push(`WHERE ${where.text}`)
      params.push(...where.params)
    }
    if (this.groups.length > 0) parts.push(`GROUP BY ${this.groups.map((column) => quoteQualifiedIdent(column, dialect)).join(", ")}`)
    if (this.havings.length > 0) {
      const having = renderConditions(this.havings, context, "AND")
      parts.push(`HAVING ${having.text}`)
      params.push(...having.params)
    }
    if (this.orders.length > 0) {
      parts.push(
        `ORDER BY ${this.orders
          .map(
            (order) =>
              `${quoteQualifiedIdent(order.column, dialect)} ${order.direction === "desc" ? "DESC" : "ASC"}${
                order.nulls ? ` NULLS ${order.nulls.toUpperCase()}` : ""
              }`,
          )
          .join(", ")}`,
      )
    }
    if (this._limit !== undefined) parts.push(`LIMIT ${this._limit}`)
    if (this._offset !== undefined) parts.push(`OFFSET ${this._offset}`)

    return { text: formatPlaceholders(parts.join(" "), dialect), params }
  }

  toString(): string {
    return this.toQuery().text
  }
}

export class InsertBuilder {
  private table: string | undefined
  private rows: Record<string, unknown>[] = []
  private explicitColumns: string[] | undefined
  private _returning: string[] = []
  private conflict: { columns: string[]; update?: string[]; doNothing?: boolean } | undefined

  into(table: string): this {
    this.table = table
    return this
  }

  values(input: Record<string, unknown> | Record<string, unknown>[]): this {
    this.rows.push(...(Array.isArray(input) ? input : [input]))
    return this
  }

  columns(...columns: string[]): this {
    this.explicitColumns = columns
    return this
  }

  returning(...columns: string[]): this {
    this._returning.push(...columns)
    return this
  }

  onConflict(columns: string[], options: { update?: string[]; doNothing?: boolean } = {}): this {
    this.conflict = { columns, ...options }
    return this
  }

  toQuery(dialect: SqlDialect = "postgres"): CompiledQuery {
    if (!this.table) throw new DbError({ code: "DB_QUERY_INVALID", category: "internal", message: "INSERT requires a table" })
    if (this.rows.length === 0) throw new DbError({ code: "DB_QUERY_INVALID", category: "internal", message: "INSERT requires at least one row" })
    const columns = this.explicitColumns ?? Object.keys(this.rows[0]!)
    for (const row of this.rows) {
      for (const column of columns) {
        if (!(column in row)) {
          throw new DbError({ code: "DB_QUERY_INVALID", category: "internal", message: `row is missing column "${column}"` })
        }
      }
    }
    const params: unknown[] = []
    const tuples = this.rows.map((row) => {
      const placeholders = columns.map((column) => {
        params.push(row[column])
        return "?"
      })
      return `(${placeholders.join(", ")})`
    })
    let text = `INSERT INTO ${quoteQualifiedIdent(this.table, dialect)} (${columns
      .map((column) => quoteQualifiedIdent(column, dialect))
      .join(", ")}) VALUES ${tuples.join(", ")}`
    if (this.conflict) {
      text += ` ON CONFLICT (${this.conflict.columns.map((column) => quoteQualifiedIdent(column, dialect)).join(", ")})`
      if (this.conflict.doNothing || !this.conflict.update?.length) text += " DO NOTHING"
      else
        text += ` DO UPDATE SET ${this.conflict.update
          .map((column) => `${quoteQualifiedIdent(column, dialect)} = excluded.${quoteQualifiedIdent(column, dialect)}`)
          .join(", ")}`
    }
    if (this._returning.length > 0) text += ` RETURNING ${this._returning.map((column) => quoteQualifiedIdent(column, dialect)).join(", ")}`
    return { text: formatPlaceholders(text, dialect), params }
  }
}

export class UpdateBuilder {
  private table: string | undefined
  private assignments: Record<string, unknown> = {}
  private wheres: Condition[] = []
  private _returning: string[] = []

  update(table: string): this {
    this.table = table
    return this
  }

  set(values: Record<string, unknown>): this {
    Object.assign(this.assignments, values)
    return this
  }

  where(condition: Condition): this {
    this.wheres.push(condition)
    return this
  }

  returning(...columns: string[]): this {
    this._returning.push(...columns)
    return this
  }

  toQuery(dialect: SqlDialect = "postgres"): CompiledQuery {
    if (!this.table) throw new DbError({ code: "DB_QUERY_INVALID", category: "internal", message: "UPDATE requires a table" })
    const columns = Object.keys(this.assignments)
    if (columns.length === 0) throw new DbError({ code: "DB_QUERY_INVALID", category: "internal", message: "UPDATE requires at least one assignment" })
    const params: unknown[] = []
    const sets = columns.map((column) => {
      params.push(this.assignments[column])
      return `${quoteQualifiedIdent(column, dialect)} = ?`
    })
    let text = `UPDATE ${quoteQualifiedIdent(this.table, dialect)} SET ${sets.join(", ")}`
    if (this.wheres.length > 0) {
      const where = renderConditions(this.wheres, { dialect }, "AND")
      text += ` WHERE ${where.text}`
      params.push(...where.params)
    }
    if (this._returning.length > 0) text += ` RETURNING ${this._returning.map((column) => quoteQualifiedIdent(column, dialect)).join(", ")}`
    return { text: formatPlaceholders(text, dialect), params }
  }
}

export class DeleteBuilder {
  private table: string | undefined
  private wheres: Condition[] = []
  private _returning: string[] = []

  from(table: string): this {
    this.table = table
    return this
  }

  where(condition: Condition): this {
    this.wheres.push(condition)
    return this
  }

  returning(...columns: string[]): this {
    this._returning.push(...columns)
    return this
  }

  toQuery(dialect: SqlDialect = "postgres"): CompiledQuery {
    if (!this.table) throw new DbError({ code: "DB_QUERY_INVALID", category: "internal", message: "DELETE requires a table" })
    const params: unknown[] = []
    let text = `DELETE FROM ${quoteQualifiedIdent(this.table, dialect)}`
    if (this.wheres.length > 0) {
      const where = renderConditions(this.wheres, { dialect }, "AND")
      text += ` WHERE ${where.text}`
      params.push(...where.params)
    }
    if (this._returning.length > 0) text += ` RETURNING ${this._returning.map((column) => quoteQualifiedIdent(column, dialect)).join(", ")}`
    return { text: formatPlaceholders(text, dialect), params }
  }
}

export function select(...columns: (string | SqlFragment)[]): SelectBuilder {
  const builder = new SelectBuilder()
  if (columns.length > 0) builder.select(...columns)
  return builder
}

export function from(table: string, alias?: string): SelectBuilder {
  return new SelectBuilder().from(table, alias)
}

export function insertInto(table: string): InsertBuilder {
  return new InsertBuilder().into(table)
}

export function updateTable(table: string): UpdateBuilder {
  return new UpdateBuilder().update(table)
}

export function deleteFrom(table: string): DeleteBuilder {
  return new DeleteBuilder().from(table)
}

function toFragment(value: string | SqlFragment): SqlFragment {
  return typeof value === "string" ? raw(value) : value
}

function renderTable(table: string | SqlFragment, alias: string | undefined, dialect: SqlDialect): SqlFragment {
  const suffix = alias ? ` AS ${quoteQualifiedIdent(alias, dialect)}` : ""
  if (isFragment(table)) return raw(`${table.text}${suffix}`, ...table.params)
  return raw(`${quoteQualifiedIdent(table, dialect)}${suffix}`)
}
