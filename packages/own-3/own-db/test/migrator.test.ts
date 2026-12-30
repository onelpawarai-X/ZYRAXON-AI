// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { Metrics, Migrator, type Migration, type MigrationDriver } from "../src/index.ts"
import { openSqliteDriver } from "@zyraxon-ai/own-sqljs"

function sqliteMigrationDriver() {
  const driver = openSqliteDriver({ path: ":memory:" })
  const wrap = (source: typeof driver): MigrationDriver => ({
    dialect: source.dialect,
    query: async <T = Record<string, unknown>>(sql: string, params?: readonly unknown[]) => (await source.query<T>(sql, params)).rows,
    execute: async (sql, params) => source.execute(sql, params),
    transaction: (fn) => source.transaction(async (tx) => fn(wrap(tx))),
  })
  return { driver, migrationDriver: wrap(driver) }
}

const migrations: Migration[] = [
  {
    id: "001_users",
    name: "create users",
    up: `CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE);
         CREATE INDEX users_email ON users (email);`,
    down: "DROP TABLE users",
  },
  {
    id: "002_orders",
    up: `CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), total INTEGER NOT NULL);`,
    down: "DROP TABLE orders",
  },
]

describe("Migrator", () => {
  test("applies pending migrations in order and records checksums", async () => {
    const { driver, migrationDriver } = sqliteMigrationDriver()
    const metrics = new Metrics()
    const migrator = new Migrator(migrationDriver, migrations, { metrics })
    const status = await migrator.status()
    expect(status.pending.map((migration) => migration.id)).toEqual(["001_users", "002_orders"])

    const applied = await migrator.up()
    expect(applied.map((record) => record.id)).toEqual(["001_users", "002_orders"])
    expect(applied[0]!.checksum).toHaveLength(64)

    const after = await migrator.status()
    expect(after.pending).toEqual([])
    expect(after.applied).toHaveLength(2)
    expect(metrics.snapshot().counters["migrations.applied"]).toBe(2)

    const rows = await driver.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    expect(rows.rows.map((row) => row.name)).toContain("users")
    expect(rows.rows.map((row) => row.name)).toContain("orders")
    await driver.close()
  })

  test("is idempotent", async () => {
    const { driver, migrationDriver } = sqliteMigrationDriver()
    const migrator = new Migrator(migrationDriver, migrations)
    await migrator.up()
    expect(await migrator.up()).toEqual([])
    await driver.close()
  })

  test("supports dry runs and partial upgrades", async () => {
    const { driver, migrationDriver } = sqliteMigrationDriver()
    const migrator = new Migrator(migrationDriver, migrations)
    const planned = await migrator.up({ dryRun: true })
    expect(planned.map((record) => record.id)).toEqual(["001_users", "002_orders"])
    const partial = await migrator.up({ to: "001_users" })
    expect(partial.map((record) => record.id)).toEqual(["001_users"])
    expect((await migrator.status()).pending.map((migration) => migration.id)).toEqual(["002_orders"])
    await driver.close()
  })

  test("rolls back the newest migration first", async () => {
    const { driver, migrationDriver } = sqliteMigrationDriver()
    const migrator = new Migrator(migrationDriver, migrations)
    await migrator.up()
    const reverted = await migrator.down({ steps: 1 })
    expect(reverted.map((record) => record.id)).toEqual(["002_orders"])
    const tables = await driver.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    expect(tables.rows.map((row) => row.name)).not.toContain("orders")
    expect(tables.rows.map((row) => row.name)).toContain("users")
    await driver.close()
  })

  test("detects checksum drift", async () => {
    const { driver, migrationDriver } = sqliteMigrationDriver()
    await new Migrator(migrationDriver, migrations).up()
    const tampered: Migration[] = migrations.map((migration) =>
      migration.id === "001_users" ? { ...migration, up: "CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT)" } : migration,
    )
    const migrator = new Migrator(migrationDriver, tampered)
    const status = await migrator.status()
    expect(status.drifted.map((item) => item.id)).toEqual(["001_users"])
    await expect(migrator.up()).rejects.toThrow(/checksum drift/)
    await driver.close()
  })

  test("rejects concurrent migration runs while locked", async () => {
    const { driver, migrationDriver } = sqliteMigrationDriver()
    const first = new Migrator(migrationDriver, migrations)
    const second = new Migrator(migrationDriver, migrations)
    await first.ensure()
    await first.acquireLock("other-process")
    await expect(second.up()).rejects.toThrow(/locked by other-process/)
    await driver.execute("DELETE FROM _zyraxon_migration_lock")
    await expect(second.up()).resolves.toHaveLength(2)
    await driver.close()
  })

  test("runs function migrations inside a transaction and rolls back on failure", async () => {
    const { driver, migrationDriver } = sqliteMigrationDriver()
    const migrator = new Migrator(migrationDriver, [
      {
        id: "001_fn",
        up: async ({ driver: tx }) => {
          await tx.execute("CREATE TABLE things (id INTEGER PRIMARY KEY)")
          await tx.execute("INSERT INTO things (id) VALUES (1)")
          throw new Error("abort")
        },
      },
    ])
    await expect(migrator.up()).rejects.toThrow(/abort/)
    const tables = await driver.query<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
    expect(tables.rows.map((row) => row.name)).not.toContain("things")
    await driver.close()
  })

  test("rejects duplicate and invalid migration ids", () => {
    expect(() => new Migrator(sqliteMigrationDriver().migrationDriver, [migrations[0]!, migrations[0]!])).toThrow(/duplicate/)
    expect(() => new Migrator(sqliteMigrationDriver().migrationDriver, [{ id: "bad id", up: "SELECT 1" }])).toThrow(/invalid migration id/)
  })

  test("requires a down step to roll back", async () => {
    const { driver, migrationDriver } = sqliteMigrationDriver()
    const migrator = new Migrator(migrationDriver, [{ id: "001", up: "CREATE TABLE t (id INTEGER)" }])
    await migrator.up()
    await expect(migrator.down()).rejects.toThrow(/no down step/)
    await driver.close()
  })
})
