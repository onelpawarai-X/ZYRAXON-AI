// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Watcher, collapseEvents, createMatcher, diffSnapshots, globToRegExp, hasMagic, scan, subscribe, type WatchEvent } from "../src/index.ts"

function workspace(): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "own-watcher-"))
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}

async function waitFor(predicate: () => boolean, timeoutMs = 4_000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out waiting for watcher events")
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe("glob", () => {
  test("converts globs to regular expressions", () => {
    expect(globToRegExp("**/*.ts").test("src/a/b.ts")).toBe(true)
    expect(globToRegExp("**/*.ts").test("a.ts")).toBe(true)
    expect(globToRegExp("src/*.ts").test("src/a/b.ts")).toBe(false)
    expect(globToRegExp("file?.txt").test("file1.txt")).toBe(true)
    expect(globToRegExp("*.{js,ts}").test("a.ts")).toBe(true)
    expect(globToRegExp("[ab].txt").test("b.txt")).toBe(true)
    expect(hasMagic("src/*.ts")).toBe(true)
    expect(hasMagic("src/index.ts")).toBe(false)
  })

  test("applies include and exclude matchers", () => {
    const matcher = createMatcher({ include: ["**/*.ts"], exclude: ["**/*.test.ts", "node_modules/**"] })
    expect(matcher.matches("src/index.ts")).toBe(true)
    expect(matcher.matches("src/index.test.ts")).toBe(false)
    expect(matcher.matches("node_modules/pkg/index.ts")).toBe(false)
    expect(matcher.matches("README.md")).toBe(false)
  })
})

describe("snapshots", () => {
  test("scans and diffs directories", async () => {
    const { root, cleanup } = workspace()
    try {
      mkdirSync(join(root, "src"))
      writeFileSync(join(root, "src", "a.ts"), "a")
      writeFileSync(join(root, "b.md"), "b")
      const first = await scan(root)
      expect([...first.keys()]).toEqual(["b.md", "src", "src/a.ts"])
      expect(first.get("src")!.isDirectory).toBe(true)

      writeFileSync(join(root, "src", "a.ts"), "changed content")
      writeFileSync(join(root, "c.ts"), "c")
      rmSync(join(root, "b.md"))
      const second = await scan(root)
      const events = diffSnapshots(root, first, second)
      const summary = events.map((event) => `${event.type}:${event.relativePath}`).sort()
      expect(summary).toEqual(["create:c.ts", "delete:b.md", "update:src/a.ts"])
      expect(events.every((event) => event.path.startsWith(root))).toBe(true)
    } finally {
      cleanup()
    }
  })

  test("honours ignore predicates and depth limits", async () => {
    const { root, cleanup } = workspace()
    try {
      mkdirSync(join(root, "node_modules", "pkg"), { recursive: true })
      mkdirSync(join(root, "src", "nested"), { recursive: true })
      writeFileSync(join(root, "node_modules", "pkg", "index.js"), "x")
      writeFileSync(join(root, "src", "nested", "deep.ts"), "y")
      const snapshot = await scan(root, { ignore: (path) => path.startsWith("node_modules") })
      expect(snapshot.has("node_modules")).toBe(false)
      expect(snapshot.has("src/nested/deep.ts")).toBe(true)
      const shallow = await scan(root, { maxDepth: 1 })
      expect(shallow.has("src/nested")).toBe(true)
      expect(shallow.has("src/nested/deep.ts")).toBe(false)
    } finally {
      cleanup()
    }
  })

  test("collapses child events under created or deleted directories", () => {
    const events: WatchEvent[] = [
      { type: "create", path: "/r/dir", relativePath: "dir", isDirectory: true },
      { type: "create", path: "/r/dir/a", relativePath: "dir/a", isDirectory: false },
      { type: "delete", path: "/r/old", relativePath: "old", isDirectory: true },
      { type: "delete", path: "/r/old/b", relativePath: "old/b", isDirectory: false },
      { type: "update", path: "/r/keep", relativePath: "keep", isDirectory: false },
    ]
    expect(collapseEvents(events).map((event) => event.relativePath)).toEqual(["dir", "dir/a", "old", "keep"])
  })
})

describe("watcher", () => {
  test("emits debounced batches with polling", async () => {
    const { root, cleanup } = workspace()
    try {
      const batches: WatchEvent[][] = []
      const watcher = new Watcher(root, { backend: "poll", pollIntervalMs: 30, debounceMs: 5 })
      await watcher.start((events) => {
        batches.push(events)
      })
      expect(watcher.backend).toBe("poll")

      writeFileSync(join(root, "a.txt"), "1")
      await waitFor(() => batches.flat().some((event) => event.type === "create" && event.relativePath === "a.txt"))

      writeFileSync(join(root, "a.txt"), "longer content")
      await waitFor(() => batches.flat().some((event) => event.type === "update" && event.relativePath === "a.txt"))

      rmSync(join(root, "a.txt"))
      await waitFor(() => batches.flat().some((event) => event.type === "delete" && event.relativePath === "a.txt"))

      expect(watcher.metricsSnapshot().counters["watcher.scans"]).toBeGreaterThan(1)
      expect(watcher.metricsSnapshot().counters["watcher.batches"]).toBeGreaterThanOrEqual(3)
      await watcher.close()
    } finally {
      cleanup()
    }
  })

  test("filters include and ignore patterns", async () => {
    const { root, cleanup } = workspace()
    try {
      mkdirSync(join(root, "node_modules"))
      const events: WatchEvent[] = []
      const watcher = new Watcher(root, { backend: "poll", pollIntervalMs: 25, debounceMs: 5, include: ["**/*.ts"], ignore: ["node_modules/**"] })
      await watcher.start((batch) => {
        events.push(...batch)
      })
      writeFileSync(join(root, "keep.ts"), "keep")
      writeFileSync(join(root, "skip.md"), "skip")
      writeFileSync(join(root, "node_modules", "x.ts"), "ignored")
      await waitFor(() => events.some((event) => event.relativePath === "keep.ts"))
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(events.map((event) => event.relativePath)).toEqual(["keep.ts"])
      await watcher.close()
    } finally {
      cleanup()
    }
  })

  test("watches new nested directories and rescan()", async () => {
    const { root, cleanup } = workspace()
    try {
      const events: WatchEvent[] = []
      const watcher = new Watcher(root, { backend: "poll", pollIntervalMs: 20, debounceMs: 5 })
      await watcher.start((batch) => {
        events.push(...batch)
      })
      mkdirSync(join(root, "nested"))
      writeFileSync(join(root, "nested", "file.ts"), "x")
      await waitFor(() => events.some((event) => event.relativePath === "nested/file.ts"))
      writeFileSync(join(root, "nested", "manual.ts"), "y")
      const forced = await watcher.rescan()
      expect(forced.map((event) => event.relativePath)).toContain("nested/manual.ts")
      await watcher.close()
      expect(await watcher.rescan()).toEqual([])
    } finally {
      cleanup()
    }
  })

  test("fs backend reports changes and closes cleanly", async () => {
    const { root, cleanup } = workspace()
    try {
      const events: WatchEvent[] = []
      const watcher = new Watcher(root, { backend: "fs", debounceMs: 10 })
      await watcher.start((batch) => {
        events.push(...batch)
      })
      expect(watcher.backend).toBe("fs")
      writeFileSync(join(root, "fs.txt"), "hello")
      await waitFor(() => events.some((event) => event.relativePath === "fs.txt"))
      await watcher.close()
    } finally {
      cleanup()
    }
  })

  test("subscribe() returns an unsubscribable handle", async () => {
    const { root, cleanup } = workspace()
    try {
      const events: WatchEvent[] = []
      const subscription = await subscribe(root, (batch) => {
        events.push(...batch)
      }, { backend: "poll", pollIntervalMs: 20, debounceMs: 5 })
      writeFileSync(join(root, "sub.txt"), "x")
      await waitFor(() => events.length > 0)
      await subscription.unsubscribe()
    } finally {
      cleanup()
    }
  })
})
