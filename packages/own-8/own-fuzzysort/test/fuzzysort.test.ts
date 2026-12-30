// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  cleanup,
  editDistance,
  FuzzyIndex,
  FuzzyMetrics,
  go,
  goLazy,
  highlight,
  match,
  prepare,
  single,
} from "../src/index"

describe("match", () => {
  test("matches a subsequence and reports positions", () => {
    const result = match("abc", "a-b-c")
    expect(result?.positions).toEqual([0, 2, 4])
    expect(result!.score).toBeGreaterThan(0)
  })

  test("returns null when the query is not a subsequence", () => {
    expect(match("abc", "acb")).toBeNull()
  })

  test("prefers word boundaries over scattered matches", () => {
    const boundary = match("fb", "foo-bar")!
    const scattered = match("fb", "fxxb")!
    expect(boundary.score).toBeGreaterThan(scattered.score)
  })

  test("empty query matches everything with full score", () => {
    expect(match("", "anything")).toEqual({ positions: [], score: 1 })
  })
})

describe("single", () => {
  test("returns a normalised score and indexes", () => {
    const result = single("ses", "session-ui")!
    expect(result.target).toBe("session-ui")
    expect(result.indexes.length).toBe(3)
    expect(result.score).toBeGreaterThan(0.5)
    expect(result.score).toBeLessThanOrEqual(1)
  })

  test("respects the threshold", () => {
    expect(single("zzz", "session", { threshold: 0.1 })).toBeNull()
  })

  test("is case-insensitive by default and case-sensitive on request", () => {
    expect(single("ABC", "abc")).not.toBeNull()
    expect(single("ABC", "abc", { ignoreCase: false })).toBeNull()
  })

  test("folds diacritics", () => {
    expect(single("cafe", "Café")).not.toBeNull()
    expect(single("cafe", "Café", { ignoreDiacritics: false })).toBeNull()
  })

  test("allowTypo accepts a one-edit query", () => {
    expect(single("sessoin", "session", { allowTypo: true })).not.toBeNull()
    expect(single("sessoin", "session")).toBeNull()
  })

  test("scoreFn can re-rank", () => {
    const result = single("a", "abc", { scoreFn: () => 0.25 })!
    expect(result.score).toBe(0.25)
  })
})

describe("go", () => {
  const files = ["src/session/ui.ts", "src/session/session.ts", "docs/README.md", "src/util/strings.ts"]

  test("ranks exact-ish matches first", () => {
    const results = go("session", files)
    expect(results[0]!.target).toContain("session")
    expect(results.length).toBeGreaterThan(0)
  })

  test("respects limit", () => {
    expect(go("s", files, { limit: 2 })).toHaveLength(2)
  })

  test("searches object keys with weights", () => {
    const people = [
      { name: "Ada Lovelace", email: "ada@example.com" },
      { name: "Grace Hopper", email: "grace@navy.mil" },
    ]
    const results = go("navy", people, { keys: ["name", "email"] })
    expect(results).toHaveLength(1)
    expect(results[0]!.key).toBe("email")
    expect(results[0]!.target.name).toBe("Grace Hopper")

    const weighted = go("ada", people, { keys: ["name", "email"], keyWeights: { email: 0.5 } })
    expect(weighted[0]!.key).toBe("name")
  })

  test("records metrics", () => {
    const metrics = new FuzzyMetrics()
    go("session", files, { metrics })
    const snapshot = metrics.snapshot()
    expect(snapshot.candidates).toBe(files.length)
    expect(snapshot.matched).toBeGreaterThan(0)
    expect(snapshot.comparisons).toBeGreaterThan(0)
    expect(snapshot.durationMs).toBeGreaterThanOrEqual(0)
    metrics.reset()
    expect(metrics.snapshot().candidates).toBe(0)
  })

  test("returns no results for an impossible query", () => {
    expect(go("qqqq", files)).toEqual([])
  })
})

describe("highlight", () => {
  test("wraps matched characters", () => {
    const result = single("ses", "session-ui")!
    expect(highlight(result)).toBe("<b>ses</b>sion-ui")
  })

  test("supports custom tags", () => {
    const result = single("ui", "session-ui")!
    expect(highlight(result, "[", "]")).toBe("session-[ui]")
  })

  test("returns the raw text when nothing matched", () => {
    expect(highlight({ target: "abc", score: 1, indexes: [] })).toBe("abc")
  })
})

describe("editDistance", () => {
  test("computes bounded Levenshtein distance", () => {
    expect(editDistance("kitten", "sitting", 3)).toBe(3)
    expect(editDistance("abc", "abc")).toBe(0)
    expect(editDistance("abc", "xyz", 1)).toBe(2)
  })
})

describe("FuzzyIndex", () => {
  test("searches prepared targets repeatedly", () => {
    const index = new FuzzyIndex(["alpha", "beta", "gamma"])
    expect(index.size).toBe(3)
    expect(index.search("al")[0]!.target).toBe("alpha")
    index.add("alphabet")
    expect(index.search("alpha")).toHaveLength(2)
    index.remove("alpha")
    expect(index.search("alpha")[0]!.target).toBe("alphabet")
  })

  test("caches indexes by key", () => {
    cleanup()
    const first = FuzzyIndex.cached("langs", ["typescript", "javascript"])
    const second = FuzzyIndex.cached("langs", ["ignored"])
    expect(second).toBe(first)
    cleanup()
    expect(FuzzyIndex.cached("langs", ["fresh"])).not.toBe(first)
  })
})

describe("goLazy", () => {
  test("yields matches incrementally", () => {
    const generator = goLazy("a", ["alpha", "zzz", "beta"])
    expect([...generator].map((result) => result.target)).toEqual(["alpha", "beta"])
  })
})

describe("prepare", () => {
  test("normalises while preserving the original", () => {
    const prepared = prepare("Café Bar")
    expect(prepared.original).toBe("Café Bar")
    expect(prepared.normalised).toBe("cafe bar")
  })
})
