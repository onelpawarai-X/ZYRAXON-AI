// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { DbError } from "@zyraxon-ai/own-db"
import {
  PgConnection,
  buildQuery,
  createPostgresClient,
  decodeValue,
  md5Password,
  openPostgresDriver,
  parseArrayLiteral,
  parseErrorResponse,
  parseRowDescription,
  scramClientFinal,
  scramClientFirst,
  startupMessage,
  toArrayLiteral,
  verifyScramFinal,
  type ScramClientState,
} from "../src/index.ts"
import { FakePostgresServer } from "./fake-server.ts"

async function withServer<T>(options: ConstructorParameters<typeof FakePostgresServer>[0], fn: (server: FakePostgresServer) => Promise<T>): Promise<T> {
  const server = new FakePostgresServer(options)
  await server.start()
  try {
    return await fn(server)
  } finally {
    await server.stop()
  }
}

const base = { host: "127.0.0.1", port: 0, user: "ada", password: "s3cret", database: "app" }

describe("protocol primitives", () => {
  test("startup message encodes protocol and key/value pairs", () => {
    const message = startupMessage({ user: "ada", database: "app" })
    expect(message.readInt32BE(0)).toBe(message.length)
    expect(message.readInt32BE(4)).toBe(196608)
    expect(message.toString("utf8")).toContain("user\u0000ada\u0000database\u0000app\u0000")
  })

  test("md5 password hashing matches the documented algorithm", () => {
    const salt = Buffer.from([1, 2, 3, 4])
    expect(md5Password("ada", "s3cret", salt)).toMatch(/^md5[0-9a-f]{32}$/)
    expect(md5Password("ada", "s3cret", salt)).toBe(md5Password("ada", "s3cret", salt))
    expect(md5Password("ada", "other", salt)).not.toBe(md5Password("ada", "s3cret", salt))
  })

  test("SCRAM client produces a verifiable proof", () => {
    const first = scramClientFirst("ada")
    expect(first.message.startsWith("n,,n=ada,r=")).toBe(true)
    const state: ScramClientState = first.state
    const serverFirst = `r=${state.clientNonce}server,s=${Buffer.from("salt").toString("base64")},i=4096`
    const final = scramClientFinal(state, serverFirst, "s3cret")
    expect(final.message).toContain("c=biws")
    expect(final.message).toMatch(/,p=[A-Za-z0-9+/=]+$/)
    expect(verifyScramFinal(state, `v=${final.serverSignature}`)).toBe(true)
    expect(verifyScramFinal(state, `v=${Buffer.from("nope").toString("base64")}`)).toBe(false)
    expect(() => scramClientFinal(state, "r=wrong,s=c2FsdA==,i=4096", "s3cret")).toThrow(/nonce/)
  })

  test("array literals round-trip", () => {
    expect(parseArrayLiteral('{a,"b c",NULL,"d\\"e"}')).toEqual(["a", "b c", null, 'd"e'])
    expect(toArrayLiteral(["a b", null, 3, true])).toBe('{"a b",NULL,3,t}')
    expect(() => parseArrayLiteral("a,b")).toThrow(/invalid array literal/)
  })

  test("decodes columns by OID", () => {
    expect(decodeValue("t", 16)).toBe(true)
    expect(decodeValue("42", 23)).toBe(42)
    expect(decodeValue("9007199254740993", 20)).toBe(9007199254740993n)
    expect(decodeValue("9007199254740993", 20, { bigIntAsString: true })).toBe("9007199254740993")
    expect(decodeValue("\\x0a0b", 17)).toEqual(Buffer.from([10, 11]))
    expect(decodeValue('{"a":1}', 3802)).toEqual({ a: 1 })
    expect(decodeValue("{1,2,3}", 1007)).toEqual([1, 2, 3])
    expect(decodeValue("12.50", 1700)).toBe(12.5)
    expect(decodeValue(null, 23)).toBeNull()
    expect(decodeValue("2026-01-02 03:04:05+00", 1184)).toBeInstanceOf(Date)
  })

  test("parses row descriptions and error responses", () => {
    const payload = Buffer.concat([
      Buffer.from([0, 1]),
      Buffer.from("id\0"),
      Buffer.from([0, 0, 0, 0]),
      Buffer.from([0, 0]),
      Buffer.from([0, 0, 0, 23]),
      Buffer.from([0, 4]),
      Buffer.from([255, 255, 255, 255]),
      Buffer.from([0, 0]),
    ])
    const fields = parseRowDescription(payload)
    expect(fields).toHaveLength(1)
    expect(fields[0]!.name).toBe("id")
    expect(fields[0]!.dataTypeOid).toBe(23)

    const error = parseErrorResponse(Buffer.concat([Buffer.from("S"), Buffer.from("ERROR\0"), Buffer.from("C"), Buffer.from("23505\0"), Buffer.from("M"), Buffer.from("duplicate key\0"), Buffer.from([0])]))
    expect(error).toMatchObject({ severity: "ERROR", code: "23505", message: "duplicate key" })
  })

  test("builds tagged template queries with nested fragments", () => {
    const fragment = { text: "status = $1", params: ["active"] }
    const query = buildQuery(["SELECT * FROM users WHERE ", " AND id = ", ""], [fragment, 7])
    expect(query.text).toBe("SELECT * FROM users WHERE status = $1 AND id = $2")
    expect(query.params).toEqual(["active", 7])
  })
})

