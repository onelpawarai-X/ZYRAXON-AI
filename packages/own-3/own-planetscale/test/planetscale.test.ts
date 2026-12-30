// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { DbError } from "@zyraxon-ai/own-db"
import { cast, castRows, connect, encodeParam, openPlanetScaleDriver } from "../src/index.ts"

interface Recorded {
  url: string
  authorization?: string
  body: Record<string, unknown>
}

async function withHttpServer<T>(handler: (request: Recorded, response: ServerResponse) => void, fn: (base: string, recorded: Recorded[]) => Promise<T>): Promise<T> {
  const recorded: Recorded[] = []
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    let raw = ""
    request.on("data", (chunk) => (raw += chunk))
    request.on("end", () => {
      const body = raw.length > 0 ? (JSON.parse(raw) as Record<string, unknown>) : {}
      const entry: Recorded = { url: request.url ?? "/", authorization: request.headers.authorization, body }
      recorded.push(entry)
      handler(entry, response)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()))
  const port = (server.address() as { port: number }).port
  try {
    return await fn(`http://127.0.0.1:${port}`, recorded)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

const config = (base: string) => ({
  host: base.replace("http://", ""),
  protocol: "http" as const,
  username: "user",
  password: "pass",
  retries: 3,
  retry: { minDelayMs: 1, maxDelayMs: 2 },
})

describe("casting", () => {
  test("casts every supported column family", () => {
    expect(cast("INT32", "42")).toBe(42)
    expect(cast("UINT64", "18446744073709551615")).toBe(18446744073709551615n)
    expect(cast("UINT64", "18446744073709551615", { bigIntAsString: true })).toBe("18446744073709551615")
    expect(cast("FLOAT64", "1.5")).toBe(1.5)
    expect(cast("DECIMAL", "10.25")).toBe(10.25)
    expect(cast("JSON", '{"a":1}')).toEqual({ a: 1 })
    expect(cast("JSON", "not json")).toBe("not json")
    expect(cast("JSON", '{"a":1}', { parseJson: false })).toBe('{"a":1}')
    expect(cast("BIT", "101")).toBe(5)
    expect(cast("BLOB", Buffer.from("hi").toString("base64"))).toEqual(new Uint8Array([104, 105]))
    expect(cast("DATE", "2026-01-02")).toBe("2026-01-02")
    expect(cast("DATETIME", "2026-01-02 03:04:05")).toBeInstanceOf(Date)
    expect(cast("DATETIME", "2026-01-02 03:04:05", { datesAsDate: false })).toBe("2026-01-02 03:04:05")
    expect(cast("VARCHAR", "text")).toBe("text")
    expect(cast("INT32", null)).toBeNull()
  })

  test("casts rows into objects", () => {
    const rows = castRows<{ id: number; payload: unknown; active: number }>({
      fields: [
        { name: "id", type: "INT32" },
        { name: "payload", type: "JSON" },
        { name: "active", type: "INT8" },
      ],
      rows: [
        ["1", '{"x":true}', "1"],
        ["2", null, "0"],
      ],
    })
    expect(rows).toEqual([
      { id: 1, payload: { x: true }, active: 1 },
      { id: 2, payload: null, active: 0 },
    ])
  })

  test("encodes parameters", () => {
    expect(encodeParam(null)).toEqual({ type: "NULL", value: null })
    expect(encodeParam(true)).toEqual({ type: "INT8", value: "1" })
    expect(encodeParam(7)).toEqual({ type: "INT64", value: "7" })
    expect(encodeParam(1.5)).toEqual({ type: "FLOAT64", value: "1.5" })
    expect(encodeParam("x")).toEqual({ type: "VARCHAR", value: "x" })
    expect(encodeParam({ a: 1 })).toEqual({ type: "JSON", value: '{"a":1}' })
    expect(encodeParam(new Date("2026-01-02T03:04:05.000Z"))).toEqual({ type: "DATETIME", value: "2026-01-02 03:04:05" })
    expect(encodeParam(new Uint8Array([1, 2]))).toEqual({ type: "VARBINARY", value: "AQI=" })
  })
})

describe("connection", () => {
  test("executes queries with auth, params and typed rows", async () => {
    await withHttpServer(
      (request, response) => {
        response.setHeader("content-type", "application/json")
        response.end(
          JSON.stringify({
            result: {
              fields: [
                { name: "id", type: "INT32" },
                { name: "email", type: "VARCHAR" },
              ],
              rows: [["1", "a@b.c"]],
              rowsAffected: 0,
              insertId: null,
              size: 2,
              time: 1.2,
            },
          }),
        )
        void request
      },
      async (base, recorded) => {
        const connection = connect(config(base))
        const result = await connection.execute<{ id: number; email: string }>("SELECT * FROM users WHERE email = ?", ["a@b.c"])
        expect(result.rows).toEqual([{ id: 1, email: "a@b.c" }])
        expect(result.fields.map((field) => field.name)).toEqual(["id", "email"])
        expect(recorded[0]!.authorization).toBe(`Basic ${Buffer.from("user:pass").toString("base64")}`)
        expect(recorded[0]!.body.query).toBe("SELECT * FROM users WHERE email = ?")
        expect(recorded[0]!.body.params).toEqual([{ type: "VARCHAR", value: "a@b.c" }])
        expect(connection.metricsSnapshot.counters["planetscale.queries"]).toBe(1)
      },
    )
  })

  test("supports array format and prepared statements", async () => {
    await withHttpServer(
      (_request, response) => {
        response.end(JSON.stringify({ result: { fields: [{ name: "n", type: "INT32" }], rows: [["1"], ["2"]] } }))
      },
      async (base, recorded) => {
        const connection = connect({ ...config(base), format: "array" })
        const statement = connection.prepare<unknown[]>("SELECT n FROM t")
        const result = await statement.execute()
        expect(result.rows).toEqual([["1"], ["2"]])
        expect(recorded[0]!.body.format).toBe("array")
      },
    )
  })

  test("runs transactions through a session", async () => {
    await withHttpServer(
      (request, response) => {
        if (request.url === "/transaction") {
          response.end(JSON.stringify({ session: "session-1" }))
          return
        }
        const query = String(request.body.query)
        response.end(
          JSON.stringify({
            session: request.body.session,
            result: { fields: [], rows: [], rowsAffected: query === "INSERT INTO t VALUES (1)" ? 1 : 0 },
          }),
        )
      },
      async (base, recorded) => {
        const connection = connect(config(base))
        await connection.transaction(async (tx) => {
          await tx.execute("INSERT INTO t VALUES (1)")
        })
        expect(recorded[0]!.url).toBe("/transaction")
        expect(recorded[1]!.body).toMatchObject({ query: "INSERT INTO t VALUES (1)", session: "session-1" })
        expect(recorded[2]!.body).toMatchObject({ query: "COMMIT", session: "session-1" })
      },
    )
  })

  test("rolls back when the transaction body throws", async () => {
    await withHttpServer(
      (request, response) => {
        if (request.url === "/transaction") {
          response.end(JSON.stringify({ session: "s" }))
          return
        }
        response.end(JSON.stringify({ result: { fields: [], rows: [] } }))
      },
      async (base, recorded) => {
        const connection = connect(config(base))
        await expect(
          connection.transaction(async (tx) => {
            await tx.execute("INSERT INTO t VALUES (1)")
            throw new Error("boom")
          }),
        ).rejects.toThrow("boom")
        expect(recorded.map((entry) => entry.body.query)).toContain("ROLLBACK")
      },
    )
  })

  test("retries 5xx and honours Retry-After", async () => {
    let attempts = 0
    await withHttpServer(
      (_request, response) => {
        attempts += 1
        if (attempts === 1) {
          response.statusCode = 503
          response.setHeader("retry-after", "0")
          response.end(JSON.stringify({ error: { code: "unavailable", message: "try again" } }))
          return
        }
        response.end(JSON.stringify({ result: { fields: [], rows: [] } }))
      },
      async (base) => {
        const connection = connect(config(base))
        await connection.execute("SELECT 1")
        expect(attempts).toBe(2)
      },
    )
  })

  test("does not retry auth failures and maps the error", async () => {
    let attempts = 0
    await withHttpServer(
      (_request, response) => {
        attempts += 1
        response.statusCode = 401
        response.end(JSON.stringify({ error: { code: "unauthorized", message: "bad credentials" } }))
      },
      async (base) => {
        const connection = connect(config(base))
        const error = await connection.execute("SELECT 1").catch((caught: unknown) => caught)
        expect(error).toBeInstanceOf(DbError)
        expect((error as DbError).category).toBe("auth")
        expect((error as DbError).retryable).toBe(false)
        expect(attempts).toBe(1)
      },
    )
  })

  test("times out slow requests", async () => {
    await withHttpServer(
      () => {
        // never respond
      },
      async (base) => {
        const connection = connect({ ...config(base), timeoutMs: 25, retries: 1 })
        const error = await connection.execute("SELECT 1").catch((caught: unknown) => caught)
        expect((error as DbError).code).toBe("DB_RETRY_EXHAUSTED")
        expect(((error as DbError).cause as DbError).code).toBe("PS_TIMEOUT")
      },
    )
  })

  test("reports malformed responses", async () => {
    await withHttpServer(
      (_request, response) => {
        response.end("not json")
      },
      async (base) => {
        const connection = connect({ ...config(base), retries: 1 })
        const error = await connection.execute("SELECT 1").catch((caught: unknown) => caught)
        expect((error as DbError).code).toBe("PS_BAD_RESPONSE")
      },
    )
  })
})

describe("driver", () => {
  const url = {
    url: "planetscale://user:pass@127.0.0.1/app",
    scheme: "planetscale",
    driver: "planetscale" as const,
    host: "127.0.0.1",
    user: "user",
    password: "pass",
    database: "app",
    ssl: true,
    params: {},
    isMemory: false,
    tls: true,
  }

  test("adapts to the unified DatabaseDriver", async () => {
    await withHttpServer(
      (request, response) => {
        if (request.url === "/transaction") {
          response.end(JSON.stringify({ session: "s" }))
          return
        }
        response.end(
          JSON.stringify({
            result: {
              fields: [{ name: "id", type: "INT32" }],
              rows: [["1"]],
              rowsAffected: 1,
              insertId: "7",
            },
          }),
        )
      },
      async (base) => {
        const host = base.replace("http://", "")
        const driver = openPlanetScaleDriver({ ...url, host }, { protocol: "http", retries: 1 })
        const result = await driver.query<{ id: number }>("SELECT id FROM t")
        expect(result.rows).toEqual([{ id: 1 }])
        expect(result.fields).toEqual([{ name: "id", dataType: "INT32" }])
        const executed = await driver.execute("INSERT INTO t VALUES (1)")
        expect(executed.rowCount).toBe(1)
        expect(executed.insertId).toBe("7")
        const value = await driver.transaction(async (tx) => (await tx.query("SELECT id FROM t")).rows.length)
        expect(value).toBe(1)
        await driver.close()
      },
    )
  })
})
