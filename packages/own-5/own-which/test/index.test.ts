// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import which, { WhichError, cacheStats, clearCache, whichAllSync, whichSync } from "../src/index.ts"

let root: string
let binA: string
let binB: string

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "own-which-"))
  binA = join(root, "a")
  binB = join(root, "b")
  mkdirSync(binA)
  mkdirSync(binB)
  writeFileSync(join(binA, "tool"), "#!/bin/sh\necho a\n")
  writeFileSync(join(binB, "tool"), "#!/bin/sh\necho b\n")
  writeFileSync(join(binB, "other"), "#!/bin/sh\necho other\n")
  if (process.platform !== "win32") {
    chmodSync(join(binA, "tool"), 0o755)
    chmodSync(join(binB, "tool"), 0o755)
    chmodSync(join(binB, "other"), 0o644)
  }
})

afterAll(() => rmSync(root, { recursive: true, force: true }))

describe("whichSync", () => {
  test("finds the first match on PATH", () => {
    const found = whichSync("tool", { path: `${binA}:${binB}`, cache: false })
    expect(found).toBe(join(binA, "tool"))
  })

  test("returns null or throws when missing", () => {
    expect(whichSync("definitely-not-here", { path: binA, nothrow: true, cache: false })).toBeNull()
    expect(() => whichSync("definitely-not-here", { path: binA, cache: false })).toThrow(WhichError)
  })

  test("resolves relative commands against cwd", () => {
    if (process.platform === "win32") return
    expect(whichSync("./tool", { cwd: binA, cache: false })).toBe(join(binA, "tool"))
  })

  test("skips non-executable files on POSIX", () => {
    if (process.platform === "win32") return
    expect(whichSync("other", { path: binB, nothrow: true, cache: false })).toBeNull()
    expect(whichSync("other", { path: binB, nothrow: true, checkExecutable: false, cache: false })).toBe(join(binB, "other"))
  })

  test("honours a custom delimiter", () => {
    const found = whichSync("tool", { path: `${binA};${binB}`, delimiter: ";", cache: false })
    expect(found).toBe(join(binA, "tool"))
  })
})

describe("all matches", () => {
  test("returns every hit in PATH order", () => {
    const matches = whichAllSync("tool", { path: `${binA}:${binB}`, cache: false })
    expect(matches).toEqual([join(binA, "tool"), join(binB, "tool")])
  })

  test("async variant mirrors sync", async () => {
    expect(await which.all("tool", { path: `${binA}:${binB}`, cache: false })).toEqual([
      join(binA, "tool"),
      join(binB, "tool"),
    ])
  })
})

describe("caching", () => {
  test("serves repeat lookups from cache", () => {
    clearCache()
    const options = { path: `${binA}:${binB}`, cacheTtl: 10_000 }
    whichSync("tool", options)
    whichSync("tool", options)
    const stats = cacheStats()
    expect(stats.misses).toBe(1)
    expect(stats.hits).toBe(1)
  })

  test("cache:false bypasses the cache", () => {
    clearCache()
    whichSync("tool", { path: binA, cache: false })
    expect(cacheStats().size).toBe(0)
  })

  test("expired entries are recomputed", async () => {
    clearCache()
    const options = { path: binA, cacheTtl: 1 }
    expect(whichSync("tool", options)).toBe(join(binA, "tool"))
    await Bun.sleep(10)
    expect(whichSync("tool", options)).toBe(join(binA, "tool"))
    expect(cacheStats().misses).toBe(2)
  })
})

describe("async API", () => {
  test("resolves and rejects", async () => {
    expect(await which("tool", { path: binA, cache: false })).toBe(join(binA, "tool"))
    await expect(which("nope-nope", { path: binA, cache: false })).rejects.toBeInstanceOf(WhichError)
  })
})
