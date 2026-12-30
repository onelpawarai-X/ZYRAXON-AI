// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, test } from "bun:test"
import { expect } from "../../testkit/src/index.ts"
import {
  DrizzleError,
  InvalidArgumentError,
  NotFoundError,
  and,
  asc,
  avg,
  count,
  createIndexSQL,
  createTableSQL,
  desc,
  drizzle,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNull,
  like,
  or,
  relations,
  sql,
  sqliteTable,
  sum,
  text,
  integer,
  boolean,
  timestamp,
  json,
  type DrizzleDatabase,
} from "@zyraxon-ai/own-drizzle"
import { SqliteClient } from "@zyraxon-ai/own-sql-sqlite"

const users = sqliteTable("users", {
  id: integer("id", { primaryKey: true, autoIncrement: true }),
  email: text("email", { notNull: true, unique: true }),
  name: text("name"),
  age: integer("age"),
  active: boolean("active", { notNull: true, default: true }),
  meta: json<{ tags: string[] }>("meta"),
  createdAt: timestamp("created_at", { defaultFn: () => new Date() }),
})

const posts = sqliteTable("posts", {
  id: integer("id", { primaryKey: true, autoIncrement: true }),
  userId: integer("user_id", { notNull: true, references: () => ({ table: users, column: users.id }) }),
  title: text("title", { notNull: true }),
  views: integer("views", { notNull: true, default: 0 }),
})

const usersRelations = relations(users, ({ many }) => ({
  posts: many(() => posts, { fields: [users.id], references: [posts.userId] }),
}))

const postsRelations = relations(posts, ({ one }) => ({
  author: one(() => users, { fields: [posts.userId], references: [users.id] }),
}))

const schema = { users, posts, usersRelations, postsRelations }

let client: SqliteClient
let db: DrizzleDatabase<typeof schema>

beforeAll(() => {
  client = new SqliteClient({ path: ":memory:" })
  client.exec(createTableSQL(users))
  client.exec(createTableSQL(posts))
  db = drizzle(client, { schema })
})

afterAll(async () => {
  await client.close()
})

function reset() {
  client.exec("DELETE FROM posts; DELETE FROM users; DELETE FROM sqlite_sequence WHERE name IN ('users', 'posts');")
}

function seedUsers() {
  reset()
  db.insert(users)
    .values([
      { email: "ada@example.com", name: "Ada", age: 36, meta: { tags: ["math", "code"] } },
      { email: "grace@example.com", name: "Grace", age: 45, active: false, meta: { tags: ["navy"] } },
      { email: "alan@example.com", name: "Alan", age: 41, meta: { tags: [] } },
    ])
    .run()
  const ids = db.select({ id: users.id }).from(users).orderBy(asc(users.id)).all().map((row) => row.id)
  db.insert(posts)
    .values([
      { userId: ids[0]!, title: "Notes", views: 10 },
      { userId: ids[0]!, title: "More notes", views: 5 },
      { userId: ids[1]!, title: "Compilers", views: 100 },
    ])
    .run()
  return ids
}

describe("schema and DDL", () => {
  test("generates create table and index SQL", () => {
    const ddl = createTableSQL(users)
    expect(ddl).toContain('create table if not exists "users"')
    expect(ddl).toContain('"id" integer primary key autoincrement')
    expect(ddl).toContain('"email" text not null unique')
    expect(createTableSQL(posts)).toContain('references "users"("id")')
    expect(createIndexSQL(users, { columns: [users.email], unique: true })).toBe(
      'create unique index if not exists "users_email_idx" on "users" ("email")',
    )
    expect(users.column("email").fullName).toBe("users.email")
    expect(() => users.column("nope")).toThrow(InvalidArgumentError)
  })

  test("encodes and decodes column values", () => {
    expect(users.active.encode(true)).toBe(1)
    expect(users.active.decode(0)).toBe(false)
    expect(users.meta.encode({ tags: ["a"] })).toBe('{"tags":["a"]}')
    expect(users.meta.decode('{"tags":["b"]}')).toEqual({ tags: ["b"] })
    const date = new Date("2024-05-01T00:00:00Z")
    expect(users.createdAt.encode(date)).toBe(date.getTime())
    expect(users.createdAt.decode(date.getTime())).toBeInstanceOf(Date)
  })
})

