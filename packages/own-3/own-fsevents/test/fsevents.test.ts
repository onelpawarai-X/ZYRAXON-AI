// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ITEM_CREATED, ITEM_IS_FILE, ITEM_MODIFIED, ITEM_REMOVED, watch, type EventInfo } from "../src/index.ts"

async function waitFor(predicate: () => boolean, timeoutMs = 4_000): Promise<void> {
  const started = Date.now()
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out")
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe("fsevents-compatible watcher", () => {
  test("emits change events with flags and info", async () => {
    const root = mkdtempSync(join(tmpdir(), "own-fsevents-"))
    try {
      const events: { path: string; flags: number; eventId: number; info?: EventInfo }[] = []
      const watcher = await watch(root, (path, flags, eventId, info) => {
        events.push({ path, flags, eventId, info })
      }, { pollIntervalMs: 20, debounceMs: 5 })
      expect(watcher.listenerCount("change")).toBe(0)

      writeFileSync(join(root, "created.txt"), "hello")
      await waitFor(() => events.length > 0)
      const created = events.find((event) => event.path.endsWith("created.txt"))!
      expect(created.flags & ITEM_CREATED).toBe(ITEM_CREATED)
      expect(created.flags & ITEM_IS_FILE).toBe(ITEM_IS_FILE)
      expect(created.eventId).toBeGreaterThan(0)
      expect(created.info?.type).toBe("file")

      writeFileSync(join(root, "created.txt"), "hello world")
      await waitFor(() => events.some((event) => event.path.endsWith("created.txt") && event.flags & ITEM_MODIFIED))
      rmSync(join(root, "created.txt"))
      await waitFor(() => events.some((event) => event.path.endsWith("created.txt") && event.flags & ITEM_REMOVED))

      const info = watcher.getInfo(join(root, "missing.txt"))
      expect(info.path.endsWith("missing.txt")).toBe(true)
      expect(watcher.getInfo(join(root, "created.txt")).eventId).toBeGreaterThan(0)
      watcher.close()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("supports event listeners and close()", async () => {
    const root = mkdtempSync(join(tmpdir(), "own-fsevents-"))
    try {
      const seen: string[] = []
      const watcher = await watch(root, () => undefined, { pollIntervalMs: 20, debounceMs: 5 })
      watcher.on("change", (path: string) => seen.push(path))
      writeFileSync(join(root, "listener.txt"), "x")
      await waitFor(() => seen.length > 0)
      let ended = false
      watcher.on("end", () => {
        ended = true
      })
      watcher.close()
      expect(ended).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
