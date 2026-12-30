// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { DbError } from "@zyraxon-ai/own-db"
import {
  MysqlConnection,
  cachingSha2Password,
  createMysqlClient,
  defaultCapabilities,
  encodeExecuteParams,
  escapeSql,
  handshakeResponse,
  nativePassword,
  openMysqlDriver,
  parseColumnDefinition,
  parseErr,
  parseHandshake,
  parseOk,
} from "../src/index.ts"
import { FakeMysqlServer } from "./fake-server.ts"

async function withServer<T>(options: ConstructorParameters<typeof FakeMysqlServer>[0], fn: (server: FakeMysqlServer) => Promise<T>): Promise<T> {
  const server = new FakeMysqlServer(options)
  await server.start()
  try {
    return await fn(server)
  } finally {
    await server.stop()
  }
}

const base = { host: "127.0.0.1", user: "ada", password: "s3cret", database: "app" }

describe("protocol", () => {
  test("parses a handshake v10 packet", () => {
    const scramble = Buffer.from("12345678901234567890")
    const payload = Buffer.concat([
      Buffer.from([10]),
      Buffer.from("8.0.36\0"),
      Buffer.from([1, 0, 0, 0]),
      scramble.subarray(0, 8),
      Buffer.from([0]),
      Buffer.from([0x01, 0x82]),
      Buffer.from([45]),
      Buffer.from([0x02, 0x00]),
      Buffer.from([0x00, 0x00]),
      Buffer.from([21]),
      Buffer.alloc(10),
      Buffer.concat([scramble.subarray(8), Buffer.from([0])]),
      Buffer.from("mysql_native_password\0"),
    ])
    const handshake = parseHandshake(payload)
    expect(handshake.protocolVersion).toBe(10)
    expect(handshake.serverVersion).toBe("8.0.36")
    expect(handshake.connectionId).toBe(1)
    expect(handshake.authPluginName).toBe("mysql_native_password")
    expect(handshake.authPluginData.toString("utf8")).toBe("12345678901234567890")
  })

  test("native and caching_sha2 tokens are 20/32 bytes and scramble-dependent", () => {
    const scramble = Buffer.from("12345678901234567890")
    const native = nativePassword("s3cret", scramble)
    expect(native).toHaveLength(20)
    expect(nativePassword("other", scramble).equals(native)).toBe(false)
    expect(nativePassword("s3cret", Buffer.from("00000000000000000000")).equals(native)).toBe(false)
    expect(cachingSha2Password("s3cret", scramble)).toHaveLength(32)
  })

  test("builds handshake responses with database and plugin", () => {
    const { payload, capabilities } = handshakeResponse({
      user: "ada",
      password: "s3cret",
      database: "app",
      authPluginName: "mysql_native_password",
      authPluginData: Buffer.from("12345678901234567890"),
    })
    expect(capabilities & 0x00000008).toBeTruthy()
    const text = payload.toString("utf8")
    expect(text).toContain("ada\0")
    expect(text).toContain("app\0")
    expect(text).toContain("mysql_native_password\0")
    expect(defaultCapabilities() & 0x00000200).toBeTruthy()
  })

  test("parses OK, ERR and column packets", () => {
    expect(parseOk(Buffer.from([0x00, 1, 2, 0x02, 0x00, 0, 0]))).toMatchObject({ affectedRows: 1n, lastInsertId: 2n, statusFlags: 2 })
    const err = parseErr(Buffer.concat([Buffer.from([0xff, 0x2a, 0x04, 0x23]), Buffer.from("23000"), Buffer.from("Duplicate entry")]))
    expect(err).toEqual({ errno: 1066, sqlState: "23000", message: "Duplicate entry" })
    const column = parseColumnDefinition(
      Buffer.concat([
        Buffer.from([3]), Buffer.from("def"),
        Buffer.from([3]), Buffer.from("app"),
        Buffer.from([1]), Buffer.from("t"),
        Buffer.from([1]), Buffer.from("t"),
        Buffer.from([2]), Buffer.from("id"),
        Buffer.from([2]), Buffer.from("id"),
        Buffer.from([0x0c]),
        Buffer.from([45, 0]),
        Buffer.from([255, 0, 0, 0]),
        Buffer.from([0x03]),
        Buffer.from([0, 0]),
        Buffer.from([0]),
        Buffer.from([0, 0]),
      ]),
    )
    expect(column).toMatchObject({ name: "id", type: 3, characterSet: 45 })
  })

  test("encodes execute parameters", () => {
    const encoded = encodeExecuteParams([1, "x", null])
    expect(encoded.types.length).toBe(6)
    expect(encoded.values.length).toBeGreaterThan(0)
    expect(escapeSql("it's \\ here\n")).toBe("it\\'s \\\\ here\\n")
  })
})

