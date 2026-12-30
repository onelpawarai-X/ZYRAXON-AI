// Copyright (c) 2026 onelpawarai. All rights reserved.

import { InvalidArgumentError } from "./errors.ts"
import type { Column, Table } from "./schema.ts"

export type SqlValue = string | number | bigint | boolean | null | Uint8Array

export interface SQL {
  readonly queryChunks: ReadonlyArray<{ value?: string; param?: SqlValue; nested?: SQL }>
  /** Rendered SQL with `?` placeholders. */
  toQuery(): { sql: string; params: SqlValue[] }
}

class RawSQL implements SQL {
  constructor(readonly queryChunks: SQL["queryChunks"]) {}

  toQuery() {
    let text = ""
    const params: SqlValue[] = []
    for (const chunk of this.queryChunks) {
      if (chunk.value !== undefined) text += chunk.value
      if (chunk.nested) {
        const rendered = chunk.nested.toQuery()
        text += rendered.sql
        params.push(...rendered.params)
      }
      if (chunk.param !== undefined) {
        text += "?"
        params.push(chunk.param)
      }
    }
    return { sql: text, params }
  }

  as(alias: string): SQL {
    return new RawSQL([...this.queryChunks, { value: ` as ${quoteIdentifier(alias)}` }])
  }
}

export function isSQL(value: unknown): value is SQL {
  return Boolean(value && typeof value === "object" && "queryChunks" in value && typeof (value as SQL).toQuery === "function")
}

/** Tagged template that builds parameterised SQL. */
export function sql<T = unknown>(strings: TemplateStringsArray, ...values: Array<SQL | Column | SqlValue | Table | string[]>): SQL {
  const chunks: SQL["queryChunks"][number][] = []
  strings.forEach((text, index) => {
    if (text) chunks.push({ value: text })
    if (index >= values.length) return
    const value = values[index]
    if (isSQL(value)) chunks.push({ nested: value })
    else if (isColumn(value)) chunks.push({ nested: value.getSQL() })
    else if (isTable(value)) chunks.push({ value: quoteIdentifier(value.tableName) })
    else if (Array.isArray(value)) chunks.push({ value: value.map(quoteIdentifier).join(", ") })
    else if (value !== undefined) chunks.push({ param: value as SqlValue })
  })
  return new RawSQL(chunks)
}

export const raw = (text: string): SQL => new RawSQL([{ value: text }])

export function quoteIdentifier(name: string): string {
  if (name.includes('"')) throw new InvalidArgumentError(`identifier cannot contain quotes: ${name}`)
  return `"${name}"`
}

export function isColumn(value: unknown): value is Column<unknown> {
  return Boolean(value && typeof value === "object" && "name" in value && "getSQL" in value && "table" in value)
}

export function isTable(value: unknown): value is Table {
  return Boolean(value && typeof value === "object" && "columns" in value && "name" in value)
}

export const asc = (column: Column | SQL): SQL => new RawSQL([{ nested: toSQL(column) }, { value: " asc" }])
export const desc = (column: Column | SQL): SQL => new RawSQL([{ nested: toSQL(column) }, { value: " desc" }])

export function toSQL(value: SQL | Column | SqlValue): SQL {
  if (isSQL(value)) return value
  if (isColumn(value)) return value.getSQL()
  return new RawSQL([{ param: value as SqlValue }])
}

function binary(operator: string) {
  return (left: SQL | Column | SqlValue, right: SQL | Column | SqlValue | SqlValue[]): SQL => {
    if (Array.isArray(right)) throw new InvalidArgumentError(`use inArray() for list comparisons`)
    return new RawSQL([{ nested: toSQL(left as never) }, { value: ` ${operator} ` }, { nested: toSQL(right as never) }])
  }
}

export const eq = binary("=")
export const ne = binary("<>")
export const gt = binary(">")
export const gte = binary(">=")
export const lt = binary("<")
export const lte = binary("<=")

export const like = (left: Column | SQL, pattern: string): SQL =>
  new RawSQL([{ nested: toSQL(left) }, { value: " like " }, { param: pattern }])
export const notLike = (left: Column | SQL, pattern: string): SQL =>
  new RawSQL([{ nested: toSQL(left) }, { value: " not like " }, { param: pattern }])
export const ilike = (left: Column | SQL, pattern: string): SQL =>
  new RawSQL([{ nested: toSQL(left) }, { value: " like " }, { param: pattern }, { value: " collate nocase" }])

