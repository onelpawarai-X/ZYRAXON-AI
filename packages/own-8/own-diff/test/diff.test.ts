// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  applyPatch,
  applyPatches,
  changedRanges,
  computeEditScript,
  createPatch,
  createTwoFilesPatch,
  DiffMetrics,
  diffArrays,
  diffChars,
  diffJson,
  diffLines,
  diffSentences,
  diffWords,
  diffWordsWithSpace,
  parsePatch,
  PatchError,
  structuredPatch,
  tokenizeChars,
  tokenizeLines,
  tokenizeWords,
} from "../src/index"

const reconstruct = (changes: Array<{ value: string; added?: boolean; removed?: boolean }>) => ({
  before: changes.filter((c) => !c.added).map((c) => c.value).join(""),
  after: changes.filter((c) => !c.removed).map((c) => c.value).join(""),
})

describe("tokenisers", () => {
  test("chars keep surrogate pairs together", () => {
    expect(tokenizeChars("a😀b")).toEqual(["a", "😀", "b"])
  })

  test("words split punctuation from words", () => {
    expect(tokenizeWords("hello, world!")).toEqual(["hello", ",", " ", "world", "!"])
  })

  test("lines keep their terminator", () => {
    expect(tokenizeLines("a\nb\nc")).toEqual(["a\n", "b\n", "c"])
    expect(tokenizeLines("")).toEqual([])
  })
})

describe("diffChars", () => {
  test("produces a minimal edit script that reconstructs both sides", () => {
    const changes = diffChars("kitten", "sitting")
    const { before, after } = reconstruct(changes)
    expect(before).toBe("kitten")
    expect(after).toBe("sitting")
    const edits = changes.filter((c) => c.added || c.removed)
    expect(edits.length).toBeGreaterThan(0)
    expect(edits.length).toBeLessThanOrEqual(5)
  })

  test("identical strings produce one unchanged change", () => {
    const changes = diffChars("same", "same")
    expect(changes).toEqual([{ value: "same", count: 4 }])
  })

  test("handles insertion at the start and end", () => {
    expect(diffChars("bc", "abc")).toEqual([
      { value: "a", added: true, count: 1 },
      { value: "bc", count: 2 },
    ])
    expect(diffChars("ab", "abc")).toEqual([
      { value: "ab", count: 2 },
      { value: "c", added: true, count: 1 },
    ])
  })

  test("ignoreCase compares case-insensitively but preserves original text", () => {
    const changes = diffChars("Hello", "hello", { ignoreCase: true })
    expect(changes).toEqual([{ value: "Hello", count: 5 }])
  })
})

describe("diffWords / diffLines / diffSentences", () => {
  test("word diff marks replacements", () => {
    const changes = diffWords("the quick brown fox", "the slow brown fox")
    expect(changes.filter((c) => c.removed).map((c) => c.value).join("")).toBe("quick")
    expect(changes.filter((c) => c.added).map((c) => c.value).join("")).toBe("slow")
  })

  test("word diff with space keeps whitespace tokens", () => {
    const changes = diffWordsWithSpace("a b", "a  b")
    expect(reconstruct(changes).before).toBe("a b")
    expect(reconstruct(changes).after).toBe("a  b")
  })

  test("line diff reports counts per line", () => {
    const changes = diffLines("a\nb\nc\n", "a\nc\n")
    const removed = changes.find((c) => c.removed)
    expect(removed?.value).toBe("b\n")
    expect(removed?.count).toBe(1)
  })

  test("sentence diff isolates changed sentences", () => {
    const changes = diffSentences("One. Two. Three.", "One. Four. Three.")
    expect(changes.some((c) => c.added && c.value.includes("Four"))).toBe(true)
  })

  test("diffJson reports structural changes", () => {
    const changes = diffJson({ a: 1 }, { a: 2 })
    expect(changes.some((c) => c.removed && c.value.includes("1"))).toBe(true)
    expect(changes.some((c) => c.added && c.value.includes("2"))).toBe(true)
  })
})

