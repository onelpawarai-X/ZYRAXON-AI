// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DbError } from "@zyraxon-ai/own-db"
import { DuckDBInstance, DuckEngine, openDuckdbDriver, type SqlValue } from "../src/index.ts"

function setup(): DuckEngine {
  const engine = new DuckEngine()
  engine.execute(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY,
      email VARCHAR NOT NULL UNIQUE,
      name VARCHAR,
      score DOUBLE DEFAULT 0,
      active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMP
    );
    CREATE TABLE events (id INTEGER PRIMARY KEY, user_id INTEGER, kind VARCHAR, amount DOUBLE);
  `)
  return engine
}

describe("ddl and dml", () => {
  test("creates tables and inserts rows with defaults and generated keys", () => {
    const engine = setup()
    const inserted = engine.execute("INSERT INTO users (email, name, created_at) VALUES (?, ?, ?)", ["a@b.c", "Ada", "2026-01-02T03:04:05Z"])
    expect(inserted[0]!.rowCount).toBe(1)
    engine.execute("INSERT INTO users (email) VALUES ('d@e.f'), ('g@h.i')")
    const rows = engine.execute("SELECT id, email, name, score, active FROM users ORDER BY id")[0]!
    expect(rows.rowCount).toBe(3)
    expect(rows.rows).toEqual([
      [1, "a@b.c", "Ada", 0, true],
      [2, "d@e.f", null, 0, true],
      [3, "g@h.i", null, 0, true],
    ])
    expect(rows.fields.map((field) => field.name)).toEqual(["id", "email", "name", "score", "active"])
    expect(rows.fields.map((field) => field.type)).toEqual(["INTEGER", "VARCHAR", "VARCHAR", "DOUBLE", "BOOLEAN"])
  })

  test("enforces primary keys, not-null and unique constraints", () => {
    const engine = setup()
    engine.execute("INSERT INTO users (id, email) VALUES (1, 'a@b.c')")
    expect(() => engine.execute("INSERT INTO users (id, email) VALUES (1, 'x@y.z')")).toThrow(/duplicate primary key/)
    expect(() => engine.execute("INSERT INTO users (email) VALUES (NULL)")).toThrow(/cannot be null/)
    const duplicateEmail = engine.execute("INSERT INTO users (email) VALUES ('a@b.c')").length
    expect(duplicateEmail).toBe(1)
    expect(() => engine.execute("CREATE TABLE users (id INTEGER)")).toThrow(/already exists/)
    expect(engine.execute("CREATE TABLE IF NOT EXISTS users (id INTEGER)")[0]!.command).toBe("CREATE")
  })

  test("updates and deletes with predicates", () => {
    const engine = setup()
    engine.execute("INSERT INTO users (email, name) VALUES ('a@b.c', 'Ada'), ('d@e.f', 'Dee'), ('g@h.i', 'Gus')")
    expect(engine.execute("UPDATE users SET name = 'Ada L', score = score + 10 WHERE email = 'a@b.c'")[0]!.rowCount).toBe(1)
    expect(engine.execute("SELECT name, score FROM users WHERE email = 'a@b.c'")[0]!.rows).toEqual([["Ada L", 10]])
    expect(engine.execute("DELETE FROM users WHERE id > 2")[0]!.rowCount).toBe(1)
    expect(engine.execute("SELECT COUNT(*) FROM users")[0]!.rows).toEqual([[2]])
    expect(engine.execute("UPDATE users SET name = NULL")[0]!.rowCount).toBe(2)
  })

  test("drops tables", () => {
    const engine = setup()
    expect(engine.execute("DROP TABLE events")[0]!.command).toBe("DROP")
    expect(() => engine.execute("DROP TABLE events")).toThrow(/does not exist/)
    expect(engine.execute("DROP TABLE IF EXISTS events")[0]!.command).toBe("DROP")
  })
})

describe("queries", () => {
  function seeded(): DuckEngine {
    const engine = setup()
    engine.execute("INSERT INTO users (id, email, name, score, active) VALUES (1, 'a@b.c', 'Ada', 10.5, TRUE), (2, 'd@e.f', 'Dee', 4, FALSE), (3, 'g@h.i', NULL, 7, TRUE)")
    engine.execute("INSERT INTO events (id, user_id, kind, amount) VALUES (1, 1, 'login', 1.5), (2, 1, 'purchase', 20), (3, 2, 'login', 2.5), (4, 9, 'orphan', 5)")
    return engine
  }

  test("filters with comparisons, boolean logic, LIKE, IN, BETWEEN and NULL checks", () => {
    const engine = seeded()
    expect(engine.execute("SELECT id FROM users WHERE score > 5 AND active = TRUE ORDER BY id")[0]!.rows).toEqual([[1], [3]])
    expect(engine.execute("SELECT id FROM users WHERE email LIKE '%.c' OR email LIKE 'd%' ORDER BY id")[0]!.rows).toEqual([[1], [2]])
    expect(engine.execute("SELECT id FROM users WHERE id IN (1, 3) ORDER BY id")[0]!.rows).toEqual([[1], [3]])
    expect(engine.execute("SELECT id FROM users WHERE score BETWEEN 4 AND 7 ORDER BY id")[0]!.rows).toEqual([[2], [3]])
    expect(engine.execute("SELECT id FROM users WHERE name IS NULL")[0]!.rows).toEqual([[3]])
    expect(engine.execute("SELECT id FROM users WHERE name IS NOT NULL ORDER BY id")[0]!.rows).toEqual([[1], [2]])
    expect(engine.execute("SELECT id FROM users WHERE NOT active ORDER BY id")[0]!.rows).toEqual([[2]])
  })

  test("orders, limits and offsets", () => {
    const engine = seeded()
    expect(engine.execute("SELECT id FROM users ORDER BY score DESC")[0]!.rows).toEqual([[1], [3], [2]])
    expect(engine.execute("SELECT id FROM users ORDER BY id DESC LIMIT 2")[0]!.rows).toEqual([[3], [2]])
    expect(engine.execute("SELECT id FROM users ORDER BY id LIMIT 2 OFFSET 1")[0]!.rows).toEqual([[2], [3]])
    expect(engine.execute("SELECT DISTINCT active FROM users ORDER BY active")[0]!.rows).toEqual([[false], [true]])
  })

  test("aggregates, grouping and having", () => {
    const engine = seeded()
    expect(engine.execute("SELECT COUNT(*), SUM(score), AVG(score), MIN(score), MAX(score) FROM users")[0]!.rows).toEqual([[3, 21.5, 21.5 / 3, 4, 10.5]])
    const grouped = engine.execute("SELECT user_id, COUNT(*) AS n, SUM(amount) AS total FROM events GROUP BY user_id HAVING SUM(amount) > 3 ORDER BY user_id")[0]!
    expect(grouped.fields.map((field) => field.name)).toEqual(["user_id", "n", "total"])
    expect(grouped.rows).toEqual([[1, 2, 21.5], [9, 1, 5]])
    expect(engine.execute("SELECT COUNT(*) FROM users WHERE active = FALSE")[0]!.rows).toEqual([[1]])
  })

  test("joins and subqueries", () => {
    const engine = seeded()
    const inner = engine.execute("SELECT u.name, e.kind FROM users u INNER JOIN events e ON u.id = e.user_id ORDER BY e.id")[0]!
    expect(inner.rows).toEqual([["Ada", "login"], ["Ada", "purchase"], ["Dee", "login"]])
    const left = engine.execute("SELECT u.id, e.kind FROM users u LEFT JOIN events e ON u.id = e.user_id ORDER BY u.id, e.id")[0]!
    expect(left.rows).toEqual([[1, "login"], [1, "purchase"], [2, "login"], [3, null]])
    const subquery = engine.execute("SELECT name FROM (SELECT name, score FROM users WHERE active = TRUE) t WHERE score > 8")[0]!
    expect(subquery.rows).toEqual([["Ada"]])
  })

  test("scalar functions and casts", () => {
    const engine = seeded()
    const result = engine.execute("SELECT UPPER(name) AS upper, LENGTH(email) AS len, ROUND(score / 3, 2) AS rounded, COALESCE(name, 'anon') AS safe FROM users ORDER BY id")[0]!
    expect(result.rows[0]).toEqual(["ADA", 5, 3.5, "Ada"])
    expect(result.rows[2]).toEqual([null, 5, 2.33, "anon"])
    expect(engine.execute("SELECT CAST('42' AS INTEGER) + 1 AS n")[0]!.rows).toEqual([[43]])
  })

  test("binds $n and ? parameters", () => {
    const engine = seeded()
    expect(engine.execute("SELECT email FROM users WHERE id = $1", [2])[0]!.rows).toEqual([["d@e.f"]])
    expect(engine.execute("SELECT email FROM users WHERE id = ?", [3])[0]!.rows).toEqual([["g@h.i"]])
    expect(() => engine.execute("SELECT $1")).toThrow(/positional|missing parameter/)
  })

  test("reports structured errors", () => {
    const engine = seeded()
    expect(() => engine.execute("SELECT * FROM nope")).toThrow(DbError)
    expect(() => engine.execute("SELECT id FROM users u JOIN events e ON u.id = e.user_id")).toThrow(/ambiguous/)
    expect(() => engine.execute("SELECT 1 / 0")).toThrow(/division by zero/)
    expect(() => engine.execute("SELEC 1")).toThrow(/unsupported statement/)
    expect(() => engine.execute("CREATE TABLE bad (x MONEY)")).toThrow(/unsupported column type/)
  })
})

describe("transactions", () => {
  test("rolls back to the start of the transaction", () => {
    const engine = setup()
    engine.execute("INSERT INTO users (email) VALUES ('keep@x.y')")
    engine.execute("BEGIN")
    engine.execute("INSERT INTO users (email) VALUES ('drop@x.y')")
    expect(engine.execute("SELECT COUNT(*) FROM users")[0]!.rows).toEqual([[2]])
    engine.execute("ROLLBACK")
    expect(engine.execute("SELECT COUNT(*) FROM users")[0]!.rows).toEqual([[1]])
    engine.execute("BEGIN")
    engine.execute("INSERT INTO users (email) VALUES ('committed@x.y')")
    engine.execute("COMMIT")
    expect(engine.execute("SELECT COUNT(*) FROM users")[0]!.rows).toEqual([[2]])
  })

  test("supports savepoints", () => {
    const engine = setup()
    engine.execute("BEGIN")
    engine.execute("INSERT INTO users (email) VALUES ('outer@x.y')")
    engine.execute("SAVEPOINT sp1")
    engine.execute("INSERT INTO users (email) VALUES ('inner@x.y')")
    engine.execute("ROLLBACK TO SAVEPOINT sp1")
    engine.execute("COMMIT")
    expect(engine.execute("SELECT email FROM users")[0]!.rows).toEqual([["outer@x.y"]])
    expect(() => engine.execute("SAVEPOINT nope")).toThrow(/no transaction/)
  })
})

describe("duckdb-compatible API", () => {
  test("runs statements and materialises results", async () => {
    const instance = await DuckDBInstance.create()
    const connection = await instance.connect()
    await connection.run("CREATE TABLE t (id INTEGER PRIMARY KEY, label VARCHAR)")
    await connection.run("INSERT INTO t (label) VALUES (?), (?)", ["a", "b"])
    const result = await connection.runAndReadAll("SELECT id, label FROM t ORDER BY id")
    expect(result.rowCount).toBe(2)
    expect(result.columnNames()).toEqual(["id", "label"])
    expect(result.columnTypes().map((type) => type.typeId)).toEqual(["INTEGER", "VARCHAR"])
    expect(result.getRowObjects()).toEqual([{ id: 1, label: "a" }, { id: 2, label: "b" }])
    expect(result.getRowsJS()).toEqual([[1, "a"], [2, "b"]])
    expect(result.toString().split("\n")[0]).toBe("id | label")
  })

  test("prepared statements, appenders and streaming", async () => {
    const instance = await DuckDBInstance.create()
    const connection = await instance.connect()
    await connection.run("CREATE TABLE m (id INTEGER PRIMARY KEY, v VARCHAR)")
    const statement = await connection.prepare("INSERT INTO m (v) VALUES (?)")
    await statement.run(["x"])
    await statement.runAndReadAll(["y"])
    const appender = connection.createAppender("m")
    appender.appendRow(null, "z")
    appender.appendRow(null, "w")
    appender.flushSync()
    const chunks: string[][] = []
    for await (const chunk of connection.stream("SELECT v FROM m ORDER BY id")) chunks.push(chunk.getRows().map((row) => String(row[0])))
    expect(chunks).toEqual([["x", "y", "z", "w"]])
  })

  test("persists to disk and reloads", async () => {
    const directory = mkdtempSync(join(tmpdir(), "own-duckdb-"))
    const path = join(directory, "analytics.db")
    try {
      const instance = await DuckDBInstance.create(path)
      const connection = await instance.connect()
      await connection.run("CREATE TABLE t (id INTEGER PRIMARY KEY, v VARCHAR)")
      await connection.run("INSERT INTO t (v) VALUES ('persisted')")
      await instance.close()

      const reopened = await DuckDBInstance.create(path)
      const reader = await reopened.connect()
      const result = await reader.runAndReadAll("SELECT v FROM t")
      expect(result.getRowObjects()).toEqual([{ v: "persisted" }])
      await reopened.close()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe("driver", () => {
  test("adapts to the unified DatabaseDriver", async () => {
    const driver = openDuckdbDriver({ path: ":memory:" })
    await driver.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, v VARCHAR)")
    const inserted = await driver.execute("INSERT INTO t (v) VALUES (?)", ["a"] as SqlValue[])
    expect(inserted.rowCount).toBe(1)
    const result = await driver.query<{ id: number; v: string }>("SELECT id, v FROM t")
    expect(result.rows).toEqual([{ id: 1, v: "a" }])
    expect(result.fields).toEqual([{ name: "id", dataType: "INTEGER" }, { name: "v", dataType: "VARCHAR" }])
    await driver.transaction(async (tx) => {
      await tx.execute("INSERT INTO t (v) VALUES ('b')")
    })
    await expect(
      driver.transaction(async (tx) => {
        await tx.execute("INSERT INTO t (v) VALUES ('c')")
        throw new Error("abort")
      }),
    ).rejects.toThrow("abort")
    expect((await driver.query("SELECT COUNT(*) AS n FROM t")).rows).toEqual([{ n: 2 }])
    expect(driver.metrics().counters["duckdb.queries"]).toBeGreaterThanOrEqual(2)
    await driver.close()
  })
})
