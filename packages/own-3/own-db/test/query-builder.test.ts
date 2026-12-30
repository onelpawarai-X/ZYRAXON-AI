// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  DbError,
  deleteFrom,
  eq,
  from,
  gt,
  inList,
  insertInto,
  isNull,
  raw,
  select,
  sql,
  updateTable,
} from "../src/index.ts"

describe("sql template", () => {
  test("inlines fragments and parameterises values", () => {
    const fragment = sql`SELECT * FROM users WHERE id = ${42} AND name = ${"ada"}`
    expect(fragment.text).toBe("SELECT * FROM users WHERE id = ? AND name = ?")
    expect(fragment.params).toEqual([42, "ada"])
  })

  test("nests fragments and fragment arrays", () => {
    const condition = sql`status = ${"active"}`
    const fragment = sql`SELECT * FROM users WHERE ${condition} AND role IN (${[sql`${"admin"}`, sql`${"owner"}`]})`
    expect(fragment.text).toBe("SELECT * FROM users WHERE status = ? AND role IN (?, ?)")
    expect(fragment.params).toEqual(["active", "admin", "owner"])
  })
})

describe("select builder", () => {
  test("renders a full query for postgres", () => {
    const query = select("u.id", "u.email")
      .from("users", "u")
      .leftJoin("orders", eq("orders.user_id", 1), "o")
      .where(eq("u.status", "active"))
      .andWhere(gt("u.age", 18))
      .whereIn("u.role", ["admin", "owner"])
      .whereNull("u.deleted_at")
      .groupBy("u.id", "u.email")
      .having(raw("COUNT(o.id) > ?", 2))
      .orderBy("u.email", "desc", "last")
      .limit(10)
      .offset(20)
      .toQuery("postgres")

    expect(query.text).toContain('SELECT u.id, u.email FROM "users" AS "u"')
    expect(query.text).toContain('LEFT JOIN "orders" AS "o" ON "orders"."user_id" = $1')
    expect(query.text).toContain('WHERE ("u"."status" = $2)')
    expect(query.text).toContain('"u"."role" IN ($4, $5)')
    expect(query.text).toContain('"u"."deleted_at" IS NULL')
    expect(query.text).toContain('GROUP BY "u"."id", "u"."email"')
    expect(query.text).toContain("HAVING COUNT(o.id) > $6")
    expect(query.text).toContain('ORDER BY "u"."email" DESC NULLS LAST')
    expect(query.text).toContain("LIMIT 10 OFFSET 20")
    expect(query.params).toEqual([1, "active", 18, "admin", "owner", 2])
  })

  test("uses ? placeholders for mysql and escapes identifiers", () => {
    const query = select("id").from("user table").where(eq("a", 1)).toQuery("mysql")
    expect(query.text).toBe("SELECT id FROM `user table` WHERE `a` = ?")
    expect(query.params).toEqual([1])
  })

  test("renders null comparisons and empty IN lists", () => {
    expect(select().from("t").where(eq("a", null)).toQuery("sqlite").text).toBe('SELECT * FROM "t" WHERE "a" IS NULL')
    expect(select().from("t").where(inList("a", [])).toQuery("sqlite").text).toBe('SELECT * FROM "t" WHERE 1 = 0')
  })

  test("supports distinct and OR conditions", () => {
    const query = select("email").distinct().from("users").orWhere(eq("a", 1)).toQuery("postgres")
    expect(query.text).toContain("SELECT DISTINCT email")
    expect(query.text).toContain('("a" = $1)')
  })

  test("rejects invalid limits and missing tables", () => {
    expect(() => select().from("t").limit(-1)).toThrow(DbError)
    expect(() => select("a").toQuery()).toThrow(/requires a FROM clause/)
  })

  test("from() helper starts a builder", () => {
    expect(from("users").select("count(*)").toQuery("postgres").text).toBe('SELECT count(*) FROM "users"')
  })
})

describe("insert builder", () => {
  test("builds multi-row inserts with returning", () => {
    const query = insertInto("users")
      .values([
        { email: "a@b.c", age: 1 },
        { email: "d@e.f", age: 2 },
      ])
      .returning("id", "email")
      .toQuery("postgres")
    expect(query.text).toBe('INSERT INTO "users" ("email", "age") VALUES ($1, $2), ($3, $4) RETURNING "id", "email"')
    expect(query.params).toEqual(["a@b.c", 1, "d@e.f", 2])
  })

  test("supports upserts", () => {
    const query = insertInto("users").values({ email: "a@b.c", age: 3 }).onConflict(["email"], { update: ["age"] }).toQuery("postgres")
    expect(query.text).toBe('INSERT INTO "users" ("email", "age") VALUES ($1, $2) ON CONFLICT ("email") DO UPDATE SET "age" = excluded."age"')
    const nothing = insertInto("users").values({ email: "a@b.c" }).onConflict(["email"], { doNothing: true }).toQuery("postgres")
    expect(nothing.text).toContain("DO NOTHING")
  })

  test("validates rows", () => {
    expect(() => insertInto("users").values([]).toQuery()).toThrow(/at least one row/)
    expect(() => insertInto("users").values([{ a: 1 }, { b: 2 }]).toQuery()).toThrow(/missing column/)
  })
})

describe("update and delete builders", () => {
  test("renders updates", () => {
    const query = updateTable("users").set({ email: "x@y.z", age: 9 }).where(eq("id", 4)).returning("id").toQuery("postgres")
    expect(query.text).toBe('UPDATE "users" SET "email" = $1, "age" = $2 WHERE "id" = $3 RETURNING "id"')
    expect(query.params).toEqual(["x@y.z", 9, 4])
  })

  test("renders deletes", () => {
    const query = deleteFrom("users").where(eq("id", 4)).returning("id").toQuery("mysql")
    expect(query.text).toBe("DELETE FROM `users` WHERE `id` = ? RETURNING `id`")
  })

  test("rejects empty updates", () => {
    expect(() => updateTable("users").toQuery()).toThrow(/at least one assignment/)
  })
})
