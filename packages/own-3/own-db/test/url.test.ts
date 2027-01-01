// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { DbError, parseDatabaseUrl, redact } from "../src/index.ts"

describe("parseDatabaseUrl", () => {
  test("parses postgres URLs with credentials and params", () => {
    const url = parseDatabaseUrl("postgres://ada:s3cret@db.example.com:6543/app?sslmode=require&application_name=x")
    expect(url.driver).toBe("postgres")
    expect(url.host).toBe("db.example.com")
    expect(url.port).toBe(6543)
    expect(url.user).toBe("ada")
    expect(url.password).toBe("s3cret")
    expect(url.database).toBe("app")
    expect(url.ssl).toEqual({ rejectUnauthorized: false })
    expect(url.params.application_name).toBe("x")
    expect(url.url).not.toContain("s3cret")
  })

  test("defaults ports per driver", () => {
    expect(parseDatabaseUrl("postgresql://localhost/db").port).toBe(5432)
    expect(parseDatabaseUrl("mysql://localhost/db").port).toBe(3306)
    expect(parseDatabaseUrl("mysql2://localhost/db").driver).toBe("mysql")
    expect(parseDatabaseUrl("redis://localhost").port).toBe(6379)
    expect(parseDatabaseUrl("rediss://localhost").tls).toBe(true)
  })

  test("parses embedded engines", () => {
    const memory = parseDatabaseUrl(":memory:")
    expect(memory.driver).toBe("sqlite")
    expect(memory.isMemory).toBe(true)
    expect(parseDatabaseUrl("sqlite:./data/app.db").path).toBe("./data/app.db")
    expect(parseDatabaseUrl("file:///tmp/app.db").path).toBe("/tmp/app.db")
    expect(parseDatabaseUrl("duckdb:./analytics.duckdb").driver).toBe("duckdb")
    expect(parseDatabaseUrl("sqljs::memory:").isMemory).toBe(true)
  })

  test("parses Upstash URLs", () => {
    const url = parseDatabaseUrl("upstash://default:token@cute-cat-123.upstash.io")
    expect(url.driver).toBe("upstash")
    expect(url.host).toBe("cute-cat-123.upstash.io")
    expect(url.user).toBe("default")
    expect(url.password).toBe("token")
  })

  test("rejects empty and unsupported URLs", () => {
    expect(() => parseDatabaseUrl("")).toThrow(DbError)
    expect(() => parseDatabaseUrl("mongodb://localhost/db")).toThrow(/unsupported database scheme/)
    expect(() => parseDatabaseUrl("not a url")).toThrow(/cannot parse/)
  })

  test("redacts credentials", () => {
    expect(redact("postgres://user:pass@host:5432/db")).toBe("postgres://user:***@host:5432/db")
    expect(redact("redis://host:6379")).toBe("redis://host:6379")
  })
})
