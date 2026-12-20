import { afterAll, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  SqliteClient,
  SqliteError,
  inList,
  openFileDatabase,
  openMemoryDatabase,
  sqlFragment,
  type SqliteAdapter,
} from "@zyraxon-ai/own-sql-sqlite"

const clients: SqliteClient[] = []
function memory(options: Parameters<typeof openMemoryDatabase>[0] = {}) {
  const client = openMemoryDatabase(options)
  clients.push(client)
  return client
}

afterAll(async () => {
  for (const client of clients) await client.close()
})

function seed(client: SqliteClient) {
  client.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT, active INTEGER DEFAULT 1);
    CREATE TABLE posts (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL);
  `)
}

describe("tagged queries", () => {
  test("inserts, selects and maps values", async () => {
    const client = memory()
    seed(client)
    const insert = client.sql`INSERT INTO users (email, name) VALUES (${"ada@example.com"}, ${"Ada"})`.runSync()
    expect(insert.changes).toBe(1)
    expect(insert.lastInsertRowid).toBe(1)
    client.sql`INSERT INTO users (email, name, active) VALUES (${"grace@example.com"}, ${"Grace"}, ${false})`.runSync()

    const rows = await client.sql<{ id: number; email: string; name: string; active: number }>`SELECT * FROM users ORDER BY id`.all()
    expect(rows).toHaveLength(2)
    expect(rows[0]!.email).toBe("ada@example.com")
    expect(rows[1]!.active).toBe(0)

    const single = await client.sql<{ name: string }>`SELECT name FROM users WHERE email = ${"grace@example.com"}`.get()
    expect(single?.name).toBe("Grace")
    expect(await client.sql`SELECT * FROM users WHERE id = ${99}`.get()).toBeUndefined()
    const values = await client.sql`SELECT id, email FROM users ORDER BY id`.values()
    expect(values).toEqual([
      [1, "ada@example.com"],
      [2, "grace@example.com"],
    ])
  })

  test("reports unique violations as SqliteError", () => {
    const client = memory()
    seed(client)
    client.sql`INSERT INTO users (email) VALUES (${"dup@example.com"})`.runSync()
    let error: unknown
    try {
      client.sql`INSERT INTO users (email) VALUES (${"dup@example.com"})`.runSync()
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(SqliteError)
    expect(SqliteError.isUniqueViolation(error)).toBe(true)
    expect((error as SqliteError).sql).toContain("INSERT INTO users")
  })

  test("records query metrics and honours callbacks", () => {
    const seen: string[] = []
    const client = memory({ onQuery: (info) => seen.push(info.sql) })
    seed(client)
    client.sql`SELECT 1`.allSync()
    expect(seen.some((sql) => sql.includes("SELECT 1"))).toBe(true)
    expect(client.metrics_.queries).toBeGreaterThan(0)
    expect(client.metrics_.averageDurationMs).toBeGreaterThanOrEqual(0)
  })
})

describe("transactions", () => {
  test("commits and rolls back", () => {
    const client = memory()
    seed(client)
    client.transaction((tx) => {
      tx.sql`INSERT INTO users (email) VALUES (${"a@x"})`.runSync()
      tx.sql`INSERT INTO users (email) VALUES (${"b@x"})`.runSync()
    })
    expect(client.sql`SELECT COUNT(*) AS count FROM users`.getSync()).toEqual({ count: 2 })

    expect(() =>
      client.transaction((tx) => {
        tx.sql`INSERT INTO users (email) VALUES (${"c@x"})`.runSync()
        throw new Error("boom")
      }),
    ).toThrow("boom")
    expect(client.sql`SELECT COUNT(*) AS count FROM users`.getSync()).toEqual({ count: 2 })
  })

  test("nested transactions use savepoints", () => {
    const client = memory()
    seed(client)
    client.transaction((tx) => {
      tx.sql`INSERT INTO users (email) VALUES (${"outer@x"})`.runSync()
      try {
        tx.transaction((inner) => {
          inner.sql`INSERT INTO users (email) VALUES (${"inner@x"})`.runSync()
          throw new Error("inner failure")
        })
      } catch {}
      tx.sql`INSERT INTO users (email) VALUES (${"after@x"})`.runSync()
    })
    const emails = client.sql<{ email: string }>`SELECT email FROM users ORDER BY id`.allSync().map((row) => row.email)
    expect(emails).toEqual(["outer@x", "after@x"])
  })

  test("async transactions commit around awaits", async () => {
    const client = memory()
    seed(client)
    const result = await client.transactionAsync(async (tx) => {
      await tx.sql`INSERT INTO users (email) VALUES (${"async@x"})`.run()
      await new Promise((resolve) => setTimeout(resolve, 5))
      return "done"
    })
    expect(result).toBe("done")
    expect(client.sql`SELECT COUNT(*) AS count FROM users`.getSync()).toEqual({ count: 1 })
    await expect(
      client.transactionAsync(async (tx) => {
        await tx.sql`INSERT INTO users (email) VALUES (${"fail@x"})`.run()
        throw new Error("nope")
      }),
    ).rejects.toThrow("nope")
    expect(client.sql`SELECT COUNT(*) AS count FROM users`.getSync()).toEqual({ count: 1 })
  })

  test("retries busy transactions", () => {
    let attempts = 0
    const inner: SqliteAdapter = (() => {
      const { openAdapter } = require("@zyraxon-ai/own-sql-sqlite") as typeof import("@zyraxon-ai/own-sql-sqlite")
      return openAdapter(":memory:")
    })()
    const flaky: SqliteAdapter = {
      name: "flaky",
      prepare: (sql) => inner.prepare(sql),
      exec: (sql) => inner.exec(sql),
      close: () => inner.close(),
      transaction(fn, options) {
        attempts++
        if (attempts === 1) throw new SqliteError("database is locked", { code: "SQLITE_BUSY" })
        return inner.transaction(fn, options)
      },
    }
    const client = new SqliteClient({ adapter: flaky, busyRetries: 2 })
    clients.push(client)
    seed(client)
    const value = client.transaction((tx) => tx.sql`SELECT 42 AS answer`.getSync())
    expect(value).toEqual({ answer: 42 })
    expect(attempts).toBe(2)
  })
})

describe("migrations", () => {
  test("applies pending migrations once and detects checksum drift", () => {
    const client = memory()
    const migrations = [
      { id: "001_users", up: "CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT);" },
      { id: "002_posts", up: (tx: SqliteClient) => tx.exec("CREATE TABLE posts (id INTEGER PRIMARY KEY, user_id INTEGER);") },
    ]
    const applied = client.migrate(migrations)
    expect(applied.map((record) => record.id)).toEqual(["001_users", "002_posts"])
    expect(client.migrate(migrations)).toEqual([])
    expect(client.appliedMigrations()).toHaveLength(2)
    expect(() => client.migrate([{ id: "001_users", up: "CREATE TABLE users (id INTEGER PRIMARY KEY);" }])).toThrow(
      /modified after it was applied/,
    )
  })

  test("rolls back with down migrations", () => {
    const client = memory()
    const migrations = [
      { id: "001", up: "CREATE TABLE a (id INTEGER);", down: "DROP TABLE a;" },
      { id: "002", up: "CREATE TABLE b (id INTEGER);", down: "DROP TABLE b;" },
    ]
    client.migrate(migrations)
    const reverted = client.rollback(migrations)
    expect(reverted).toEqual(["002", "001"])
    expect(client.appliedMigrations()).toHaveLength(0)
    expect(() => client.sql`SELECT * FROM b`.allSync()).toThrow(SqliteError)
  })
})

describe("file databases and helpers", () => {
  test("persists to disk and reopens", async () => {
    const dir = await mkdtemp(join(tmpdir(), "own-sqlite-"))
    const path = join(dir, "test.db")
    try {
      const first = openFileDatabase(path)
      clients.push(first)
      first.exec("CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)")
      first.sql`INSERT INTO kv (k, v) VALUES (${"a"}, ${"1"})`.runSync()
      first.pragma("journal_mode", "WAL")
      await first.close()

      const second = openFileDatabase(path)
      clients.push(second)
      expect(second.sql`SELECT v FROM kv WHERE k = ${"a"}`.getSync()).toEqual({ v: "1" })
      expect(second.path).toBe(path)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("builds in-lists and fragments", () => {
    expect(inList([1, 2, 3])).toEqual({ sql: "(?, ?, ?)", params: [1, 2, 3] })
    expect(inList([]).sql).toBe("(NULL)")
    const fragment = sqlFragment`WHERE id IN ${inList([1, 2])} AND name = ${"x"}`
    expect(fragment.sql).toBe("WHERE id IN (?, ?) AND name = ?")
    expect(fragment.params).toEqual([1, 2, "x"])
    const client = memory()
    seed(client)
    const rows = client.sql<{ id: number }>`SELECT id FROM users WHERE id IN ${inList([1, 2, 3])}`.allSync()
    expect(rows).toEqual([])
  })

  test("prepares reusable statements", () => {
    const client = memory()
    seed(client)
    const statement = client.prepare("INSERT INTO users (email) VALUES (?)")
    statement.run(["one@x"])
    statement.run(["two@x"])
    expect(client.sql`SELECT COUNT(*) AS count FROM users`.getSync()).toEqual({ count: 2 })
  })
})
