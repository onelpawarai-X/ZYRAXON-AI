// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { createServer } from "node:http"
import { DbError } from "@zyraxon-ai/own-db"
import { RedisCache, RedisClient, RespDecoder, createUpstashClient, decodeAll, encodeCommand, openRedisDriver, openUpstashDriver, respError, toPlain } from "../src/index.ts"
import { FakeRedisServer } from "./fake-server.ts"

async function withRedis<T>(fn: (server: FakeRedisServer) => Promise<T>, options: { password?: string; requireAuth?: boolean } = {}): Promise<T> {
  const server = new FakeRedisServer()
  if (options.password) {
    server.password = options.password
    server.requireAuth = options.requireAuth ?? false
  }
  await server.start()
  try {
    return await fn(server)
  } finally {
    await server.stop()
  }
}

const url = {
  url: "redis://127.0.0.1:6379/0",
  scheme: "redis",
  driver: "redis" as const,
  host: "127.0.0.1",
  port: 6379,
  database: "0",
  ssl: false,
  params: {},
  isMemory: false,
  tls: false,
}

describe("RESP codec", () => {
  test("encodes commands as bulk-string arrays", () => {
    expect(encodeCommand(["SET", "k", "v"]).toString()).toBe("*3\r\n$3\r\nSET\r\n$1\r\nk\r\n$1\r\nv\r\n")
  })

  test("decodes every RESP2/RESP3 type", () => {
    const input = Buffer.from("+OK\r\n-ERR bad\r\n:42\r\n$3\r\nfoo\r\n$-1\r\n*2\r\n:1\r\n$1\r\na\r\n%1\r\n$1\r\nk\r\n:1\r\n#t\r\n,1.5\r\n(12345678901234567890\r\n_\r\n")
    const values = decodeAll(input)
    expect(values[0]).toBe("OK")
    expect((values[1] as Error).message).toBe("ERR bad")
    expect(values[2]).toBe(42)
    expect(values[3]).toBe("foo")
    expect(values[4]).toBeNull()
    expect(values[5]).toEqual([1, "a"])
    expect(toPlain(values[6] as never)).toEqual({ k: 1 })
    expect(values[7]).toBe(true)
    expect(values[8]).toBe(1.5)
    expect(values[9]).toBe(12345678901234567890n)
    expect(values[10]).toBeNull()
  })

  test("handles partial frames", () => {
    const full = Buffer.from("*2\r\n$3\r\nfoo\r\n$3\r\nbar\r\n")
    for (let split = 1; split < full.length; split += 1) {
      const decoder = new RespDecoder()
      decoder.push(full.subarray(0, split))
      expect(decoder.next()).toBeUndefined()
      decoder.push(full.subarray(split))
      expect(decoder.next()).toEqual(["foo", "bar"])
    }
    expect(respError("WRONGTYPE nope").code).toBe("WRONGTYPE")
  })
})