describe("connection", () => {
  test("connects with trust auth and runs simple queries", async () => {
    await withServer({ auth: "trust" }, async (server) => {
      const connection = await PgConnection.connect({ ...base, port: server.port })
      expect(connection.backendProcessId).toBe(4242)
      expect(connection.serverParameters.server_version).toBe("16.3")
      const results = await connection.query("SELECT 1")
      expect(results[0]!.rows).toEqual([{ "?column?": 1 }])
      expect(results[0]!.command).toBe("SELECT")
      await connection.close()
    })
  })

  test("authenticates with cleartext, md5 and SCRAM", async () => {
    for (const auth of ["cleartext", "md5", "scram"] as const) {
      await withServer({ auth, user: "ada", password: "s3cret" }, async (server) => {
        const connection = await PgConnection.connect({ ...base, port: server.port })
        expect((await connection.query("SELECT 1"))[0]!.rows[0]!["?column?"]).toBe(1)
        await connection.close()
      })
    }
  })

  test("rejects bad SCRAM credentials", async () => {
    await withServer({ auth: "scram", user: "ada", password: "s3cret" }, async (server) => {
      await expect(PgConnection.connect({ ...base, password: "wrong", port: server.port })).rejects.toThrow(/SCRAM proof mismatch|28P01/)
    })
  })

  test("uses the extended protocol with parameters", async () => {
    await withServer(
      {
        handler: (sql, params) => {
          if (sql.includes("$1")) return { columns: [{ name: "echo", oid: 25 }], rows: [[params[0] ?? null]], command: "SELECT 1" }
          return undefined
        },
      },
      async (server) => {
        const connection = await PgConnection.connect({ ...base, port: server.port })
        const results = await connection.query("SELECT $1::text AS echo", ["hello"])
        expect(results[0]!.rows).toEqual([{ echo: "hello" }])
        const again = await connection.query("SELECT $1::text AS echo", ["world"])
        expect(again[0]!.rows).toEqual([{ echo: "world" }])
        // The named statement is parsed once and reused for later binds.
        expect(server.parses.filter((sql) => sql.includes("$1"))).toHaveLength(1)
        await connection.close()
      },
    )
  })

  test("maps SQLSTATE errors to structured DbError", async () => {
    await withServer(
      {
        handler: (sql) =>
          sql.includes("duplicate")
            ? { error: { code: "23505", message: "duplicate key value violates unique constraint", detail: "Key (email)=(a@b.c) exists." } }
            : undefined,
      },
      async (server) => {
        const connection = await PgConnection.connect({ ...base, port: server.port })
        const error = await connection.query("INSERT duplicate").catch((caught: unknown) => caught)
        expect(error).toBeInstanceOf(DbError)
        expect((error as DbError).code).toBe("23505")
        expect((error as DbError).category).toBe("constraint")
        expect((error as DbError).detail).toContain("exists")
        await connection.close()
      },
    )
  })

  test("receives LISTEN/NOTIFY messages", async () => {
    await withServer({}, async (server) => {
      const connection = await PgConnection.connect({ ...base, port: server.port })
      const received: string[] = []
      const unlisten = await connection.listen("events", (notification) => received.push(notification.payload))
      server.notify("events", "payload-1")
      server.notify("other", "ignored")
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(received).toEqual(["payload-1"])
      await unlisten()
      await connection.close()
    })
  })

  test("serialises concurrent queries on one connection", async () => {
    await withServer({}, async (server) => {
      const connection = await PgConnection.connect({ ...base, port: server.port })
      const results = await Promise.all([connection.query("SELECT 1"), connection.query("SELECT 2"), connection.query("SELECT 3")])
      expect(results.map((result) => result[0]!.rows[0]!.sql ?? result[0]!.rows[0]!["?column?"])).toEqual([1, "SELECT 2", "SELECT 3"])
      await connection.close()
      expect(server.queries.length).toBe(3)
    })
  })
})

