// Copyright (c) 2026 onelpawarai. All rights reserved.

/** Minimal SQLite driver contract shared by the Bun and Node adapters. */

import { createRequire } from "node:module"

export type SqlValue = string | number | bigint | boolean | null | Uint8Array

export interface SqliteStatement {
  readonly sql: string
  all<T = Record<string, unknown>>(params?: ReadonlyArray<SqlValue> | Record<string, SqlValue>): T[]
  get<T = Record<string, unknown>>(params?: ReadonlyArray<SqlValue> | Record<string, SqlValue>): T | undefined
  run(params?: ReadonlyArray<SqlValue> | Record<string, SqlValue>): { changes: number; lastInsertRowid: number | bigint }
  values<T = unknown[]>(params?: ReadonlyArray<SqlValue> | Record<string, SqlValue>): T[]
  columns?(): Array<{ name: string; type?: string }>
}

export interface SqliteAdapter {
  readonly name: string
  prepare(sql: string): SqliteStatement
  exec(sql: string): void
  close(): void
  transaction<T>(fn: () => T, options?: { immediate?: boolean }): T
}

export class SqliteError extends Error {
  readonly code: string
  readonly sql?: string
  readonly params?: unknown
  constructor(message: string, options: { code?: string; sql?: string; params?: unknown; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "SqliteError"
    this.code = options.code ?? "SQLITE_ERROR"
    this.sql = options.sql
    this.params = options.params
  }

  static isBusy(error: unknown): boolean {
    const message = (error as Error)?.message ?? ""
    return /SQLITE_BUSY|database is locked/i.test(message) || (error as { code?: string })?.code === "SQLITE_BUSY"
  }

  static isUniqueViolation(error: unknown): boolean {
    return /UNIQUE constraint failed/i.test((error as Error)?.message ?? "")
  }
}

/**
 * `require` is not defined in ESM modules, so native bindings are loaded through
 * a `createRequire` handle. That works on both Bun and Node, unlike a bare
 * `require` call or a static import of a runtime-specific specifier.
 */
const nativeRequire = createRequire(import.meta.url)

/** Loads `bun:sqlite` when running on Bun. */
export function loadBunSqlite(): { Database: new (path: string, options?: Record<string, unknown>) => unknown } | undefined {
  if (!(globalThis as { Bun?: unknown }).Bun) return undefined
  try {
    return nativeRequire("bun:sqlite") as never
  } catch {
    return undefined
  }
}

/** Loads `node:sqlite` (Node >= 22.5). */
export function loadNodeSqlite(): { DatabaseSync: new (path: string) => unknown } | undefined {
  try {
    return nativeRequire("node:sqlite") as never
  } catch {
    return undefined
  }
}
