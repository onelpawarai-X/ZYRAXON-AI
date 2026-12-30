// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const dir = mkdtempSync(join(tmpdir(), "zyraxon-journal-"))
process.env.ZYRAXON_JOURNAL_DB = join(dir, "journal.db")

const Journal = await import("../../src/memory/journal")

afterAll(async () => {
  await Journal.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(async () => {
  await Journal.close()
  for (const suffix of ["", "-wal", "-shm"]) rmSync(join(dir, `journal.db${suffix}`), { force: true })
})

describe("the record", () => {
  test("keeps every step in the order it happened", async () => {
    await Journal.append("s1", "user", "প্রথম কথা")
    await Journal.append("s1", "tool", "read package.json")
    await Journal.append("s1", "assistant", "দেখলাম")
    const log = await Journal.entries("s1")
    expect(log.map((entry) => entry.kind)).toEqual(["user", "tool", "assistant"])
    expect(log.map((entry) => entry.text)).toEqual(["প্রথম কথা", "read package.json", "দেখলাম"])
    expect(log.map((entry) => entry.seq)).toEqual([1, 2, 3])
  })

  test("a keyed step is written once however often the loop passes it", async () => {
    for (let step = 0; step < 12; step++) {
      await Journal.append("s1", "user", "একই মেসেজ", { key: "msg_1" })
    }
    expect(await Journal.entries("s1")).toHaveLength(1)
  })

  test("sessions do not see each other's steps", async () => {
    await Journal.append("s1", "user", "প্রথম সেশন")
    await Journal.append("s2", "user", "দ্বিতীয় সেশন")
    expect((await Journal.entries("s1")).map((entry) => entry.text)).toEqual(["প্রথম সেশন"])
  })

  test("the record survives closing and reopening the database", async () => {
    await Journal.append("s1", "user", "মুছে যাবে না")
    await Journal.close()
    expect((await Journal.entries("s1")).map((entry) => entry.text)).toEqual(["মুছে যাবে না"])
  })
})

describe("the block", () => {
  test("an empty session renders nothing", async () => {
    expect(await Journal.timeline("nobody")).toBe("")
  })

  test("every step is in the block, oldest first", async () => {
    await Journal.append("s1", "user", "রুট পরিষ্কার করো")
    await Journal.append("s1", "tool", "bash git rm FEATURES.txt")
    await Journal.append("s1", "assistant", "মুছে ফেলেছি")
    const block = await Journal.timeline("s1")
    expect(block).toContain("[SESSION SO FAR")
    expect(block).toContain("[/SESSION SO FAR]")
    expect(block.indexOf("রুট পরিষ্কার করো")).toBeLessThan(block.indexOf("git rm FEATURES.txt"))
    expect(block.indexOf("git rm FEATURES.txt")).toBeLessThan(block.indexOf("মুছে ফেলেছি"))
  })

  test("a long session is shortened, not emptied, and says how much it shortened", async () => {
    await Journal.append("s1", "user", "শুরু")
    for (let index = 0; index < 400; index++) {
      await Journal.append("s1", "tool", `read src/file-${index}.ts and it returned a long body of text ${"x".repeat(150)}`)
    }
    const block = await Journal.timeline("s1", 3_000)
    expect(block.length).toBeLessThan(4_500)
    expect(block).toContain("শুরু")
    expect(block).toMatch(/earlier steps/)
    expect(await Journal.entries("s1")).toHaveLength(401)
  })

  test("the person's own instructions are never the part that gets shortened away", async () => {
    await Journal.append("s1", "user", "সবসময় বাংলায় উত্তর দিবা।")
    for (let index = 0; index < 200; index++) {
      await Journal.append("s1", "tool", `step ${index} ${"y".repeat(200)}`)
    }
    await Journal.append("s1", "user", "রিলিজ কোরো না")
    const block = await Journal.timeline("s1", 2_000)
    expect(block).toContain("সবসময় বাংলায় উত্তর দিবা।")
    expect(block).toContain("রিলিজ কোরো না")
  })
})
