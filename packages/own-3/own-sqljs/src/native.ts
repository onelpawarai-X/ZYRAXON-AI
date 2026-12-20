// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createRequire } from "node:module"
import { DbError } from "@zyraxon-ai/own-db"

export type NativeKind = "bun:sqlite" | "node:sqlite"

export interface NativeRunResult {
  changes: number | bigint
  lastInsertRowid: number | bigint
}

export interface NativeStatement {
  all(...params: unknown[]): unknown[]
  get(...params: unknown[]): unknown
  run(...params: unknown[]): NativeRunResult
  columnNames?(): string[]
  finalize?(): void
}

export interface NativeDatabase {
  readonly kind: NativeKind
  readonly path: string
  exec(sql: string): void
  prepare(sql: string): NativeStatement
  close(): void
  serialize?(): Uint8Array
  function?(name: string, fn: (...args: unknown[]) => unknown): void
  aggregate?(name: string, definition: { start: () => unknown; step: (state: unknown, ...args: unknown[]) => unknown; result: (state: unknown) => unknown }): void
}

export interface NativeFactory {
  readonly kind: NativeKind
  open(path: string): NativeDatabase
}

const require = createRequire(import.meta.url)
let cached: NativeFactory | undefined

/**
 * Loads the fastest available SQLite synchronously so `new Database()` keeps
 * sql.js semantics. `bun:sqlite` is preferred on Bun, `node:sqlite` otherwise.
 */
export function loadNativeSqlite(): NativeFactory {
  if (cached) return cached
  const runtime = globalThis as { Bun?: unknown }
  if (typeof runtime.Bun !== "undefined") {
    try {
      cached = openBun()
      return cached
    } catch (error) {
      void error
    }
  }
  try {
    cached = openNode()
    return cached
  } catch (error) {
    throw new DbError({
      code: "SQLJS_NO_NATIVE",
      category: "unsupported",
      message: "no native SQLite available: install Bun or run Node >= 22.5 with node:sqlite enabled",
      cause: error,
    })
  }
}

/** True when a native SQLite backend can be loaded in this runtime. */
export function isSqliteAvailable(): boolean {
  try {
    loadNativeSqlite()
    return true
  } catch {
    return false
  }
}

function openBun(): NativeFactory {
  const module = require("bun:sqlite") as {
    Database: new (path: string, options?: { create?: boolean; readwrite?: boolean }) => BunDatabase
  }
  const proto = module.Database.prototype as unknown as Record<string, unknown>
  if (typeof proto.prepare !== "function") {
    throw new DbError({ code: "SQLJS_BUN_UNSUPPORTED", category: "unsupported", message: "bun:sqlite build lacks the expected API" })
  }
  return {
    kind: "bun:sqlite",
    open(path) {
      return wrapBun(new module.Database(path, { create: true, readwrite: true }), path)
    },
  }
}

interface BunStatement {
  all(...params: unknown[]): unknown[]
  get(...params: unknown[]): unknown
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint }
  readonly columnNames: string[]
  finalize(): void
}

interface BunDatabase {
  exec(sql: string): void
  prepare(sql: string): BunStatement
  close(): void
  serialize(): Uint8Array
  function(name: string, fn: (...args: unknown[]) => unknown): void
  aggregate(name: string, definition: { start: () => unknown; step: (state: unknown, ...args: unknown[]) => unknown; result: (state: unknown) => unknown }): void
}

function wrapBun(database: BunDatabase, path: string): NativeDatabase {
  return {
    kind: "bun:sqlite",
    path,
    exec: (sql) => database.exec(sql),
    prepare(sql) {
      const statement = database.prepare(sql)
      return {
        all: (...params) => statement.all(...params),
        get: (...params) => statement.get(...params),
        run: (...params) => statement.run(...params),
        columnNames: () => {
          try {
            return [...statement.columnNames]
          } catch {
            return []
          }
        },
        finalize: () => statement.finalize(),
      }
    },
    close: () => database.close(),
    serialize: () => database.serialize(),
    function: (name, fn) => database.function(name, fn),
    aggregate: (name, definition) => database.aggregate(name, definition),
  }
}

function openNode(): NativeFactory {
  const module = require("node:sqlite") as {
    DatabaseSync: new (path: string) => NodeDatabase
  }
  return {
    kind: "node:sqlite",
    open(path) {
      return wrapNode(new module.DatabaseSync(path), path)
    },
  }
}

interface NodeStatement {
  all(...params: unknown[]): unknown[]
  get(...params: unknown[]): unknown
  run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint }
  columns(): { name: string; type?: string }[]
}

interface NodeDatabase {
  exec(sql: string): void
  prepare(sql: string): NodeStatement
  close(): void
  function?(name: string, fn: (...args: unknown[]) => unknown): void
}

function wrapNode(database: NodeDatabase, path: string): NativeDatabase {
  return {
    kind: "node:sqlite",
    path,
    exec: (sql) => database.exec(sql),
    prepare(sql) {
      const statement = database.prepare(sql)
      return {
        all: (...params) => statement.all(...params),
        get: (...params) => statement.get(...params),
        run: (...params) => statement.run(...params),
        columnNames: () => statement.columns().map((column) => column.name),
        finalize: () => undefined,
      }
    },
    close: () => database.close(),
    function: database.function ? (name, fn) => database.function!(name, fn) : undefined,
  }
}
