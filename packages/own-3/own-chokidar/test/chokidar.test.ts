// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { FSWatcher, watch } from "../src/index.ts"

async function waitFor(predicate: () => boolean, timeoutMs = 4_000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out")
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe("chokidar-compatible watcher", () => {
  test("emits add, change, unlink and addDir events", async () => {
    const root = mkdtempSync(join(tmpdir(), "own-chokidar-"))
    try {
      const events: [string, string][] = []
      const watcher = watch(root, { usePolling: true, interval: 20, ignored: ["ignored/**"] })
      watcher.on("all", (event: string, path: string) => events.push([event, path]))
      await new Promise<void>((resolve) => watcher.once("ready", () => resolve()))

      mkdirSync(join(root, "nested"))
      writeFileSync(join(root, "nested", "file.txt"), "one")
      await waitFor(() => events.some(([event, path]) => event === "add" && path.endsWith("nested/file.txt")))
      expect(events.some(([event, path]) => event === "addDir" && path.endsWith("nested"))).toBe(true)

      writeFileSync(join(root, "nested", "file.txt"), "two much longer")
      await waitFor(() => events.some(([event, path]) => event === "change" && path.endsWith("nested/file.txt")))

      rmSync(join(root, "nested", "file.txt"))
      await waitFor(() => events.some(([event, path]) => event === "unlink" && path.endsWith("nested/file.txt")))
      await watcher.close()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("tracks watched paths and unwatch()", async () => {
    const root = mkdtempSync(join(tmpdir(), "own-chokidar-"))
    try {
      writeFileSync(join(root, "a.txt"), "a")
      const watcher = new FSWatcher({ usePolling: true, interval: 20, cwd: root })
      watcher.add(root)
      await watcher.start()
      writeFileSync(join(root, "b.txt"), "b")
      await waitFor(() => Object.values(watcher.getWatched()).some((entries) => entries.some((entry) => entry.endsWith("b.txt"))))
      const watched = watcher.getWatched()
      expect(Object.keys(watched)).toContain(".")
      watcher.unwatch("b.txt")
      expect(Object.values(watcher.getWatched()).flat()).not.toContain("b.txt")
      await watcher.close()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("supports awaitWriteFinish and ignored predicates", async () => {
    const root = mkdtempSync(join(tmpdir(), "own-chokidar-"))
    try {
      const events: [string, string][] = []
      const watcher = watch(root, { usePolling: true, interval: 20, awaitWriteFinish: { stabilityThreshold: 30 }, ignored: (path) => path.startsWith("skip") })
      watcher.on("all", (event: string, path: string) => events.push([event, path]))
      await new Promise<void>((resolve) => watcher.once("ready", () => resolve()))
      writeFileSync(join(root, "skip.txt"), "ignored")
      writeFileSync(join(root, "keep.txt"), "kept")
      await waitFor(() => events.some(([event, path]) => event === "add" && path === "keep.txt"))
      await new Promise((resolve) => setTimeout(resolve, 150))
      expect(events.some(([, path]) => path === "skip.txt")).toBe(false)
      await watcher.close()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
