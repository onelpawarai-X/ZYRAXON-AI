// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError, Metrics, type DatabaseDriver, type DatabaseOptions, type DatabaseUrl, type ExecuteResult, type MetricsSnapshot, type QueryResult } from "@zyraxon-ai/own-db"
import { PlanetScaleConnection, connect, type PlanetScaleConfig } from "./client.ts"

export interface PlanetScaleOptions extends DatabaseOptions {
  host?: string
  username?: string
  password?: string
  fetch?: typeof fetch
  protocol?: "https" | "http"
  /** Ask the server for row arrays and cast them locally. */
  format?: "array" | "object"
}

function configFromUrl(url: DatabaseUrl, options: PlanetScaleOptions): PlanetScaleConfig {
  const host = options.host ?? url.host ?? "aws.connect.psdb.cloud"
  return {
    host,
    username: options.username ?? url.user,
    password: options.password ?? url.password,
    fetch: options.fetch,
    protocol: options.protocol ?? (url.params.protocol === "http" ? "http" : "https"),
    format: options.format,
    timeoutMs: options.statementTimeoutMs ?? options.connectTimeoutMs,
    retries: options.retries,
    retry: options.retry,
    cast: { bigIntAsString: options.bigIntAsString as boolean | undefined },
    metrics: options.metrics,
  }
}

/**
 * HTTP driver adapter. Every query is an independent request, so pooling is
 * unnecessary; concurrency is bounded by the runtime's fetch implementation.
 */
export function openPlanetScaleDriver(url: DatabaseUrl, options: PlanetScaleOptions = {}): DatabaseDriver {
  const metrics = options.metrics ?? new Metrics()
  const connection = connect({ ...configFromUrl(url, options), metrics })

  const run = async <T>(text: string, params: readonly unknown[]): Promise<QueryResult<T>> => {
    const result = await connection.execute<T>(text, params)
    return {
      rows: result.rows,
      fields: result.fields.map((field) => ({ name: field.name, dataType: field.type })),
      rowCount: result.rows.length,
      insertId: result.insertId ?? undefined,
      durationMs: result.time,
    }
  }

  const transaction = async <T>(fn: (tx: DatabaseDriver) => Promise<T>): Promise<T> => {
    return connection.transaction(async (tx) => {
      const txDriver: DatabaseDriver = {
        kind: "sql",
        name: "planetscale",
        dialect: "mysql",
        query: async <R = Record<string, unknown>>(text: string, params: readonly unknown[] = []) => {
          const result = await tx.execute<R>(text, params)
          return {
            rows: result.rows,
            fields: result.fields.map((field) => ({ name: field.name, dataType: field.type })),
            rowCount: result.rows.length,
            insertId: result.insertId ?? undefined,
            durationMs: result.time,
          }
        },
        execute: async (text: string, params: readonly unknown[] = []): Promise<ExecuteResult> => {
          const result = await tx.execute(text, params)
          return { rowCount: result.rowsAffected, insertId: result.insertId ?? undefined, durationMs: result.time }
        },
        transaction: async (inner) => inner(txDriver),
        metrics: (): MetricsSnapshot => metrics.snapshot(),
        close: async () => undefined,
      }
      return fn(txDriver)
    })
  }

  return {
    kind: "sql",
    name: "planetscale",
    dialect: "mysql",
    query: async <T = Record<string, unknown>>(text: string, params: readonly unknown[] = []): Promise<QueryResult<T>> => {
      try {
        return await run<T>(text, params)
      } catch (error) {
        throw DbError.from(error, { sql: text, driver: "planetscale" })
      }
    },
    execute: async (text: string, params: readonly unknown[] = []): Promise<ExecuteResult> => {
      const result = await run(text, params)
      return { rowCount: result.rows.length, insertId: result.insertId, durationMs: result.durationMs }
    },
    transaction,
    metrics: (): MetricsSnapshot => metrics.snapshot(),
    close: async () => undefined,
  }
}

export { PlanetScaleConnection, connect }
export type { PlanetScaleConfig }
