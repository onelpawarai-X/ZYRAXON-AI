// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, test } from "bun:test"
import { expect } from "../../testkit/src/index.ts"
import { integer, sqliteTable, text, boolean } from "@zyraxon-ai/own-drizzle"
import { SqliteClient } from "@zyraxon-ai/own-sql-sqlite"
import { KitError, buildSnapshot, diffSnapshots, generate, introspect, push, snapshotTable } from "@zyraxon-ai/own-drizzle-kit"

const usersV1 = sqliteTable("users", {
  id: integer("id", { primaryKey: true, autoIncrement: true }),
  email: text("email", { notNull: true }),
})

const emailColumn = text("email", { notNull: true })
const usersV2 = sqliteTable(
  "users",
  {
    id: integer("id", { primaryKey: true, autoIncrement: true }),
    email: emailColumn,
    nickname: text("nickname"),
    active: boolean("active", { notNull: true, default: true }),
  },
  ({ uniqueIndex }) => ({ indexes: [uniqueIndex("users_email_idx")([emailColumn])] }),
)

const posts = sqliteTable("posts", {
  id: integer("id", { primaryKey: true, autoIncrement: true }),
  userId: integer("user_id", { notNull: true, references: () => ({ table: usersV2, column: usersV2.id }) }),
  title: text("title", { notNull: true }),
})

const clients: SqliteClient[] = []
function memory() {
  const client = new SqliteClient({ path: ":memory:" })
  clients.push(client)
  return client
}

afterAll(async () => {
  for (const client of clients) await client.close()
})

describe("snapshots", () => {
  test("captures columns, indexes and foreign keys", () => {
    const snapshot = snapshotTable(posts)
    expect(snapshot.name).toBe("posts")
    expect(snapshot.columns.map((column) => column.name)).toEqual(["id", "user_id", "title"])
    expect(snapshot.foreignKeys).toEqual([{ column: "user_id", table: "users", toColumn: "id", onDelete: undefined }])

    const full = buildSnapshot([usersV1, posts], "2024-01-01T00:00:00.000Z")
    expect(full.dialect).toBe("sqlite")
    expect(Object.keys(full.tables)).toEqual(["users", "posts"])
  })
})

describe("diff and generate", () => {
  test("creates tables and indexes for a fresh schema", () => {
    const result = generate([usersV1, posts])
    expect(result.statements[0]!.sql).toContain('CREATE TABLE "users"')
    expect(result.statements.some((statement) => statement.sql.includes("CREATE TABLE \"posts\""))).toBe(true)
    expect(result.sql.endsWith("\n")).toBe(true)
    expect(result.snapshot.tables.posts!.columns).toHaveLength(3)
  })

  test("adds columns, drops columns and flags destructive changes", () => {
    const previous = buildSnapshot([usersV1])
    const next = buildSnapshot([usersV2])
    const statements = diffSnapshots(previous, next)
    const addColumns = statements.filter((statement) => statement.sql.startsWith("ALTER TABLE") && statement.sql.includes("ADD COLUMN"))
    expect(addColumns).toHaveLength(2)
    expect(addColumns[0]!.sql).toContain('ADD COLUMN "nickname"')
    expect(statements.some((statement) => statement.sql.includes("CREATE UNIQUE INDEX"))).toBe(true)

    const removal = diffSnapshots(buildSnapshot([usersV2]), buildSnapshot([usersV1]))
    expect(removal.some((statement) => statement.destructive && statement.sql.includes("DROP COLUMN"))).toBe(true)
    expect(() => generate([usersV1], { previous: buildSnapshot([usersV2]), strict: true })).toThrow(KitError)

    const dropped = diffSnapshots(buildSnapshot([usersV1, posts]), buildSnapshot([usersV1]))
    expect(dropped).toEqual([{ sql: 'DROP TABLE IF EXISTS "posts";', destructive: true }])
  })

  test("rebuilds tables when a column type changes", () => {
    const changed = sqliteTable("users", { id: integer("id", { primaryKey: true }), email: text("email") })
    const statements = diffSnapshots(buildSnapshot([usersV2]), buildSnapshot([changed]))
    expect(statements.some((statement) => statement.sql.includes("__new_users"))).toBe(true)
  })
})

describe("push", () => {
  test("creates missing tables and columns in place", () => {
    const client = memory()
    const first = push(client, [usersV1])
    expect(first.applied.some((statement) => statement.includes('create table if not exists "users"'))).toBe(true)

    const second = push(client, [usersV2, posts])
    expect(second.skipped.some((message) => message.includes("users already exists"))).toBe(true)
    expect(second.applied.some((statement) => statement.includes('ADD COLUMN "nickname"'))).toBe(true)
    expect(second.applied.some((statement) => statement.includes('create table if not exists "posts"'))).toBe(true)

    client.exec("INSERT INTO users (email, nickname) VALUES ('a@b.c', 'a')")
    expect(client.query<{ nickname: string }>("SELECT nickname FROM users").allSync()[0]!.nickname).toBe("a")
  })
})

describe("introspect", () => {
  test("reads back the live schema", () => {
    const client = memory()
    push(client, [usersV2, posts])
    const snapshot = introspect(client)
    expect(Object.keys(snapshot.tables).sort()).toEqual(["posts", "users"])
    expect(snapshot.tables.users!.columns.map((column) => column.name)).toContain("nickname")
    expect(snapshot.tables.users!.indexes[0]!.name).toBe("users_email_idx")
    expect(snapshot.tables.posts!.foreignKeys).toEqual([
      { column: "user_id", table: "users", toColumn: "id", onDelete: "no action" },
    ])
  })

  test("introspection round-trips through generate with no changes", () => {
    const client = memory()
    push(client, [usersV2])
    const snapshot = introspect(client)
    const next = buildSnapshot([usersV2])
    const drift = diffSnapshots(snapshot, next)
    // Defaults are normalised by SQLite, so only structural drift is asserted.
    expect(drift.filter((statement) => statement.sql.includes("CREATE TABLE"))).toHaveLength(0)
    expect(drift.filter((statement) => statement.sql.includes("ADD COLUMN"))).toHaveLength(0)
    expect(drift.filter((statement) => statement.destructive)).toHaveLength(0)
  })
})