describe("driver", () => {
  const url = { url: "postgres://ada:s3cret@127.0.0.1/app", scheme: "postgres", driver: "postgres" as const, ssl: false, params: {}, isMemory: false, tls: false }

  test("queries, executes and pools connections", async () => {
    await withServer({}, async (server) => {
      const driver = openPostgresDriver({ ...url, port: server.port }, { maxConnections: 2 })
      const result = await driver.query<{ "?column?": number }>("SELECT 1")
      expect(result.rows).toEqual([{ "?column?": 1 }])
      const executed = await driver.execute("INSERT INTO users (email) VALUES ($1)", ["a@b.c"])
      expect(executed.rowCount).toBeGreaterThanOrEqual(0)
      await Promise.all(Array.from({ length: 6 }, () => driver.query("SELECT 1")))
      expect(server.connections).toBeLessThanOrEqual(2)
      expect(driver.metrics().counters["postgres.queries"]).toBe(7)
      await driver.close()
    })
  })

  test("runs transactions with savepoints", async () => {
    await withServer({}, async (server) => {
      const driver = openPostgresDriver({ ...url, port: server.port })
      await driver.transaction(async (tx) => {
        await tx.execute("INSERT INTO t VALUES (1)")
        await tx.transaction(async (nested) => {
          await nested.execute("INSERT INTO t VALUES (2)")
        })
        await expect(
          tx.transaction(async (nested) => {
            await nested.execute("INSERT INTO t VALUES (3)")
            throw new Error("nested boom")
          }),
        ).rejects.toThrow("nested boom")
      })
      const statements = server.queries.map((query) => query.sql)
      expect(statements).toContain("BEGIN")
      expect(statements).toContain("COMMIT")
      expect(statements.some((sql) => sql.startsWith("SAVEPOINT"))).toBe(true)
      expect(statements.some((sql) => sql.startsWith("ROLLBACK TO SAVEPOINT"))).toBe(true)
      await driver.close()
    })
  })

  test("rolls back the outer transaction on failure", async () => {
    await withServer({}, async (server) => {
      const driver = openPostgresDriver({ ...url, port: server.port })
      await expect(
        driver.transaction(async (tx) => {
          await tx.execute("INSERT INTO t VALUES (1)")
          throw new Error("boom")
        }),
      ).rejects.toThrow("boom")
      expect(server.queries.map((query) => query.sql)).toContain("ROLLBACK")
      await driver.close()
    })
  })

  test("postgres.js-style client with tagged templates", async () => {
    await withServer(
      {
        handler: (sql, params) =>
          sql.includes("WHERE email") ? { columns: [{ name: "id", oid: 23 }], rows: [["1"]], command: "SELECT 1" } : undefined,
      },
      async (server) => {
        const client = createPostgresClient({ ...url, port: server.port })
        const rows = await client.sql`SELECT id FROM users WHERE email = ${"a@b.c"}`
        expect(rows).toEqual([{ id: 1 }])
        const built = client.sql`SELECT ${1} + ${2}`
        expect(built.text).toBe("SELECT $1 + $2")
        expect(built.params).toEqual([1, 2])
        const unsafe = await client.sql.unsafe<{ "?column?": number }>("SELECT 1")
        expect(unsafe).toEqual([{ "?column?": 1 }])
        await client.end()
      },
    )
  })
})
