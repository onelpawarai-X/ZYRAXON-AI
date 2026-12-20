// Copyright (c) 2026 onelpawarai. All rights reserved.

export type SqlDialect = "postgres" | "mysql" | "sqlite" | "duckdb"

/** SQL dialects plus the non-SQL key/value dialect. */
export type DriverDialect = SqlDialect | "kv"

export interface SplitOptions {
  /** MySQL treats `\` as an escape inside string literals. Defaults to true. */
  backslashEscapes?: boolean
}

/**
 * Splits a script into individual statements. Understands single/double quoted
 * literals, backtick identifiers, dollar-quoted bodies (`$tag$…$tag$`), line
 * comments and nested block comments, so `exec()` can run migration scripts.
 */
export function splitStatements(script: string, options: SplitOptions = {}): string[] {
  const backslashEscapes = options.backslashEscapes ?? true
  const statements: string[] = []
  let current = ""
  let index = 0
  let blockDepth = 0

  while (index < script.length) {
    const char = script[index]!
    const next = script[index + 1]

    if (blockDepth > 0) {
      current += char
      if (char === "/" && next === "*") {
        blockDepth += 1
        current += next!
        index += 2
        continue
      }
      if (char === "*" && next === "/") {
        blockDepth -= 1
        current += next!
        index += 2
        continue
      }
      index += 1
      continue
    }

    if (char === "-" && next === "-") {
      const end = script.indexOf("\n", index)
      const stop = end === -1 ? script.length : end
      current += script.slice(index, stop)
      index = stop
      continue
    }

    if (char === "/" && next === "*") {
      blockDepth = 1
      current += "/*"
      index += 2
      continue
    }

    if (char === "'" || char === '"' || char === "`") {
      const quote = char
      current += char
      index += 1
      while (index < script.length) {
        const inner = script[index]!
        if (backslashEscapes && inner === "\\" && quote === "'") {
          current += inner + (script[index + 1] ?? "")
          index += 2
          continue
        }
        current += inner
        index += 1
        if (inner === quote) {
          if (script[index] === quote) {
            current += quote
            index += 1
            continue
          }
          break
        }
      }
      continue
    }

    if (char === "$") {
      const tag = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(script.slice(index))
      if (tag) {
        const marker = tag[0]
        const end = script.indexOf(marker, index + marker.length)
        const stop = end === -1 ? script.length : end + marker.length
        current += script.slice(index, stop)
        index = stop
        continue
      }
    }

    if (char === ";") {
      const trimmed = stripLeadingNoise(current)
      if (trimmed.trim().length > 0) statements.push(trimmed.trim())
      current = ""
      index += 1
      continue
    }

    current += char
    index += 1
  }

  const tail = stripLeadingNoise(current).trim()
  if (tail.length > 0) statements.push(tail)
  return statements
}

function stripLeadingNoise(text: string): string {
  let index = 0
  while (index < text.length) {
    const whitespace = /^\s+/.exec(text.slice(index))
    if (whitespace) {
      index += whitespace[0].length
      continue
    }
    if (text.startsWith("--", index)) {
      const newline = text.indexOf("\n", index)
      index = newline === -1 ? text.length : newline + 1
      continue
    }
    if (text.startsWith("/*", index)) {
      let depth = 0
      let cursor = index
      while (cursor < text.length) {
        if (text.startsWith("/*", cursor)) {
          depth += 1
          cursor += 2
          continue
        }
        if (text.startsWith("*/", cursor)) {
          depth -= 1
          cursor += 2
          if (depth === 0) break
          continue
        }
        cursor += 1
      }
      index = cursor
      continue
    }
    break
  }
  return text.slice(index)
}

/**
 * Rewrites positional `?` placeholders into `$1…$n` for Postgres/DuckDB while
 * leaving quoted strings, identifiers and comments untouched.
 */
export function formatPlaceholders(sql: string, dialect: SqlDialect, startIndex = 1): string {
  if (dialect === "mysql" || dialect === "sqlite") return sql
  let result = ""
  let index = 0
  let position = startIndex
  while (index < sql.length) {
    const char = sql[index]!
    const next = sql[index + 1]
    if (char === "-" && next === "-") {
      const end = sql.indexOf("\n", index)
      const stop = end === -1 ? sql.length : end
      result += sql.slice(index, stop)
      index = stop
      continue
    }
    if (char === "/" && next === "*") {
      const end = sql.indexOf("*/", index + 2)
      const stop = end === -1 ? sql.length : end + 2
      result += sql.slice(index, stop)
      index = stop
      continue
    }
    if (char === "'" || char === '"' || char === "`") {
      const quote = char
      result += char
      index += 1
      while (index < sql.length) {
        const inner = sql[index]!
        result += inner
        index += 1
        if (inner === quote) {
          if (sql[index] === quote) {
            result += quote
            index += 1
            continue
          }
          break
        }
      }
      continue
    }
    if (char === "$") {
      const tag = /^\$[A-Za-z_][A-Za-z0-9_]*\$|^\$\$/.exec(sql.slice(index))
      if (tag) {
        const marker = tag[0]
        const end = sql.indexOf(marker, index + marker.length)
        const stop = end === -1 ? sql.length : end + marker.length
        result += sql.slice(index, stop)
        index = stop
        continue
      }
    }
    if (char === "?") {
      result += `$${position++}`
      index += 1
      continue
    }
    result += char
    index += 1
  }
  return result
}

