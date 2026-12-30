// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

// A real SQLite file on a temporary path, so the module is exercised the way
// the agent runs it: written once, read back later, still there after the
// connection is closed and reopened.
const dir = mkdtempSync(join(tmpdir(), "zyraxon-directives-"))
process.env.ZYRAXON_DIRECTIVES_DB = join(dir, "directives.db")

const Directives = await import("../../src/memory/directives")

afterAll(async () => {
  await Directives.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(async () => {
  await Directives.close()
  rmSync(join(dir, "directives.db"), { force: true })
  rmSync(join(dir, "directives.db-wal"), { force: true })
  rmSync(join(dir, "directives.db-shm"), { force: true })
})

describe("reading a rule out of a message", () => {
  test("keeps the instruction and drops the conversation around it", () => {
    const found = Directives.extract("আজকের কাজটা দেখো। সবসময় বাংলায় উত্তর দিবা। ধন্যবাদ")
    expect(found).toEqual(["সবসময় বাংলায় উত্তর দিবা।"])
  })

  test("keeps an English prohibition", () => {
    expect(Directives.extract("Please fix the header. Never touch the release workflow.")).toEqual([
      "Never touch the release workflow.",
    ])
  })

  test("a question is not an instruction", () => {
    expect(Directives.extract("তুমি কি সবসময় এটা করো?")).toEqual([])
  })

  test("a correction is kept and ranked above everything else", () => {
    const found = Directives.extract("না, আমি তো বলেছি পুশ করার আগে টেস্ট চালাতে হবে।")
    expect(found).toHaveLength(1)
    expect(found[0]).toContain("আমি তো বলেছি")
  })
})

describe("storing", () => {
  test("the same rule stated a hundred times is one row with a hundred hits", async () => {
    const rule = "সবসময় বাংলায় উত্তর দিবা।"
    for (let index = 0; index < 100; index++) {
      await Directives.capture(rule, { now: 1_000 + index })
    }
    const rules = await Directives.list()
    expect(rules).toHaveLength(1)
    expect(rules[0]?.hits).toBe(100)
    expect(rules[0]?.text).toBe(rule)
  })

  test("a repeat does not move the rule, so the block stays byte-identical", async () => {
    await Directives.capture("সবসময় বাংলায় উত্তর দিবা।", { now: 1_000 })
    await Directives.capture("Never touch the release workflow.", { now: 2_000 })
    const first = await Directives.render()
    await Directives.capture("সবসময় বাংলায় উত্তর দিবা।", { now: 9_000 })
    expect(await Directives.render()).toBe(first)
  })

  test("the same message is counted once however often the loop revisits it", async () => {
    for (let step = 0; step < 20; step++) {
      await Directives.capture("Never touch the release workflow.", { key: "msg_1" })
    }
    const rules = await Directives.list()
    expect(rules).toHaveLength(1)
    expect(rules[0]?.hits).toBe(1)
  })

  test("the rule survives closing and reopening the database", async () => {
    await Directives.capture("সবসময় বাংলায় উত্তর দিবা।")
    await Directives.close()
    const rules = await Directives.list()
    expect(rules.map((rule) => rule.text)).toEqual(["সবসময় বাংলায় উত্তর দিবা।"])
  })

  test("a rule stated again in the same words with different spacing is not duplicated", async () => {
    await Directives.capture("Never   touch the release workflow.")
    await Directives.capture("never touch the release workflow")
    expect(await Directives.list()).toHaveLength(1)
  })
})

describe("forgetting", () => {
  test("forget removes the matching rule", async () => {
    await Directives.capture("সবসময় বাংলায় উত্তর দিবা।")
    await Directives.capture("Never touch the release workflow.")
    expect(await Directives.forget("বাংলায় উত্তর")).toBe(1)
    expect((await Directives.list()).map((rule) => rule.text)).toEqual(["Never touch the release workflow."])
  })

  test("a retraction in the message removes the rule it refers to", async () => {
    await Directives.capture("সবসময় বাংলায় উত্তর দিবা।")
    await Directives.capture("ভুলে যাও বাংলায় উত্তর দিবা")
    expect(await Directives.list()).toHaveLength(0)
  })

  test("unpinning keeps the rule but drops it out of the pinned block first", async () => {
    await Directives.capture("Never touch the release workflow.")
    expect(await Directives.setPinned("release workflow", false)).toBe(1)
    const rules = await Directives.list()
    expect(rules).toHaveLength(1)
    expect(rules[0]?.pinned).toBe(false)
  })
})

describe("rendering", () => {
  test("an empty ledger renders nothing at all", async () => {
    expect(await Directives.render()).toBe("")
    expect(await Directives.tail()).toBe("")
  })

  test("the block carries the rules verbatim inside its markers", async () => {
    await Directives.capture("সবসময় বাংলায় উত্তর দিবা।")
    const block = await Directives.render()
    expect(block).toContain("[USER RULES")
    expect(block).toContain("[/USER RULES]")
    expect(block).toContain("- সবসময় বাংলায় উত্তর দিবা।")
  })

  test("the budget trims the list and says how many are still held", async () => {
    for (let index = 0; index < 40; index++) {
      await Directives.capture(`Always remember rule number ${index} without fail.`, { now: 1_000 + index })
    }
    const block = await Directives.render({ budget: 400 })
    expect(block).toContain("more rules are stored and still apply")
    expect(block.length).toBeLessThan(900)
  })

  test("the tail block is short and repeats the rules", async () => {
    await Directives.capture("Never touch the release workflow.")
    const tail = await Directives.tail()
    expect(tail).toContain("[RULES STILL IN FORCE]")
    expect(tail).toContain("Never touch the release workflow.")
    expect(tail.length).toBeLessThan(300)
  })
})
