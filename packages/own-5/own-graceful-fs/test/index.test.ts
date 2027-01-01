// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import * as nodeFs from "node:fs"
import { createRequire } from "node:module"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import gracefulFs, {
  callSyncWithRetry,
  configure,
  isRetryable,
  metrics,
  patch,
  queueStats,
  resetMetrics,
  unpatch,
  wrapFunction,
} from "../src/index.ts"

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "own-graceful-fs-"))
  resetMetrics()
  configure({ maxRetries: 3, maxConcurrent: 256, retryDelay: 1 })
})

afterEach(() => {
  unpatch()
  rmSync(dir, { recursive: true, force: true })
})

function emfile(): NodeJS.ErrnoException {
  const error = new Error("too many open files") as NodeJS.ErrnoException
  error.code = "EMFILE"
  return error
}

describe("real filesystem operations", () => {
  test("callback API round-trip", async () => {
    const file = join(dir, "a.txt")
    await new Promise<void>((resolve, reject) =>
      (gracefulFs.writeFile as any)(file, "hello", (error: Error | null) => (error ? reject(error) : resolve())),
    )
    const content = await new Promise<string>((resolve, reject) =>
      (gracefulFs.readFile as any)(file, "utf8", (error: Error | null, data: string) => (error ? reject(error) : resolve(data))),
    )
    expect(content).toBe("hello")
    const stats = await new Promise<nodeFs.Stats>((resolve, reject) =>
      (gracefulFs.stat as any)(file, (error: Error | null, value: nodeFs.Stats) => (error ? reject(error) : resolve(value))),
    )
    expect(stats.isFile()).toBe(true)
  })

  test("sync API round-trip", () => {
    const file = join(dir, "b.txt")
    ;(gracefulFs.writeFileSync as any)(file, "sync")
    expect((gracefulFs.readFileSync as any)(file, "utf8")).toBe("sync")
    expect((gracefulFs.readdirSync as any)(dir)).toEqual(["b.txt"])
    ;(gracefulFs.mkdirSync as any)(join(dir, "nested"))
    expect(nodeFs.existsSync(join(dir, "nested"))).toBe(true)
  })

  test("promise API round-trip", async () => {
    const file = join(dir, "c.txt")
    await (gracefulFs.promises.writeFile as any)(file, "promises")
    expect(await (gracefulFs.promises.readFile as any)(file, "utf8")).toBe("promises")
    expect((await (gracefulFs.promises.stat as any)(file)).isFile()).toBe(true)
  })

  test("missing files surface ENOENT without retrying", async () => {
    const error = await new Promise<NodeJS.ErrnoException>((resolve) =>
      (gracefulFs.readFile as any)(join(dir, "missing"), (err: NodeJS.ErrnoException) => resolve(err)),
    )
    expect(error.code).toBe("ENOENT")
    expect(metrics.retries).toBe(0)
    expect(metrics.failures).toBe(1)
  })
})

describe("retry engine", () => {
  test("retries transient codes and then succeeds", async () => {
    let attempts = 0
    const flaky = wrapFunction(((value: number, callback: (error: NodeJS.ErrnoException | null, result?: number) => void) => {
      attempts++
      if (attempts < 3) return callback(emfile())
      callback(null, value * 2)
    }) as never) as unknown as (value: number, cb: (error: Error | null, result?: number) => void) => void

    const result = await new Promise<number>((resolve, reject) =>
      flaky(21, (error, value) => (error ? reject(error) : resolve(value!))),
    )
    expect(result).toBe(42)
    expect(attempts).toBe(3)
    expect(metrics.retries).toBe(2)
  })

  test("gives up after maxRetries", async () => {
    configure({ maxRetries: 2, retryDelay: 0 })
    let attempts = 0
    const alwaysBusy = wrapFunction(((callback: (error: NodeJS.ErrnoException | null) => void) => {
      attempts++
      callback(emfile())
    }) as never) as unknown as (cb: (error: NodeJS.ErrnoException | null) => void) => void

    const error = await new Promise<NodeJS.ErrnoException>((resolve) => alwaysBusy((err) => resolve(err!)))
    expect(error.code).toBe("EMFILE")
    expect(attempts).toBe(3)
    expect(metrics.failures).toBe(1)
  })

  test("does not retry non-transient errors", async () => {
    let attempts = 0
    const notFound = wrapFunction(((callback: (error: NodeJS.ErrnoException | null) => void) => {
      attempts++
      const error = new Error("nope") as NodeJS.ErrnoException
      error.code = "ENOENT"
      callback(error)
    }) as never) as unknown as (cb: (error: NodeJS.ErrnoException | null) => void) => void

    await new Promise<void>((resolve) => notFound(() => resolve()))
    expect(attempts).toBe(1)
  })

  test("classifies retryable codes", () => {
    expect(isRetryable({ code: "EMFILE" })).toBe(true)
    expect(isRetryable({ code: "EAGAIN" })).toBe(true)
    expect(isRetryable({ code: "ENOENT" })).toBe(false)
    expect(isRetryable(new Error("plain"))).toBe(false)
  })

  test("sync retries transient failures", () => {
    let attempts = 0
    const value = callSyncWithRetry(() => {
      attempts++
      if (attempts < 2) throw emfile()
      return "ok"
    }, [])
    expect(value).toBe("ok")
    expect(metrics.syncRetries).toBe(1)
  })
})

describe("concurrency", () => {
  test("never exceeds maxConcurrent", async () => {
    configure({ maxConcurrent: 2, retryDelay: 0 })
    let inFlight = 0
    let peak = 0
    const task = wrapFunction(((id: number, callback: (error: Error | null, id: number) => void) => {
      inFlight++
      peak = Math.max(peak, inFlight)
      setTimeout(() => {
        inFlight--
        callback(null, id)
      }, 5)
    }) as never) as unknown as (id: number, cb: (error: Error | null, id: number) => void) => void

    const results = await Promise.all(
      Array.from(
        { length: 10 },
        (_, index) => new Promise<number>((resolve, reject) => task(index, (error, id) => (error ? reject(error) : resolve(id)))),
      ),
    )
    expect(peak).toBe(2)
    expect(results).toHaveLength(10)
    expect(queueStats().peakActive).toBe(2)
  })
})

describe("patching", () => {
  test("patch swaps implementations and unpatch restores them", async () => {
    const mutableFs = createRequire(import.meta.url)("node:fs")
    const before = mutableFs.readFile
    patch()
    expect(mutableFs.readFile).not.toBe(before)
    resetMetrics()
    const error = await new Promise<NodeJS.ErrnoException>((resolve) =>
      mutableFs.readFile(join(dir, "absent.txt"), (err: NodeJS.ErrnoException) => resolve(err)),
    )
    expect(error.code).toBe("ENOENT")
    expect(metrics.calls).toBe(1)
    unpatch()
    expect(mutableFs.readFile).toBe(before)
  })
})