describe("tcp client", () => {
  test("authenticates and runs typed commands", async () => {
    await withRedis(
      async (server) => {
        const client = await RedisClient.connect({ host: "127.0.0.1", port: server.port, password: "secret", database: 1 })
        expect(await client.ping()).toBe("PONG")
        expect(await client.set("user:1", "ada")).toBe("OK")
        expect(await client.get("user:1")).toBe("ada")
        expect(await client.incr("counter")).toBe(1)
        expect(await client.incr("counter", 4)).toBe(5)
        expect(await client.hset("h", { a: "1", b: "2" })).toBe(2)
        expect(await client.hgetall("h")).toEqual({ a: "1", b: "2" })
        expect(await client.lpush("list", "b", "a")).toBe(2)
        expect(await client.lrange("list", 0, -1)).toEqual(["a", "b"])
        expect(await client.sadd("set", "x", "y")).toBe(2)
        expect(await client.smembers("set")).toEqual(["x", "y"])
        expect(await client.exists("user:1")).toBe(1)
        expect(await client.del("user:1")).toBe(1)
        expect(await client.ttl("counter")).toBe(-1)
        expect(await client.expire("counter", 60)).toBe(1)
        expect(await client.ttl("counter")).toBeGreaterThan(0)
        expect(server.commands.map((command) => command[0])).toContain("AUTH")
        expect(server.commands.map((command) => command[0])).toContain("SELECT")
        await client.close()
      },
      { password: "secret", requireAuth: true },
    )
  })

  test("rejects bad credentials", async () => {
    await withRedis(
      async (server) => {
        const error = await RedisClient.connect({ host: "127.0.0.1", port: server.port, password: "wrong" }).catch((caught: unknown) => caught)
        expect(error).toBeInstanceOf(DbError)
        expect((error as DbError).code).toBe("WRONGPASS")
        expect((error as DbError).category).toBe("auth")
      },
      { password: "secret", requireAuth: true },
    )
  })

  test("pipelines commands in one round trip", async () => {
    await withRedis(async (server) => {
      const client = await RedisClient.connect({ host: "127.0.0.1", port: server.port })
      const results = await client.pipeline().set("a", "1").incr("a").get("a").exec()
      expect(results).toEqual(["OK", 2, "2"])
      expect(server.commands.map((command) => command[0])).toEqual(["SET", "INCR", "GET"])
      await client.close()
    })
  })

  test("runs MULTI/EXEC transactions", async () => {
    await withRedis(async (server) => {
      const client = await RedisClient.connect({ host: "127.0.0.1", port: server.port })
      const results = await client.multi().set("t", "1").incr("t").exec()
      expect(results).toEqual(["OK", 2])
      expect(server.commands.map((command) => command[0])).toEqual(["MULTI", "SET", "INCR", "EXEC"])
      await client.close()
    })
  })

  test("delivers pub/sub messages", async () => {
    await withRedis(async (server) => {
      const publisher = await RedisClient.connect({ host: "127.0.0.1", port: server.port })
      const subscriber = await RedisClient.connect({ host: "127.0.0.1", port: server.port })
      const received: string[] = []
      const unsubscribe = await subscriber.subscribe("events", (message) => received.push(message.payload))
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(await publisher.publish("events", "hello")).toBe(1)
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(received).toEqual(["hello"])
      await unsubscribe()
      await publisher.close()
      await subscriber.close()
    })
  })

  test("times out commands the server never answers", async () => {
    await withRedis(async (server) => {
      const client = await RedisClient.connect({ host: "127.0.0.1", port: server.port, commandTimeoutMs: 25 })
      const error = await client.command(["SLOW"]).catch((caught: unknown) => caught)
      expect((error as DbError).code).toBe("REDIS_TIMEOUT")
      expect((error as DbError).retryable).toBe(true)
      await client.close()
    })
  })

  test("reconnects after the server drops the connection", async () => {
    const server = new FakeRedisServer()
    const port = await server.start()
    const client = await RedisClient.connect({ host: "127.0.0.1", port })
    expect(await client.ping()).toBe("PONG")
    await server.stop()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(client.isReady).toBe(false)
    const restarted = new FakeRedisServer()
    await restarted.start(port)
    try {
      await new Promise((resolve) => setTimeout(resolve, 150))
      expect(await client.ping()).toBe("PONG")
      expect(client.isReady).toBe(true)
    } finally {
      await client.close()
      await restarted.stop()
    }
  })
})

