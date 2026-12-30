// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Database, Statement, isSqliteAvailable, loadNativeSqlite, openSqliteDriver, sqliteDriverFromDatabase } from "../src/index.ts"

describe("native backend", () => {
  test("reports an available backend", () => {
    expect(isSqliteAvailable()).toBe(true)
    expect(["bun:sqlite", "node:sqlite"]).toContain(loadNativeSqlite().kind)
  })
})

describe("sql.js compatible Database", () => {
  test("run/prepare/step/get/getAsObject", () => {
    const db = new Database()
    db.run("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, active INTEGER)")
    db.run("INSERT INTO users (email, active) VALUES (?, ?)", ["a@b.c", 1])
    db.run("INSERT INTO users (email, active) VALUES (:email, :active)", { email: "d@e.f", active: 0 })

    const statement = db.prepare("SELECT id, email FROM users ORDER BY id")
    expect(statement.getColumnNames()).toEqual(["id", "email"])
    expect(statement.step()).toBe(true)
    expect(statement.get()).toEqual([1, "a@b.c"])
    expect(statement.getAsObject()).toEqual({ id: 1, email: "a@b.c" })
    expect(statement.step()).toBe(true)
    expect(statement.getAsObject()).toEqual({ id: 2, email: "d@e.f" })
    expect(statement.step()).toBe(false)
    statement.reset()
    expect(statement.step()).toBe(true)
    statement.free()
    expect(() => statement.step()).toThrow(/freed/)
    db.close()
  })

  test("exec returns columns and values for every result set", () => {
    const db = new Database()
    const results = db.exec(`
      CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT);
      INSERT INTO t (name) VALUES ('x'), ('y');
      SELECT * FROM t ORDER BY id;
      SELECT COUNT(*) AS total FROM t;
    `)
    expect(results).toHaveLength(2)
    expect(results[0]).toEqual({ columns: ["id", "name"], values: [[1, "x"], [2, "y"]] })
    expect(results[1]).toEqual({ columns: ["total"], values: [[2]] })
    db.close()
  })

  test("getRowsModified and named parameter errors", () => {
    const db = new Database()
    db.run("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)")
    db.run("INSERT INTO t (v) VALUES (?), (?)", ["a", "b"])
    expect(db.getRowsModified()).toBe(2)
    expect(() => db.run("INSERT INTO t (v) VALUES (:missing)", {})).toThrow(/missing named parameter/)
    db.close()
  })

  test("exports bytes that can be reopened", () => {
    const db = new Database()
    db.run("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)")
    db.run("INSERT INTO t (v) VALUES ('persisted')")
    const bytes = db.export()
    expect(bytes.byteLength).toBeGreaterThan(0)
    const reopened = new Database(bytes)
    expect(reopened.exec("SELECT v FROM t")).toEqual([{ columns: ["v"], values: [["persisted"]] }])
    reopened.close()
    db.close()
  })

  test("supports file-backed databases and exportToFile", () => {
    const directory = mkdtempSync(join(tmpdir(), "own-sqljs-test-"))
    const path = join(directory, "app.db")
    try {
      const db = Database.fromFile(path)
      db.run("CREATE TABLE t (id INTEGER PRIMARY KEY)")
      db.run("INSERT INTO t DEFAULT VALUES")
      const exported = join(directory, "copy.db")
      db.exportToFile(exported)
      db.close()
      const copy = Database.fromFile(exported)
      expect(copy.exec("SELECT COUNT(*) FROM t")[0]!.values).toEqual([[1]])
      copy.close()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test("transactions and savepoints roll back", () => {
    const db = new Database()
    db.run("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)")
    db.transaction(() => {
      db.run("INSERT INTO t (v) VALUES ('kept')")
      expect(() =>
        db.savepoint("nested", () => {
          db.run("INSERT INTO t (v) VALUES ('discarded')")
          throw new Error("rollback")
        }),
      ).toThrow("rollback")
    })
    expect(db.exec("SELECT v FROM t")).toEqual([{ columns: ["v"], values: [["kept"]] }])
    expect(() =>
      db.transaction(() => {
        db.run("INSERT INTO t (v) VALUES ('gone')")
        throw new Error("abort")
      }),
    ).toThrow("abort")
    expect(db.exec("SELECT COUNT(*) FROM t")[0]!.values).toEqual([[1]])
    db.close()
  })

  test("registers custom SQL functions", () => {
    const db = new Database()
    db.create_function("shout", (value: unknown) => String(value).toUpperCase())
    expect(db.exec("SELECT shout('hi') AS s")).toEqual([{ columns: ["s"], values: [["HI"]] }])
    db.close()
  })

  test("each() iterates rows", () => {
    const db = new Database()
    db.run("CREATE TABLE t (id INTEGER PRIMARY KEY)")
    db.run("INSERT INTO t DEFAULT VALUES")
    const seen: Record<string, unknown>[] = []
    db.each("SELECT id FROM t", undefined, (row) => void seen.push(row))
    expect(seen).toEqual([{ id: 1 }])
    db.close()
  })

  test("maps constraint errors to structured codes", () => {
    const db = new Database()
    db.run("CREATE TABLE t (id INTEGER PRIMARY KEY, email TEXT UNIQUE)")
    db.run("INSERT INTO t (email) VALUES ('a')")
    let error: unknown
    try {
      db.run("INSERT INTO t (email) VALUES ('a')")
    } catch (caught) {
      error = caught
    }
    expect((error as { code?: string }).code).toBe("SQLJS_UNIQUE")
    expect((error as { category?: string }).category).toBe("constraint")
    db.close()
  })

  test("refuses to run after close", () => {
    const db = new Database()
    db.close()
    expect(() => db.run("SELECT 1")).toThrow(/closed/)
  })
})

describe("driver adapter", () => {
  test("queries and executes with typed results", async () => {
    const driver = openSqliteDriver({ path: ":memory:" })
    await driver.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL)")
    const inserted = await driver.execute("INSERT INTO users (email) VALUES (?)", ["a@b.c"])
    expect(inserted.rowCount).toBe(1)
    expect(inserted.insertId).toBe(1)
    const result = await driver.query<{ id: number; email: string }>("SELECT * FROM users")
    expect(result.rows).toEqual([{ id: 1, email: "a@b.c" }])
    expect(result.fields).toEqual([{ name: "id" }, { name: "email" }])
    expect(driver.metrics().counters["sqlite.queries"]).toBe(1)
    await driver.close()
  })

  test("supports nested transactions through savepoints", async () => {
    const driver = openSqliteDriver({ path: ":memory:" })
    await driver.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)")
    await driver.transaction(async (tx) => {
      await tx.execute("INSERT INTO t (v) VALUES ('outer')")
      await tx.transaction(async (nested) => {
        await nested.execute("INSERT INTO t (v) VALUES ('inner')")
      })
      await expect(
        tx.transaction(async (nested) => {
          await nested.execute("INSERT INTO t (v) VALUES ('discarded')")
          throw new Error("nope")
        }),
      ).rejects.toThrow("nope")
    })
    const rows = await driver.query<{ v: string }>("SELECT v FROM t ORDER BY id")
    expect(rows.rows.map((row) => row.v)).toEqual(["outer", "inner"])
    await driver.close()
  })

  test("rolls the whole transaction back on failure", async () => {
    const driver = openSqliteDriver({ path: ":memory:" })
    await driver.execute("CREATE TABLE t (id INTEGER PRIMARY KEY)")
    await expect(
      driver.transaction(async (tx) => {
        await tx.execute("INSERT INTO t DEFAULT VALUES")
        throw new Error("rollback")
      }),
    ).rejects.toThrow("rollback")
    expect((await driver.query("SELECT * FROM t")).rowCount).toBe(0)
    await driver.close()
  })

  test("pools connections for file databases", async () => {
    const directory = mkdtempSync(join(tmpdir(), "own-sqljs-pool-"))
    const path = join(directory, "pool.db")
    try {
      const driver = openSqliteDriver({ path, poolSize: 3 })
      await driver.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)")
      await Promise.all(
        Array.from({ length: 12 }, (_, index) => driver.execute("INSERT INTO t (v) VALUES (?)", [`v${index}`])),
      )
      const count = await driver.query<{ total: number }>("SELECT COUNT(*) AS total FROM t")
      expect(Number(count.rows[0]!.total)).toBe(12)
      await driver.close()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  test("reuses prepared statements", async () => {
    const driver = openSqliteDriver({ path: ":memory:" })
    await driver.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)")
    for (let index = 0; index < 5; index += 1) await driver.execute("INSERT INTO t (v) VALUES (?)", [`v${index}`])
    const first = await driver.query<{ v: string }>("SELECT v FROM t WHERE id = ?", [3])
    const second = await driver.query<{ v: string }>("SELECT v FROM t WHERE id = ?", [4])
    expect(first.rows).toEqual([{ v: "v2" }])
    expect(second.rows).toEqual([{ v: "v3" }])
    await driver.close()
  })

  test("wraps an existing handle", async () => {
    const db = new Database()
    db.run("CREATE TABLE t (id INTEGER PRIMARY KEY)")
    db.run("INSERT INTO t DEFAULT VALUES")
    const driver = sqliteDriverFromDatabase(db)
    expect((await driver.query("SELECT COUNT(*) AS total FROM t")).rows).toEqual([{ total: 1 }])
    await driver.close()
    db.close()
  })

  test("statement objects expose sql", () => {
    const db = new Database()
    const statement = db.prepare("SELECT 1")
    expect(statement).toBeInstanceOf(Statement)
    expect(statement.getNormalizedSQL()).toBe("SELECT 1")
    statement.free()
    db.close()
  })
})
