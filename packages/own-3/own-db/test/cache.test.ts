// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { LruCache, QueryCache, SingleFlight, stableStringify } from "../src/index.ts"

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("LruCache", () => {
  test("evicts least recently used entries and reports stats", () => {
    const evicted: string[] = []
    const cache = new LruCache<number>({ max: 2, onEvict: (key) => void evicted.push(key) })
    cache.set("a", 1)
    cache.set("b", 2)
    expect(cache.get("a")).toBe(1)
    cache.set("c", 3)
    expect(cache.get("b")).toBeUndefined()
    expect(evicted).toEqual(["b"])
    expect(cache.stats()).toMatchObject({ hits: 1, misses: 1, evictions: 1, size: 2 })
  })

  test("expires entries after their TTL", () => {
    let now = 0
    const cache = new LruCache<string>({ now: () => now, ttlMs: 100 })
    cache.set("a", "x")
    now = 99
    expect(cache.get("a")).toBe("x")
    now = 100
    expect(cache.get("a")).toBeUndefined()
    expect(cache.stats().expirations).toBe(1)
  })

  test("delete and clear work", () => {
    const cache = new LruCache<number>()
    cache.set("a", 1).set("b", 2)
    expect(cache.delete("a")).toBe(true)
    expect(cache.size).toBe(1)
    cache.clear()
    expect(cache.size).toBe(0)
  })
})

describe("SingleFlight", () => {
  test("collapses concurrent loads", async () => {
    const flight = new SingleFlight<number>()
    let loads = 0
    const loader = async () => {
      loads += 1
      await delay(10)
      return 42
    }
    const [a, b, c] = await Promise.all([flight.run("k", loader), flight.run("k", loader), flight.run("k", loader)])
    expect([a, b, c]).toEqual([42, 42, 42])
    expect(loads).toBe(1)
    expect(flight.size).toBe(0)
  })

  test("does not cache failures", async () => {
    const flight = new SingleFlight<number>()
    await expect(
      flight.run("k", async () => {
        throw new Error("boom")
      }),
    ).rejects.toThrow("boom")
    expect(await flight.run("k", async () => 1)).toBe(1)
  })
})

describe("QueryCache", () => {
  test("serves repeated queries from cache and invalidates", async () => {
    const cache = new QueryCache({ ttlMs: 1_000 })
    let loads = 0
    const loader = async () => {
      loads += 1
      return { rows: [loads] }
    }
    const first = await cache.get(QueryCache.key("SELECT 1", []), loader)
    const second = await cache.get(QueryCache.key("SELECT 1", []), loader)
    expect(first).toEqual({ rows: [1] })
    expect(second).toEqual({ rows: [1] })
    expect(loads).toBe(1)
    cache.invalidate()
    expect(await cache.get(QueryCache.key("SELECT 1", []), loader)).toEqual({ rows: [2] })
    expect(cache.stats().invalidations).toBe(1)
  })

  test("keys are stable regardless of object key order", () => {
    expect(QueryCache.key("q", [{ a: 1, b: 2 }])).toBe(QueryCache.key("q", [{ b: 2, a: 1 }]))
    expect(QueryCache.key("q", [new Date("2026-01-01T00:00:00Z")])).toContain("2026-01-01")
    expect(stableStringify({ b: 1, a: [1, { d: 4, c: 3 }] })).toBe('{"a":[1,{"c":3,"d":4}],"b":1}')
  })
})
