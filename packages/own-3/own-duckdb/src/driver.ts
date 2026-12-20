// Copyright (c) 2026 onelpawarai. All rights reserved.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { DbError, Metrics, type DatabaseDriver, type DatabaseOptions, type ExecuteResult, type MetricsSnapshot, type QueryResult } from "@zyraxon-ai/own-db"
import { DuckEngine, type QueryResultSet, type SqlValue } from "./engine.ts"

export interface DuckdbOptions extends DatabaseOptions {
  path?: string
  database?: string
}

export function openDuckdbDriver(options: DuckdbOptions = {}): DatabaseDriver {
  const metrics = options.metrics ?? new Metrics()
  const path = options.path ?? options.database ?? ":memory:"
  const persist = (engine: DuckEngine): void => {
    if (path === ":memory:") return
    mkdirSync(dirname(path), { recursive: true })
    const temporary = `${path}.${process.pid}.tmp`
    writeFileSync(temporary, engine.export())
    renameSync(temporary, path)
  }
  const engine = new DuckEngine({ metrics, onPersist: () => persist(engine) })
  if (path !== ":memory:" && existsSync(path)) engine.import(readFileSync(path, "utf8"))

  const toQueryResult = <T>(result: QueryResultSet | undefined, started: number): QueryResult<T> => {
    const fields = result?.fields ?? []
    const rows = (result?.rows ?? []).map((row) => {
      const object: Record<string, unknown> = {}
      fields.forEach((field, index) => {
        object[field.name] = row[index] ?? null
      })
      return object as T
    })
    return { rows, fields: fields.map((field) => ({ name: field.name, dataType: field.type })), rowCount: result?.rowCount ?? 0, durationMs: performance.now() - started }
  }

  const transaction = async <T>(fn: (tx: DatabaseDriver) => Promise<T>): Promise<T> => {
    engine.execute("BEGIN")
    const tx: DatabaseDriver = {
      kind: "sql",
      name: "duckdb",
      dialect: "duckdb",
      query: async <R = Record<string, unknown>>(text: string, params: readonly SqlValue[] = []) => {
        const started = performance.now()
        const results = engine.execute(text, params)
        return toQueryResult<R>(results[results.length - 1], started)
      },
      execute: async (text: string, params: readonly SqlValue[] = []): Promise<ExecuteResult> => {
        const started = performance.now()
        const results = engine.execute(text, params)
        return { rowCount: results[results.length - 1]?.rowCount ?? 0, durationMs: performance.now() - started }
      },
      transaction: (inner) => transaction(inner),
      metrics: (): MetricsSnapshot => metrics.snapshot(),
      close: async () => undefined,
    }
    try {
      const result = await fn(tx)
      engine.execute("COMMIT")
      metrics.increment("duckdb.commits")
      return result
    } catch (error) {
      try {
        engine.execute("ROLLBACK")
      } catch {
        void error
      }
      metrics.increment("duckdb.rollbacks")
      throw error
    }
  }

  return {
    kind: "sql",
    name: "duckdb",
    dialect: "duckdb",
    query: async <T = Record<string, unknown>>(text: string, params: readonly SqlValue[] = []): Promise<QueryResult<T>> => {
      const started = performance.now()
      try {
        const results = engine.execute(text, params)
        metrics.increment("duckdb.queries")
        metrics.observe("duckdb.queryMs", performance.now() - started)
        return toQueryResult<T>(results[results.length - 1], started)
      } catch (error) {
        metrics.increment("duckdb.errors")
        throw DbError.from(error, { sql: text, driver: "duckdb" })
      }
    },
    execute: async (text: string, params: readonly SqlValue[] = []): Promise<ExecuteResult> => {
      const started = performance.now()
      const results = engine.execute(text, params)
      const last = results[results.length - 1]
      return { rowCount: last?.rowCount ?? 0, durationMs: performance.now() - started }
    },
    transaction,
    metrics: (): MetricsSnapshot => metrics.snapshot(),
    close: async () => {
      persist(engine)
    },
  }
}
