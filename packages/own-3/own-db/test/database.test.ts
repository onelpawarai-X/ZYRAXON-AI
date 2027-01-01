// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { Database, DriverRegistry, createDatabase, drivers, parseDatabaseUrl, type DatabaseDriver } from "../src/index.ts"
import { openSqliteDriver } from "@zyraxon-ai/own-sqljs"

describe("DriverRegistry", () => {
  test("registers every own driver", () => {
    expect(drivers.list()).toEqual(["duckdb", "mysql", "planetscale", "postgres", "redis", "sqlite", "upstash"])
  })

  test("opens sqlite through a URL and runs queries", async () => {
    const db = await createDatabase(":memory:")
    expect(db.dialect).toBe("sqlite")
    await db.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL)")
    const inserted = await db.execute("INSERT INTO users (email) VALUES (?)", ["a@b.c"])
    expect(inserted.rowCount).toBe(1)
    const result = await db.query<{ id: number; email: string }>("SELECT * FROM users")
    expect(result.rows).toEqual([{ id: 1, email: "a@b.c" }])
    expect(result.fields.map((field) => field.name)).toEqual(["id", "email"])
    expect((await db.healthCheck()).ok).toBe(true)
    await db.close()
  })

  test("supports custom factories", async () => {
    const registry = new DriverRegistry()
    const fake: DatabaseDriver = {
      kind: "sql",
      name: "fake",
      dialect: "postgres",
      query: async <T = Record<string, unknown>>() => ({ rows: [{ ok: true }] as T[], fields: [], rowCount: 1, durationMs: 0 }),
      execute: async () => ({ rowCount: 0, durationMs: 0 }),
      transaction: async (fn) => fn(fake),
      metrics: () => ({ counters: {}, gauges: {}, histograms: {} }),
      close: async () => undefined,
    }
    registry.register("postgres", () => fake)
    const db = await registry.open("postgres://localhost/app")
    expect(db.name).toBe("fake")
    expect((await db.query("SELECT 1")).rows).toEqual([{ ok: true }])
  })

  test("reports a helpful error for missing drivers", async () => {
    const registry = new DriverRegistry()
    await expect(registry.open("postgres://localhost/app")).rejects.toThrow(/no driver registered/)
  })

  test("accepts pre-parsed URLs", async () => {
    const db = await drivers.open(parseDatabaseUrl(":memory:"))
    expect(db.dialect).toBe("sqlite")
    await db.close()
  })
})