describe("upstash REST client", () => {
  async function withHttp<T>(handler: (body: unknown, url: string) => { status?: number; body: unknown }, fn: (base: string) => Promise<T>): Promise<T> {
    const server = createServer((request, response) => {
      let raw = ""
      request.on("data", (chunk) => (raw += chunk))
      request.on("end", () => {
        const result = handler(raw.length > 0 ? JSON.parse(raw) : undefined, request.url ?? "/")
        response.statusCode = result.status ?? 200
        response.setHeader("content-type", "application/json")
        response.end(JSON.stringify(result.body))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()))
    const port = (server.address() as { port: number }).port
    try {
      return await fn(`http://127.0.0.1:${port}`)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }

  test("executes commands and pipelines", async () => {
    await withHttp(
      (body, path) => {
        if (path === "/pipeline") {
          return { body: (body as unknown[][]).map((command) => ({ result: command[0] === "GET" ? "v" : 1 })) }
        }
        return { body: { result: (body as unknown[])[0] === "GET" ? "value" : "OK" } }
      },
      async (base) => {
        const client = createUpstashClient({ url: base, token: "t" })
        expect(await client.get("k")).toBe("value")
        expect(await client.set("k", "v", { ex: 60 })).toBe("OK")
        expect(await client.pipeline([["GET", "a"], ["INCR", "b"]])).toEqual(["v", 1])
        expect(client.metricsSnapshot().counters["upstash.commands"]).toBe(3)
      },
    )
  })

  test("retries 5xx and maps auth errors", async () => {
    let attempts = 0
    await withHttp(
      () => {
        attempts += 1
        if (attempts === 1) return { status: 503, body: { error: "unavailable" } }
        return { status: 401, body: { error: "unauthorized" } }
      },
      async (base) => {
        const client = createUpstashClient({ url: base, token: "t", retries: 2, retry: { minDelayMs: 1, maxDelayMs: 2 } })
        const error = await client.command(["GET", "k"]).catch((caught: unknown) => caught)
        expect((error as DbError).category).toBe("auth")
        expect(attempts).toBe(2)
      },
    )
  })
})

describe("cache", () => {
  test("stores JSON with TTL and deduplicates concurrent misses", async () => {
    await withRedis(async (server) => {
      const client = await RedisClient.connect({ host: "127.0.0.1", port: server.port })
      const cache = new RedisCache(client, { ttl: 30, prefix: "app:" })
      let computed = 0
      const compute = async () => {
        computed += 1
        await new Promise((resolve) => setTimeout(resolve, 10))
        return { value: 42 }
      }
      const [first, second] = await Promise.all([cache.wrap("k", compute), cache.wrap("k", compute)])
      expect(first).toEqual({ value: 42 })
      expect(second).toEqual({ value: 42 })
      expect(computed).toBe(1)
      expect(await cache.get("k")).toEqual({ value: 42 })
      expect(await cache.del("k")).toBe(1)
      await client.close()
    })
  })
})

describe("driver", () => {
  test("exposes kv helpers and rejects SQL", async () => {
    await withRedis(async (server) => {
      const driver = openRedisDriver({ ...url, port: server.port })
      expect(await driver.set("k", "v")).toBe("OK")
      expect(await driver.get("k")).toBe("v")
      expect(await driver.command("PING")).toBe("PONG")
      expect(await driver.call(["ECHO", "x"])).toBe("x")
      expect(await driver.del("k")).toBe(1)
      await expect(driver.query("SELECT 1")).rejects.toThrow(/SQL queries on a Redis driver/)
      await driver.close()
    })
  })

  test("upstash driver over REST", async () => {
    const server = createServer((request, response) => {
      let raw = ""
      request.on("data", (chunk) => (raw += chunk))
      request.on("end", () => {
        const body = JSON.parse(raw) as unknown[]
        response.setHeader("content-type", "application/json")
        response.end(JSON.stringify({ result: body[0] === "GET" ? "rest" : "OK" }))
      })
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()))
    const port = (server.address() as { port: number }).port
    try {
      const driver = openUpstashDriver({ ...url, host: `127.0.0.1:${port}`, params: { url: `http://127.0.0.1:${port}` } })
      expect(await driver.get("k")).toBe("rest")
      expect(await driver.set("k", "v")).toBe("OK")
      await driver.close()
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})
