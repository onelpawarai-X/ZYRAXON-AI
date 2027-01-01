// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { Metrics, Pool, retry, RetryExhaustedError, retryDelay } from "../src/index.ts"
import { DbError } from "../src/errors.ts"

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe("Pool", () => {
  test("reuses idle resources and never exceeds max", async () => {
    let created = 0
    const pool = new Pool<{ id: number }>({
      max: 2,
      min: 0,
      create: () => ({ id: ++created }),
      acquireTimeoutMs: 100,
      idleTimeoutMs: 0,
    })
    const [a, b] = await Promise.all([pool.acquire(), pool.acquire()])
    expect(created).toBe(2)
    const pending = pool.acquire()
    await delay(10)
    expect(pool.stats.waiting).toBe(1)
    await pool.release(a)
    const c = await pending
    expect(c.id).toBe(a.id)
    await pool.release(b)
    await pool.release(c)
    expect(pool.stats.created).toBe(2)
    expect(pool.stats.reused).toBe(1)
    await pool.drain()
  })

  test("times out waiters and reports it", async () => {
    const pool = new Pool<number>({ max: 1, create: () => 1, acquireTimeoutMs: 25 })
    const held = await pool.acquire()
    await expect(pool.acquire()).rejects.toThrow(/timed out/)
    expect(pool.stats.timedOut).toBe(1)
    await pool.release(held)
    await pool.drain()
  })

  test("drops invalid resources on acquire and recreates", async () => {
    let created = 0
    const destroyed: number[] = []
    const pool = new Pool<number>({
      max: 1,
      create: () => ++created,
      validate: (resource) => resource >= 2,
      destroy: (resource) => void destroyed.push(resource),
      acquireTimeoutMs: 50,
      idleTimeoutMs: 0,
    })
    const first = await pool.acquire()
    await pool.release(first)
    const second = await pool.acquire()
    expect(second.resource).toBe(2)
    expect(destroyed).toEqual([1])
    await pool.release(second)
    await pool.drain()
  })

  test("runs work through use() and releases even on failure", async () => {
    const pool = new Pool<number>({ max: 1, create: () => 7 })
    await expect(
      pool.use(() => {
        throw new Error("boom")
      }),
    ).rejects.toThrow("boom")
    expect(pool.stats.inUse).toBe(0)
    expect(await pool.use((value) => value * 2)).toBe(14)
    await pool.drain()
  })

  test("drains idle resources and rejects new acquisitions", async () => {
    const destroyed: number[] = []
    const pool = new Pool<number>({ max: 2, min: 1, create: () => 5, destroy: (value) => void destroyed.push(value), idleTimeoutMs: 0 })
    await pool.warm()
    expect(pool.stats.idle).toBe(1)
    await pool.drain()
    expect(destroyed.length).toBe(1)
    await expect(pool.acquire()).rejects.toThrow(/closed/)
  })

  test("publishes metrics", async () => {
    const metrics = new Metrics()
    const pool = new Pool<number>({ max: 1, create: () => 1, metrics, idleTimeoutMs: 0 })
    await pool.use((value) => value)
    const snapshot = metrics.snapshot()
    expect(snapshot.counters["pool.created"]).toBe(1)
    expect(snapshot.histograms["pool.createMs"]?.count).toBe(1)
    await pool.drain()
  })
})

describe("retry", () => {
  test("retries retryable errors with exponential backoff", async () => {
    let attempts = 0
    const delays: number[] = []
    const result = await retry(
      async () => {
        attempts += 1
        if (attempts < 3) throw new DbError({ code: "DB_CONNECTION", category: "connection", message: "reset" })
        return "ok"
      },
      { attempts: 5, minDelayMs: 1, maxDelayMs: 4, onRetry: (_error, _attempt, delayMs) => void delays.push(delayMs) },
    )
    expect(result).toBe("ok")
    expect(attempts).toBe(3)
    expect(delays).toHaveLength(2)
  })

  test("does not retry non-retryable errors", async () => {
    let attempts = 0
    const failure = await retry(
      async () => {
        attempts += 1
        throw new DbError({ code: "DB_SYNTAX", category: "syntax", message: "bad" })
      },
      { attempts: 5 },
    ).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(DbError)
    expect((failure as DbError).code).toBe("DB_SYNTAX")
    expect(attempts).toBe(1)
  })

  test("honours retry-after hints", () => {
    const error = new DbError({ code: "DB_RATE", category: "connection", message: "slow down", details: { retryAfterMs: 900 } })
    expect(retryDelay(1, { minDelayMs: 10, maxDelayMs: 100 }, error)).toBeGreaterThanOrEqual(900)
  })

  test("reports the number of attempts when exhausted", async () => {
    const failure = await retry(
      async () => {
        throw new DbError({ code: "DB_CONNECTION", category: "connection", message: "nope" })
      },
      { attempts: 3, minDelayMs: 1, maxDelayMs: 1 },
    ).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(RetryExhaustedError)
    expect((failure as RetryExhaustedError).attempts).toBe(3)
  })
})
