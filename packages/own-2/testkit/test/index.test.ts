// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, test } from "bun:test"
import {
  AssertionError,
  deepEqual,
  expect,
  jsonResponse,
  makeTempDir,
  readFile,
  runProcess,
  runtimePath,
  sseResponse,
  startTestServer,
  waitFor,
  writeFile,
} from "../src/index.ts"

const servers: Array<{ close: () => Promise<void> }> = []
afterAll(async () => {
  await Promise.all(servers.map((server) => server.close()))
})

describe("deepEqual", () => {
  test("ignores undefined properties like toEqual", () => {
    expect(deepEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true)
    expect(deepEqual({ a: 1 }, { a: 1, b: undefined }, true)).toBe(false)
  })

  test("compares special values", () => {
    expect(deepEqual(Number.NaN, Number.NaN)).toBe(true)
    expect(deepEqual(new Date(5), new Date(5))).toBe(true)
    expect(deepEqual(/a/g, /a/g)).toBe(true)
    expect(deepEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true)
    expect(deepEqual(new Map([["a", 1]]), new Map([["a", 1]]))).toBe(true)
    expect(deepEqual(new Set([1, 2]), new Set([2, 1]))).toBe(true)
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true)
    expect(deepEqual({ a: [1, 2] }, { a: [1, 3] })).toBe(false)
  })

  test("detects cycles without recursing forever", () => {
    const left: any = { name: "root" }
    left.self = left
    const right: any = { name: "root" }
    right.self = right
    expect(deepEqual(left, right)).toBe(true)
  })
})

describe("expect", () => {
  test("supports the matcher surface used across the suites", () => {
    expect(1).toBe(1)
    expect({ a: 1 }).toEqual({ a: 1 })
    expect([1, 2, 3]).toHaveLength(3)
    expect(1.234).toBeCloseTo(1.23, 2)
    expect(3).toBeGreaterThanOrEqual(3)
    expect(2).toBeLessThanOrEqual(2)
    expect("hello world").toMatch(/wor/)
    expect("hello").toStartWith("he")
    expect("hello").toEndWith("lo")
    expect(new Error("boom")).toBeInstanceOf(Error)
    expect({ a: { b: 2 } }).toHaveProperty("a.b", 2)
    expect([{ id: 1 }]).toContainEqual({ id: 1 })
    expect({ a: 1, b: 2 }).toMatchObject({ a: 1 })
    expect(() => {
      throw new TypeError("bad")
    }).toThrow(/bad/)
    expect(undefined).toBeUndefined()
    expect(1).not.toBe(2)
    expect({ a: 1 }).not.toEqual({ a: 2 })
  })

  test("reports the offending value", () => {
    let error: unknown
    try {
      expect({ tokens: 3 }).toEqual({ tokens: 4 })
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(AssertionError)
    expect((error as Error).message).toContain("tokens")
  })

  test("asserts on settled promises", async () => {
    await expect(Promise.resolve({ ok: true })).resolves.toEqual({ ok: true })
    await expect(Promise.reject(new Error("nope"))).rejects.toThrow(/nope/)
    await expect(Promise.reject(Object.assign(new Error("coded"), { code: "E_CODED" }))).rejects.toMatchObject({ code: "E_CODED" })
    await expect(Promise.resolve(undefined)).resolves.toBeUndefined()
    await expect(expect(1).resolves.toBe(1)).rejects.toThrow(/expected a promise/)
  })
})

describe("test server", () => {
  test("records requests and serves json and sse", async () => {
    const server = await startTestServer(async (request, body) => {
      if (request.url.includes("/sse")) return sseResponse(["data: one", "", "data: two", ""])
      return jsonResponse({ received: body, method: request.method })
    }, { basePath: "/v1" })
    servers.push(server)

    const json = await fetch(`${server.url}/echo`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer t" },
      body: JSON.stringify({ hi: 1 }),
    })
    expect(await json.json()).toEqual({ received: { hi: 1 }, method: "POST" })
    expect(server.requests[0]!.headers.get("authorization")).toBe("Bearer t")

    const sse = await fetch(`${server.url}/sse`)
    const text = await sse.text()
    expect(text).toContain("data: two")
    expect(server.seen("/v1/echo")).toHaveLength(1)

    await server.close()
    servers.pop()
  })
})

describe("process helpers", () => {
  test("runs a child process and reads temp files", async () => {
    const { dir, remove } = makeTempDir("own-testkit-")
    try {
      writeFile(`${dir}/in.txt`, "payload")
      expect(readFile(`${dir}/in.txt`)).toBe("payload")
      const result = await runProcess(runtimePath, ["-e", "process.stdout.write('ok')"])
      expect(result.stdout).toBe("ok")
      expect(result.code).toBe(0)
    } finally {
      remove()
    }
  })

  test("waits for async conditions", async () => {
    let counter = 0
    const value = await waitFor(() => (++counter === 3 ? counter : undefined), { intervalMs: 1 })
    expect(value).toBe(3)
  })
})
