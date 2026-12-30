// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { arch, createWatcher, isAvailable, libc, platform, target } from "../src/index.ts"

describe("linux-arm64-glibc platform package", () => {
  test("reports its target metadata", () => {
    expect(platform).toBe("linux")
    expect(arch).toBe("arm64")
    expect(libc).toBe("glibc")
    expect(target).toBe("linux-arm64-glibc")
    expect(typeof isAvailable()).toBe("boolean")
  })

  test("watches files when the platform matches", async () => {
    if (!isAvailable()) {
      expect(isAvailable()).toBe(false)
      return
    }
    const root = mkdtempSync(join(tmpdir(), "own-watcher-target-"))
    try {
      const events: string[] = []
      const watcher = createWatcher(root, { debounceMs: 5, backend: "poll", pollIntervalMs: 20 })
      await watcher.start((batch) => {
        events.push(...batch.map((event) => event.relativePath))
      })
      writeFileSync(join(root, "file.txt"), "x")
      const started = Date.now()
      while (!events.includes("file.txt") && Date.now() - started < 4_000) await new Promise((resolve) => setTimeout(resolve, 20))
      expect(events).toContain("file.txt")
      await watcher.close()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