/** Converts `:name`/`@name` named placeholders into positional ones. */
export function namedToPositional(sql: string, params: Record<string, unknown>): { text: string; values: unknown[] } {
  const values: unknown[] = []
  const seen = new Map<string, number>()
  let text = ""
  let index = 0
  while (index < sql.length) {
    const char = sql[index]!
    if (char === ":" && /[A-Za-z_]/.test(sql[index + 1] ?? "")) {
      const match = /^:([A-Za-z_][A-Za-z0-9_]*)/.exec(sql.slice(index))!
      const name = match[1]!
      if (!(name in params)) throw new Error(`missing named parameter :${name}`)
      if (!seen.has(name)) {
        values.push(params[name])
        seen.set(name, values.length)
      }
      text += `?`
      index += match[0].length
      continue
    }
    if (char === "'" || char === '"') {
      const quote = char
      text += char
      index += 1
      while (index < sql.length) {
        const inner = sql[index]!
        text += inner
        index += 1
        if (inner === quote) break
      }
      continue
    }
    text += char
    index += 1
  }
  return { text, values }
}

export function quoteIdent(name: string, dialect: DriverDialect): string {
  if (dialect === "mysql") return `\`${name.replace(/`/g, "``")}\``
  return `"${name.replace(/"/g, '""')}"`
}

export function quoteQualifiedIdent(name: string, dialect: DriverDialect): string {
  return name
    .split(".")
    .map((part) => (part === "*" ? "*" : quoteIdent(part, dialect)))
    .join(".")
}

export function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

export interface FieldLike {
  name: string
  [key: string]: unknown
}

export function rowsToObjects<T extends Record<string, unknown> = Record<string, unknown>>(
  fields: readonly FieldLike[],
  rows: readonly unknown[][],
): T[] {
  return rows.map((row) => {
    const object: Record<string, unknown> = {}
    fields.forEach((field, index) => {
      object[field.name] = row[index]
    })
    return object as T
  })
}

export function buildInClause(count: number, dialect: SqlDialect, startIndex = 1): string {
  if (count <= 0) return dialect === "postgres" || dialect === "duckdb" ? "(NULL)" : "(NULL)"
  if (dialect === "postgres" || dialect === "duckdb") {
    return `(${Array.from({ length: count }, (_, offset) => `$${startIndex + offset}`).join(", ")})`
  }
  return `(${Array.from({ length: count }, () => "?").join(", ")})`
}

export function normalizeParam(value: unknown, dialect: SqlDialect): unknown {
  if (value === undefined) return null
  if (value === null) return null
  if (value instanceof Date) {
    if (dialect === "sqlite" || dialect === "mysql") return value.toISOString().slice(0, 23).replace("T", " ")
    return value.toISOString()
  }
  if (typeof value === "bigint") {
    if (dialect === "sqlite") return value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(value) : value.toString()
    return value.toString()
  }
  if (typeof value === "boolean") return dialect === "sqlite" || dialect === "mysql" ? (value ? 1 : 0) : value
  if (typeof value === "object" && !(value instanceof Uint8Array) && !(value instanceof ArrayBuffer)) {
    return JSON.stringify(value)
  }
  return value
}

export function normalizeParams(params: readonly unknown[] | undefined, dialect: SqlDialect): unknown[] {
  return (params ?? []).map((value) => normalizeParam(value, dialect))
}

/** Counts `?`/`$n` placeholders outside strings/comments. */
export function countPlaceholders(sql: string): number {
  let count = 0
  let index = 0
  let max = 0
  while (index < sql.length) {
    const char = sql[index]!
    if (char === "-" && sql[index + 1] === "-") {
      const end = sql.indexOf("\n", index)
      index = end === -1 ? sql.length : end
      continue
    }
    if (char === "/" && sql[index + 1] === "*") {
      const end = sql.indexOf("*/", index + 2)
      index = end === -1 ? sql.length : end + 2
      continue
    }
    if (char === "'" || char === '"') {
      const quote = char
      index += 1
      while (index < sql.length) {
        if (sql[index] === quote) {
          index += 1
          break
        }
        index += 1
      }
      continue
    }
    if (char === "?") count += 1
    if (char === "$") {
      const match = /^\$(\d+)/.exec(sql.slice(index))
      if (match) {
        max = Math.max(max, Number(match[1]))
        index += match[0].length
        continue
      }
    }
    index += 1
  }
  return Math.max(count, max)
}

export function escapeLike(value: string, escape = "\\"): string {
  return value.replace(/[\\%_]/g, (match) => `${escape}${match}`)
}