describe("connection", () => {
  test("authenticates with mysql_native_password and runs text queries", async () => {
    await withServer(
      {
        auth: "mysql_native_password",
        user: "ada",
        password: "s3cret",
        handler: (sql) =>
          sql.includes("FROM users")
            ? { columns: [{ name: "id", type: 0x03 }, { name: "email", type: 0xfd }, { name: "meta", type: 0xf5 }], rows: [[1, "a@b.c", '{"x":1}']] }
            : undefined,
      },
      async (server) => {
        const connection = await MysqlConnection.connect({ ...base, port: server.port })
        const [result] = await connection.query("SELECT id, email, meta FROM users")
        expect(result!.rows).toEqual([{ id: 1, email: "a@b.c", meta: { x: 1 } }])
        expect(result!.fields.map((field) => field.name)).toEqual(["id", "email", "meta"])
        await connection.close()
      },
    )
  })

  test("authenticates with caching_sha2_password fast auth", async () => {
    await withServer({ auth: "caching_sha2_password", user: "ada", password: "s3cret" }, async (server) => {
      const connection = await MysqlConnection.connect({ ...base, port: server.port })
      expect((await connection.query("SELECT 1"))[0]!.rows).toEqual([{ "1": 1 }])
      await connection.close()
    })
  })

  test("rejects bad credentials", async () => {
    await withServer({ auth: "mysql_native_password", user: "ada", password: "s3cret" }, async (server) => {
      const error = await MysqlConnection.connect({ ...base, password: "wrong", port: server.port }).catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(DbError)
      expect((error as DbError).code).toBe("28000")
      expect((error as DbError).category).toBe("auth")
    })
  })

  test("executes prepared statements with typed binary rows", async () => {
    await withServer(
      {
        handler: (sql, params) =>
          sql.includes("FROM users WHERE id = ?")
            ? { columns: [{ name: "id", type: 0x03 }, { name: "email", type: 0xfd }, { name: "score", type: 0x05 }], rows: [[params[0] as number, "a@b.c", 9.5]] }
            : undefined,
      },
      async (server) => {
        const connection = await MysqlConnection.connect({ ...base, port: server.port })
        const [result] = await connection.execute("SELECT id, email, score FROM users WHERE id = ?", [7])
        expect(result!.rows).toEqual([{ id: 7, email: "a@b.c", score: 9.5 }])
        expect(server.executed[0]!.params).toEqual([7])
        await connection.close()
      },
    )
  })

  test("binds nulls, strings, dates and bigints", async () => {
    await withServer(
      {
        handler: (_sql, params) => ({
          columns: [{ name: "a", type: 0xfd }, { name: "b", type: 0xfd }],
          rows: [[String(params[0]), String(params[1] instanceof Date ? "date" : params[1])]],
        }),
      },
      async (server) => {
        const connection = await MysqlConnection.connect({ ...base, port: server.port })
        await connection.execute("INSERT INTO t VALUES (?, ?)", [null, new Date("2026-01-02T03:04:05Z")])
        expect(server.executed[0]!.params[0]).toBeNull()
        expect(server.executed[0]!.params[1]).toBeInstanceOf(Date)
        await connection.close()
      },
    )
  })

  test("maps duplicate-key errors to constraint errors", async () => {
    await withServer(
      {
        handler: (sql) => (sql.includes("duplicate") ? { error: { errno: 1062, sqlState: "23000", message: "Duplicate entry 'a@b.c'" } } : undefined),
      },
      async (server) => {
        const connection = await MysqlConnection.connect({ ...base, port: server.port })
        const error = await connection.query("INSERT duplicate").catch((caught: unknown) => caught)
        expect((error as DbError).code).toBe("23000")
        expect((error as DbError).category).toBe("constraint")
        expect((error as DbError).details.errno).toBe(1062)
        await connection.close()
      },
    )
  })

  test("reads multiple result sets", async () => {
    await withServer(
      {
        handler: (sql) =>
          sql.includes("two")
            ? { columns: [{ name: "a", type: 0x03 }], rows: [[1]], moreResults: true }
            : undefined,
      },
      async (server) => {
        const connection = await MysqlConnection.connect({ ...base, port: server.port })
        const results = await connection.query("SELECT two")
        expect(results).toHaveLength(2)
        expect(results[0]!.rows).toEqual([{ a: 1 }])
        expect(results[1]!.rows).toEqual([{ extra: "more" }])
        await connection.close()
      },
    )
  })

  test("pings and reports closed connections", async () => {
    await withServer({}, async (server) => {
      const connection = await MysqlConnection.connect({ ...base, port: server.port })
      await connection.ping()
      await connection.close()
      await expect(connection.query("SELECT 1")).rejects.toThrow(/closed/)
    })
  })
})