export const isNull = (column: Column | SQL): SQL => new RawSQL([{ nested: toSQL(column) }, { value: " is null" }])
export const isNotNull = (column: Column | SQL): SQL => new RawSQL([{ nested: toSQL(column) }, { value: " is not null" }])

export const between = (column: Column | SQL, lower: SqlValue, upper: SqlValue): SQL =>
  new RawSQL([{ nested: toSQL(column) }, { value: " between " }, { param: lower }, { value: " and " }, { param: upper }])

function valueList(values: ReadonlyArray<SqlValue>): SQL["queryChunks"][number][] {
  return values.flatMap((value, index) => [...(index ? [{ value: ", " }] : []), { param: value }])
}

export const inArray = (column: Column | SQL, values: ReadonlyArray<SqlValue>): SQL => {
  if (values.length === 0) return raw("0")
  return new RawSQL([{ nested: toSQL(column) }, { value: " in (" }, ...valueList(values), { value: ")" }])
}

export const notInArray = (column: Column | SQL, values: ReadonlyArray<SqlValue>): SQL => {
  if (values.length === 0) return raw("1")
  return new RawSQL([{ nested: toSQL(column) }, { value: " not in (" }, ...valueList(values), { value: ")" }])
}

export function and(...conditions: Array<SQL | undefined>): SQL | undefined {
  const filtered = conditions.filter((condition): condition is SQL => Boolean(condition))
  if (filtered.length === 0) return undefined
  if (filtered.length === 1) return filtered[0]
  return new RawSQL(filtered.flatMap((condition, index) => [{ value: index === 0 ? "(" : " and " }, { nested: condition }, ...(index === filtered.length - 1 ? [{ value: ")" }] : [])]))
}

export function or(...conditions: Array<SQL | undefined>): SQL | undefined {
  const filtered = conditions.filter((condition): condition is SQL => Boolean(condition))
  if (filtered.length === 0) return undefined
  if (filtered.length === 1) return filtered[0]
  return new RawSQL(filtered.flatMap((condition, index) => [{ value: index === 0 ? "(" : " or " }, { nested: condition }, ...(index === filtered.length - 1 ? [{ value: ")" }] : [])]))
}

export const not = (condition: SQL): SQL => new RawSQL([{ value: "not (" }, { nested: condition }, { value: ")" }])

export const exists = (query: SQL): SQL => new RawSQL([{ value: "exists (" }, { nested: query }, { value: ")" }])

export const count = (column?: Column | SQL): SQL =>
  new RawSQL([{ value: "count(" }, ...(column ? [{ nested: toSQL(column) }] : [{ value: "*" }]), { value: ")" }])

export const sum = (column: Column | SQL): SQL => new RawSQL([{ value: "sum(" }, { nested: toSQL(column) }, { value: ")" }])
export const avg = (column: Column | SQL): SQL => new RawSQL([{ value: "avg(" }, { nested: toSQL(column) }, { value: ")" }])
export const min = (column: Column | SQL): SQL => new RawSQL([{ value: "min(" }, { nested: toSQL(column) }, { value: ")" }])
export const max = (column: Column | SQL): SQL => new RawSQL([{ value: "max(" }, { nested: toSQL(column) }, { value: ")" }])
export const coalesce = (...values: Array<Column | SQL | SqlValue>): SQL =>
  new RawSQL([{ value: "coalesce(" }, ...values.flatMap((value, index) => [...(index ? [{ value: ", " }] : []), { nested: toSQL(value as never) }]), { value: ")" }])

export const lower = (value: Column | SQL): SQL => new RawSQL([{ value: "lower(" }, { nested: toSQL(value) }, { value: ")" }])
export const upper = (value: Column | SQL): SQL => new RawSQL([{ value: "upper(" }, { nested: toSQL(value) }, { value: ")" }])
export const length = (value: Column | SQL): SQL => new RawSQL([{ value: "length(" }, { nested: toSQL(value) }, { value: ")" }])
export const concat = (...values: Array<Column | SQL | string>): SQL =>
  new RawSQL([
    { value: "(" },
    ...values.flatMap((value, index) => [...(index ? [{ value: " || " }] : []), { nested: toSQL(value as never) }]),
    { value: ")" },
  ])

/** SQL with a client-side mapper for custom value decoding. */
export function mapWith<T>(value: SQL, decoder: (input: unknown) => T): SQL & { decoder: (input: unknown) => T } {
  return Object.assign(value, { decoder })
}

export { RawSQL }
