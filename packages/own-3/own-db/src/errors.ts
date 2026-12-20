// Copyright (c) 2026 onelpawarai. All rights reserved.

export type DbErrorCategory =
  | "connection"
  | "auth"
  | "protocol"
  | "syntax"
  | "constraint"
  | "timeout"
  | "conflict"
  | "unsupported"
  | "internal"

export interface DbErrorInit {
  code: string
  category: DbErrorCategory
  message: string
  retryable?: boolean
  detail?: string
  hint?: string
  driver?: string
  sql?: string
  cause?: unknown
  details?: Record<string, unknown>
}

/** Every driver in the own persistence stack raises this error shape. */
export class DbError extends Error {
  readonly code: string
  readonly category: DbErrorCategory
  readonly retryable: boolean
  readonly detail?: string
  readonly hint?: string
  readonly driver?: string
  readonly sql?: string
  readonly details: Record<string, unknown>
  override readonly cause?: unknown

  constructor(init: DbErrorInit) {
    super(init.message)
    this.name = "DbError"
    this.code = init.code
    this.category = init.category
    this.retryable = init.retryable ?? RETRYABLE_CATEGORIES.has(init.category)
    this.detail = init.detail
    this.hint = init.hint
    this.driver = init.driver
    this.sql = init.sql
    this.details = init.details ?? {}
    this.cause = init.cause
  }

  static from(error: unknown, defaults: Partial<DbErrorInit> = {}): DbError {
    if (error instanceof DbError) return error
    const message = error instanceof Error ? error.message : String(error)
    return new DbError({
      code: defaults.code ?? "DB_UNKNOWN",
      category: defaults.category ?? "internal",
      message: defaults.message ?? message,
      cause: error,
      ...defaults,
    })
  }

  static unsupported(feature: string, driver?: string): DbError {
    return new DbError({
      code: "DB_UNSUPPORTED",
      category: "unsupported",
      message: `${feature} is not supported${driver ? ` by the ${driver} driver` : ""}`,
      driver,
    })
  }

  static timeout(operation: string, ms: number, driver?: string): DbError {
    return new DbError({
      code: "DB_TIMEOUT",
      category: "timeout",
      message: `${operation} timed out after ${ms}ms`,
      retryable: true,
      driver,
    })
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      category: this.category,
      message: this.message,
      retryable: this.retryable,
      detail: this.detail,
      hint: this.hint,
      driver: this.driver,
      sql: this.sql,
      details: this.details,
    }
  }
}

const RETRYABLE_CATEGORIES = new Set<DbErrorCategory>(["connection", "timeout", "conflict"])

export function isDbError(value: unknown): value is DbError {
  return value instanceof DbError
}

export function isRetryable(error: unknown): boolean {
  if (error instanceof DbError) return error.retryable
  const code = (error as { code?: unknown } | null)?.code
  if (typeof code === "string") {
    const classified = classifySqlState(code)
    if (classified) return classified.retryable
    if (/^(?:ECONN|EPIPE|ETIMEDOUT|ENET|EHOST|EAI_AGAIN|ESOCKET|PROTOCOL_CONNECTION_LOST)/i.test(code)) return true
  }
  const message = error instanceof Error ? error.message : String(error ?? "")
  return /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|EHOSTUNREACH|ENETUNREACH|socket hang up|connection (?:closed|terminated)/i.test(message)
}

export interface SqlStateClassification {
  category: DbErrorCategory
  retryable: boolean
}

/** Postgres SQLSTATE plus the MySQL client/server errno ranges we care about. */
export function classifySqlState(code: string): SqlStateClassification | undefined {
  const state = code.toUpperCase()
  if (/^23\d{3}$/.test(state)) return { category: "constraint", retryable: false }
  if (state === "40001" || state === "40P01") return { category: "conflict", retryable: true }
  if (state.startsWith("08")) return { category: "connection", retryable: true }
  if (state.startsWith("28")) return { category: "auth", retryable: false }
  if (state.startsWith("42")) return { category: "syntax", retryable: false }
  if (state === "57014") return { category: "timeout", retryable: true }
  if (state === "53300") return { category: "connection", retryable: true }
  if (state.startsWith("0A")) return { category: "unsupported", retryable: false }
  return undefined
}

const MYSQL_ERRNO: Record<number, SqlStateClassification> = {
  1040: { category: "connection", retryable: true },
  1045: { category: "auth", retryable: false },
  1062: { category: "constraint", retryable: false },
  1064: { category: "syntax", retryable: false },
  1146: { category: "syntax", retryable: false },
  1205: { category: "timeout", retryable: true },
  1213: { category: "conflict", retryable: true },
  2003: { category: "connection", retryable: true },
  2006: { category: "connection", retryable: true },
  2013: { category: "connection", retryable: true },
}

export function classifyMysqlError(errno: number, sqlState?: string): SqlStateClassification {
  const byState = sqlState ? classifySqlState(sqlState) : undefined
  return MYSQL_ERRNO[errno] ?? byState ?? { category: "internal", retryable: false }
}

export function errorCodeOf(error: unknown): string | undefined {
  if (error instanceof DbError) return error.code
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === "string" ? code : undefined
}