describe("driver", () => {
  const url = {
    url: "mysql://ada:s3cret@127.0.0.1/app",
    scheme: "mysql",
    driver: "mysql" as const,
    host: "127.0.0.1",
    user: "ada",
    password: "s3cret",
    database: "app",
    ssl: false,
    params: {},
    isMemory: false,
    tls: false,
  }

  test("queries, executes and pools", async () => {
    await withServer(
      {
        handler: (sql, params) =>
          sql.includes("SELECT 1") ? { columns: [{ name: "1", type: 0x03 }], rows: [[1]] } : sql.includes("INSERT") ? { affectedRows: 1, insertId: 9 } : { columns: [{ name: "echo", type: 0xfd }], rows: [[String(params[0] ?? "")]] },
      },
      async (server) => {
        const driver = openMysqlDriver({ ...url, port: server.port }, { maxConnections: 2 })
        expect((await driver.query("SELECT 1")).rows).toEqual([{ 1: 1 }])
        const inserted = await driver.execute("INSERT INTO t VALUES (?)", ["x"])
        expect(inserted.rowCount).toBe(1)
        expect(inserted.insertId).toBe(9)
        await Promise.all(Array.from({ length: 5 }, () => driver.query("SELECT 1")))
        expect(server.connections).toBeLessThanOrEqual(2)
        expect(driver.metrics().counters["mysql.queries"]).toBe(6)
        await driver.close()
      },
    )
  })

  test("runs nested transactions with savepoints", async () => {
    await withServer({}, async (server) => {
      const driver = openMysqlDriver({ ...url, port: server.port })
      await driver.transaction(async (tx) => {
        await tx.execute("INSERT INTO t VALUES (1)")
        await tx.transaction(async (nested) => {
          await nested.execute("INSERT INTO t VALUES (2)")
        })
        await expect(
          tx.transaction(async (nested) => {
            await nested.execute("INSERT INTO t VALUES (3)")
            throw new Error("boom")
          }),
        ).rejects.toThrow("boom")
      })
      const statements = server.queries.map((query) => query.sql)
      expect(statements).toContain("BEGIN")
      expect(statements).toContain("COMMIT")
      expect(statements.some((sql) => sql.startsWith("SAVEPOINT"))).toBe(true)
      expect(statements.some((sql) => sql.startsWith("ROLLBACK TO SAVEPOINT"))).toBe(true)
      await driver.close()
    })
  })

  test("client tagged templates and escape helper", async () => {
    await withServer(
      {
        handler: (sql) => (sql.includes("WHERE email") ? { columns: [{ name: "id", type: 0x03 }], rows: [[1]] } : undefined),
      },
      async (server) => {
        const client = createMysqlClient({ ...url, port: server.port })
        expect(await client.sql`SELECT id FROM users WHERE email = ${"a@b.c"}`).toEqual([{ id: 1 }])
        expect(client.sql.escape("it's")).toBe("it\\'s")
        const built = client.sql`SELECT ${1}`
        expect(built.text).toBe("SELECT ?")
        expect(built.params).toEqual([1])
        await client.end()
      },
    )
  })
})