describe("diffArrays", () => {
  test("diffs object arrays with a custom equality function", () => {
    const before = [{ id: 1 }, { id: 2 }, { id: 3 }]
    const after = [{ id: 1 }, { id: 3 }, { id: 4 }]
    const changes = diffArrays(before, after, { equals: (a, b) => a.id === b.id })
    expect(changes.some((c) => c.removed && c.value[0]?.id === 2)).toBe(true)
    expect(changes.some((c) => c.added && c.value[0]?.id === 4)).toBe(true)
  })
})

describe("metrics", () => {
  test("records comparisons and edit counts", () => {
    const metrics = new DiffMetrics()
    diffLines("a\nb\n", "a\nc\n", { metrics })
    const snapshot = metrics.snapshot()
    expect(snapshot.comparisons).toBeGreaterThan(0)
    expect(snapshot.edits).toBe(2)
    expect(snapshot.removed).toBe(1)
    expect(snapshot.added).toBe(1)
    expect(snapshot.durationMs).toBeGreaterThanOrEqual(0)
    metrics.reset()
    expect(metrics.snapshot().edits).toBe(0)
  })

  test("computeEditScript bounds work with maxEdits", () => {
    const before = Array.from({ length: 50 }, (_, i) => `a${i}`)
    const after = Array.from({ length: 50 }, (_, i) => `b${i}`)
    const { edits } = computeEditScript(before, after, undefined, 4)
    expect(edits).toBeGreaterThan(0)
  })
})

describe("patches", () => {
  const before = "one\ntwo\nthree\nfour\nfive\n"
  const after = "one\nTWO\nthree\nfour\nfive\nsix\n"

  test("structuredPatch splits distant changes into separate hunks", () => {
    const tight = structuredPatch("a.txt", "b.txt", before, after, undefined, undefined, { context: 1 })
    expect(tight.hunks.length).toBe(2)
    expect(tight.hunks[0]!.lines).toContain("-two")
    expect(tight.hunks[0]!.lines).toContain("+TWO")
    expect(tight.hunks[1]!.lines).toContain("+six")

    const loose = structuredPatch("a.txt", "b.txt", before, after, undefined, undefined, { context: 4 })
    expect(loose.hunks.length).toBe(1)
    expect(loose.hunks[0]!.lines).toContain("+six")
  })

  test("createPatch round-trips through applyPatch", () => {
    const patch = createPatch("file.txt", before, after)
    expect(patch).toContain("--- file.txt")
    expect(patch).toContain("+++ file.txt")
    expect(applyPatch(before, patch)).toBe(after)
  })

  test("parsePatch reads hunk headers", () => {
    const patch = createTwoFilesPatch("a", "b", before, after)
    const [parsed] = parsePatch(patch)
    expect(parsed?.oldFileName).toBe("a")
    expect(parsed?.newFileName).toBe("b")
    expect(parsed?.hunks[0]?.oldStart).toBe(1)
  })

  test("applyPatch tolerates shifted line numbers", () => {
    const patch = createPatch("file.txt", "x\ny\n", "x\nY\n")
    const shifted = "header\nmore\nx\ny\n"
    expect(applyPatch(shifted, patch)).toBe("header\nmore\nx\nY\n")
  })

  test("applyPatch throws when context does not match", () => {
    const patch = createPatch("file.txt", "alpha\nbeta\n", "alpha\nBETA\n")
    expect(() => applyPatch("completely\ndifferent\n", patch)).toThrow(PatchError)
  })

  test("applyPatches applies several patches in order", () => {
    const first = createPatch("f", "a\n", "b\n")
    const second = createPatch("f", "b\n", "c\n")
    expect(applyPatches("a\n", [first, second])).toBe("c\n")
  })

  test("changedRanges reports new-file line ranges", () => {
    const ranges = changedRanges(diffLines("a\nb\n", "a\nc\nd\n"))
    expect(ranges.length).toBeGreaterThan(0)
    expect(ranges.every((range) => range.start >= 0)).toBe(true)
  })
})

describe("performance", () => {
  test("diffs 2k lines in linear-ish time", () => {
    const before = Array.from({ length: 2000 }, (_, i) => `line ${i}\n`).join("")
    const after = before.replace("line 1000\n", "line one thousand\n")
    const started = performance.now()
    const changes = diffLines(before, after)
    const elapsed = performance.now() - started
    expect(changes.some((c) => c.added)).toBe(true)
    expect(elapsed).toBeLessThan(2000)
  })
})