describe("Database", () => {
  test("caches reads and invalidates on writes", async () => {
    const driver = openSqliteDriver({ path: ":memory:" })
    const db = new Database(driver, { cache: true, cacheTtlMs: 5_000 })
    await db.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, value TEXT)")
    await db.execute("INSERT INTO t (value) VALUES ('a')")
    const first = await db.queryCached<{ value: string }>("SELECT value FROM t")
    const second = await db.queryCached<{ value: string }>("SELECT value FROM t")
    expect(first.rows).toEqual([{ value: "a" }])
    expect(second.cached).toBe(true)
    expect(db.cacheStats()?.hits).toBeGreaterThan(0)
    await db.execute("INSERT INTO t (value) VALUES ('b')")
    const third = await db.queryCached<{ value: string }>("SELECT value FROM t")
    expect(third.rows).toHaveLength(2)
    await db.close()
  })

  test("wraps transactions and rolls back on error", async () => {
    const db = await createDatabase(":memory:")
    await db.execute("CREATE TABLE accounts (id INTEGER PRIMARY KEY, balance INTEGER NOT NULL)")
    await db.execute("INSERT INTO accounts (id, balance) VALUES (1, 100), (2, 50)")
    await db.transaction(async (tx) => {
      await tx.execute("UPDATE accounts SET balance = balance - 25 WHERE id = 1")
      await tx.execute("UPDATE accounts SET balance = balance + 25 WHERE id = 2")
    })
    const balances = await db.query<{ id: number; balance: number }>("SELECT id, balance FROM accounts ORDER BY id")
    expect(balances.rows).toEqual([
      { id: 1, balance: 75 },
      { id: 2, balance: 75 },
    ])
    await expect(
      db.transaction(async (tx) => {
        await tx.execute("UPDATE accounts SET balance = 0 WHERE id = 1")
        throw new Error("rollback please")
      }),
    ).rejects.toThrow("rollback please")
    expect((await db.query<{ balance: number }>("SELECT balance FROM accounts WHERE id = 1")).rows[0]!.balance).toBe(75)
    await db.close()
  })

  test("nests savepoints inside transactions", async () => {
    const db = await createDatabase(":memory:")
    await db.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, value TEXT)")
    await db.transaction(async (tx) => {
      await tx.execute("INSERT INTO t (value) VALUES ('outer')")
      await expect(
        tx.transaction(async (nested) => {
          await nested.execute("INSERT INTO t (value) VALUES ('inner')")
          throw new Error("nested failure")
        }),
      ).rejects.toThrow("nested failure")
    })
    expect((await db.query<{ value: string }>("SELECT value FROM t")).rows).toEqual([{ value: "outer" }])
    await db.close()
  })

  test("retries retryable failures", async () => {
    let attempts = 0
    const flaky: DatabaseDriver = {
      kind: "sql",
      name: "flaky",
      dialect: "sqlite",
      query: async () => {
        attempts += 1
        if (attempts < 2) throw Object.assign(new Error("ECONNRESET"), { code: "ECONNRESET" })
        return { rows: [], fields: [], rowCount: 0, durationMs: 0 }
      },
      execute: async () => ({ rowCount: 0, durationMs: 0 }),
      transaction: async (fn) => fn(flaky),
      metrics: () => ({ counters: {}, gauges: {}, histograms: {} }),
      close: async () => undefined,
    }
    const retrying = new Database(flaky, { retries: 3, retry: { minDelayMs: 1, maxDelayMs: 2 } })
    await retrying.query("SELECT 1")
    expect(attempts).toBe(2)
    await retrying.close()
  })

  test("exposes metrics and refuses work after close", async () => {
    const db = await createDatabase(":memory:")
    await db.execute("CREATE TABLE t (id INTEGER PRIMARY KEY)")
    await db.query("SELECT * FROM t")
    const snapshot = db.metricsSnapshot()
    expect(snapshot.counters["db.queries"]).toBe(1)
    expect(snapshot.histograms["db.queryMs"]?.count).toBe(1)
    await db.close()
    await expect(db.query("SELECT 1")).rejects.toThrow(/closed/)
  })

  test("supports key/value drivers through command()", async () => {
    const store = new Map<string, string>()
    const kv: DatabaseDriver = {
      kind: "kv",
      name: "kv",
      dialect: "sqlite",
      query: async () => ({ rows: [], fields: [], rowCount: 0, durationMs: 0 }),
      execute: async () => ({ rowCount: 0, durationMs: 0 }),
      transaction: async (fn) => fn(kv),
      command: async (name, args = []) => {
        if (name === "GET") return store.get(String(args[0])) ?? null
        if (name === "SET") {
          store.set(String(args[0]), String(args[1]))
          return "OK"
        }
        if (name === "PING") return "PONG"
        return null
      },
      metrics: () => ({ counters: {}, gauges: {}, histograms: {} }),
      close: async () => undefined,
    }
    const db = new Database(kv)
    expect(await db.command<string>("SET", ["k", "v"])).toBe("OK")
    expect(await db.command<string>("GET", ["k"])).toBe("v")
    expect((await db.healthCheck()).ok).toBe(true)
    expect(await db.command<string | null>("GET", ["missing"])).toBeNull()
    const sql = await createDatabase(":memory:")
    await expect(sql.command("GET", ["k"])).rejects.toThrow(/not supported/)
    await sql.close()
  })

  test("migrates through the unified handle", async () => {
    const db = await createDatabase(":memory:")
    const applied = await db.migrator([
      { id: "001", up: "CREATE TABLE a (id INTEGER PRIMARY KEY); CREATE TABLE b (id INTEGER PRIMARY KEY)" },
    ]).up()
    expect(applied).toHaveLength(1)
    const tables = await db.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    expect(tables.rows.map((row) => row.name)).toEqual(expect.arrayContaining(["a", "b", "_zyraxon_migrations"]))
    await db.close()
  })
})