describe("select builder", () => {
  test("filters, orders and paginates", () => {
    seedUsers()
    const rows = db
      .select({ id: users.id, name: users.name, age: users.age })
      .from(users)
      .where(and(gte(users.age, 40), eq(users.active, true)))
      .orderBy(desc(users.age))
      .all()
    expect(rows.map((row) => row.name)).toEqual(["Alan"])

    const page = db.select().from(users).orderBy(asc(users.id)).limit(2).offset(1).all()
    expect(page.map((row) => row.name)).toEqual(["Grace", "Alan"])
    expect(page[0]!.active).toBe(false)
    expect(page[0]!.meta).toEqual({ tags: ["navy"] })
    expect(page[0]!.createdAt).toBeInstanceOf(Date)

    expect(db.select().from(users).where(like(users.email, "%example%")).all()).toHaveLength(3)
    expect(db.select().from(users).where(ilike(users.name, "ad%")).all()).toHaveLength(1)
    expect(db.select().from(users).where(or(eq(users.name, "Ada"), eq(users.name, "Alan"))).all()).toHaveLength(2)
    expect(db.select().from(users).where(inArray(users.name, ["Ada", "Nobody"])).all()).toHaveLength(1)
    expect(db.select().from(users).where(isNull(users.age)).all()).toHaveLength(0)
    expect(db.select().from(users).where(gt(users.age, 30)).get()?.name).toBe("Ada")
  })

  test("compiles parameterised SQL without inlining values", () => {
    const compiled = db.select({ id: users.id }).from(users).where(eq(users.email, "x'; drop table users; --")).toSQL()
    expect(compiled.sql).toContain("?")
    expect(compiled.sql).not.toContain("drop table")
    expect(compiled.params).toEqual(["x'; drop table users; --"])
  })

  test("joins and aggregates", () => {
    seedUsers()
    const joined = db
      .select({ title: posts.title, author: users.name })
      .from(posts)
      .innerJoin(users, eq(posts.userId, users.id))
      .orderBy(desc(posts.views))
      .all()
    expect(joined[0]).toEqual({ title: "Compilers", author: "Grace" })

    const totals = db
      .select({ author: users.name, total: sum(posts.views), posts: count(posts.id) })
      .from(posts)
      .innerJoin(users, eq(posts.userId, users.id))
      .groupBy(users.name)
      .having(gt(sum(posts.views), 12))
      .orderBy(asc(users.name))
      .all()
    expect(totals).toEqual([
      { author: "Ada", total: 15, posts: 2 },
      { author: "Grace", total: 100, posts: 1 },
    ])

    const average = db.select({ value: avg(posts.views) }).from(posts).get()
    expect(Math.round(Number(average?.value))).toBe(38)

    const left = db.select({ title: posts.title, author: users.name }).from(users).leftJoin(posts, eq(posts.userId, users.id)).all()
    expect(left.length).toBeGreaterThanOrEqual(3)
    expect(db.count(users)).toBe(3)
    expect(db.count(posts, gt(posts.views, 6))).toBe(2)
  })

  test("supports raw SQL expressions and fragments", () => {
    seedUsers()
    const rows = db
      .select({ upper: sql<string>`upper(${users.name})`, initial: sql<string>`substr(${users.name}, 1, 1)` })
      .from(users)
      .where(eq(users.name, "Ada"))
      .all()
    expect(rows[0]).toEqual({ upper: "ADA", initial: "A" })
    const manual = db.all<{ n: number }>(sql`select count(*) as n from ${users}`)
    expect(manual[0]!.n).toBe(3)
    expect(db.values<[number, string]>(sql`select id, name from users order by id limit 1`)).toEqual([[1, "Ada"]])
  })
})

describe("mutations", () => {
  test("insert with returning and conflict handling", () => {
    reset()
    const created = db
      .insert(users)
      .values({ email: "kay@example.com", name: "Kay", age: 30 })
      .returning({ id: users.id, name: users.name, active: users.active })
      .get()
    expect(created).toEqual({ id: 1, name: "Kay", active: true })

    const ignored = db.insert(users).values({ email: "kay@example.com", name: "Dup" }).onConflictDoNothing({ target: users.email }).run()
    expect(ignored.changes).toBe(0)
    expect(db.count(users)).toBe(1)

    db.insert(users)
      .values({ email: "kay@example.com", name: "Kay II", age: 31 })
      .onConflictDoUpdate({ target: users.email, set: { name: "Kay II", age: 31 } })
      .run()
    expect(db.select({ name: users.name }).from(users).get()?.name).toBe("Kay II")

    expect(() => db.insert(users).values([]).run()).toThrow(DrizzleError)
  })

  test("update and delete with returning", () => {
    seedUsers()
    const updated = db.update(users).set({ active: false, age: 99 }).where(eq(users.name, "Ada")).returning({ id: users.id, age: users.age }).all()
    expect(updated).toEqual([{ id: 1, age: 99 }])
    expect(db.select({ active: users.active }).from(users).where(eq(users.id, 1)).get()?.active).toBe(false)

    const deleted = db.delete(posts).where(gt(posts.views, 6)).returning({ id: posts.id, title: posts.title }).all()
    expect(deleted.map((row) => row.title)).toEqual(["Notes", "Compilers"])
    expect(db.count(posts)).toBe(1)

    expect(() => db.findOrFail(users, eq(users.id, 999))).toThrow(NotFoundError)
    expect(db.findOrFail(users, eq(users.id, 1)).name).toBe("Ada")
  })

  test("transactions roll back on error", () => {
    reset()
    db.transaction((tx) => {
      tx.insert(users).values({ email: "tx@example.com", name: "Tx" }).run()
    })
    expect(db.count(users)).toBe(1)
    expect(() =>
      db.transaction((tx) => {
        tx.insert(users).values({ email: "rollback@example.com", name: "RB" }).run()
        throw new Error("abort")
      }),
    ).toThrow("abort")
    expect(db.count(users)).toBe(1)
  })
})

describe("relational queries", () => {
  test("loads relations and nested options", () => {
    seedUsers()
    const withPosts = db.query.users.findMany({
      columns: { name: true },
      with: { posts: { columns: { title: true, views: true }, where: gt(posts.views, 6) } },
      orderBy: asc(users.id),
    })
    expect(withPosts[0]).toEqual({ name: "Ada", posts: [{ title: "Notes", views: 10 }] })
    expect(withPosts[1]).toEqual({ name: "Grace", posts: [{ title: "Compilers", views: 100 }] })
    expect(withPosts[2]).toEqual({ name: "Alan", posts: [] })

    const author = db.query.posts.findFirst({ where: eq(posts.title, "Compilers"), with: { author: { columns: { name: true } } } })
    expect(author?.author).toEqual({ name: "Grace" })
    expect(db.query.users.findMany({ where: eq(users.name, "Ada") })).toHaveLength(1)
  })
})

test("errors carry codes and detail", () => {
  const error = new InvalidArgumentError("bad", { field: "x" })
  expect(error.code).toBe("INVALID_ARGUMENT")
  expect(error.detail).toEqual({ field: "x" })
  expect(error).toBeInstanceOf(DrizzleError)
})
