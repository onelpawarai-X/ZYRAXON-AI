// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  applyFilePatch,
  applyPatches,
  canApply,
  collapseContext,
  createPatch,
  diffChars,
  diffLines,
  diffSequences,
  diffStats,
  diffWords,
  formatPatch,
  groupDiff,
  hunkLabel,
  longestCommonSubsequence,
  parsePatch,
  patchStats,
  reversePatch,
  similarity,
  summarizePatch,
  toSplitRows,
  toUnifiedLines,
  tokenizeWords,
  wordDiff,
} from "../src/index.ts"

describe("Myers diff", () => {
  test("computes a minimal edit script", () => {
    const entries = diffSequences([1, 2, 3], [1, 3, 4])
    expect(entries.map((entry) => `${entry.type}:${entry.value}`)).toEqual([
      "equal:1",
      "delete:2",
      "equal:3",
      "insert:4",
    ])
    expect(diffSequences([], [1])).toEqual([{ type: "insert", value: 1, aIndex: 0, bIndex: 0 }])
    expect(diffSequences([1], [])).toEqual([{ type: "delete", value: 1, aIndex: 0, bIndex: 0 }])
    expect(diffSequences([1, 2], [1, 2]).every((entry) => entry.type === "equal")).toBe(true)
  })

  test("handles insertions at both ends", () => {
    const entries = diffSequences(["b"], ["a", "b", "c"])
    expect(entries.filter((entry) => entry.type === "insert").map((entry) => entry.value)).toEqual(["a", "c"])
  })

  test("line and word diffs", () => {
    const lines = diffLines("one\ntwo\nthree", "one\nthree")
    expect(diffStats(lines)).toEqual({ additions: 0, deletions: 1, unchanged: 2 })
    expect(tokenizeWords("hello, world!")).toEqual(["hello", ",", " ", "world", "!"])
    const words = diffWords("the quick fox", "the slow fox")
    expect(words.filter((entry) => entry.type === "delete").map((entry) => entry.value)).toEqual(["quick"])
    expect(words.filter((entry) => entry.type === "insert").map((entry) => entry.value)).toEqual(["slow"])
    const chars = diffChars("abc", "axc")
    expect(diffStats(chars)).toEqual({ additions: 1, deletions: 1, unchanged: 2 })
  })

  test("grouping, similarity and LCS", () => {
    const groups = groupDiff(diffSequences(["a", "b"], ["a", "c"]))
    expect(groups.map((group) => group.type)).toEqual(["equal", "delete", "insert"])
    expect(similarity(["a", "b"], ["a", "b"])).toBe(1)
    expect(similarity([], [])).toBe(1)
    expect(similarity(["a"], ["b"])).toBe(0)
    expect(longestCommonSubsequence([1, 2, 3, 4], [2, 4, 5])).toEqual([2, 4])
  })
})

describe("patch creation and parsing", () => {
  const before = "line 1\nline 2\nline 3\nline 4\nline 5\nline 6\nline 7"
  const after = "line 1\nline 2 changed\nline 3\nline 4\nline 5\nline 6\nline 7\nline 8"

  test("creates hunks with context", () => {
    const patch = createPatch(before, after, { oldPath: "file.txt", newPath: "file.txt", context: 1 })
    expect(patch.hunks.length).toBe(2)
    const allLines = patch.hunks.flatMap((hunk) => hunk.lines)
    expect(allLines.some((line) => line.type === "delete" && line.content === "line 2")).toBe(true)
    expect(allLines.some((line) => line.type === "add" && line.content === "line 8")).toBe(true)
    expect(patch.hunks[1]!.newStart).toBeGreaterThan(patch.hunks[0]!.newStart)
  })

  test("formats and parses a round trip", () => {
    const patch = createPatch(before, after, { oldPath: "file.txt", newPath: "file.txt" })
    const text = formatPatch([patch])
    expect(text).toContain("--- a/file.txt")
    expect(text).toContain("+++ b/file.txt")
    expect(text).toContain("@@")
    const parsed = parsePatch(text)
    expect(parsed.length).toBe(1)
    expect(parsed[0]!.oldPath).toBe("file.txt")
    expect(parsed[0]!.newPath).toBe("file.txt")
    expect(parsed[0]!.hunks.length).toBe(patch.hunks.length)
    expect(applyFilePatch(before, parsed[0]!)).toBe(after)
  })

  test("applies patches and verifies context", () => {
    const patch = createPatch("a\nb\nc", "a\nB\nc")
    expect(canApply("a\nb\nc", patch)).toBe(true)
    expect(canApply("x\nb\nc", patch)).toBe(false)
    expect(applyPatches("a\nb\nc", [patch])).toBe("a\nB\nc")
    expect(patchStats([patch])).toEqual({ files: 1, additions: 1, deletions: 1, hunks: 1 })
  })

  test("reverses a patch", () => {
    const patch = createPatch("a\nb\nc", "a\nB\nc")
    const reversed = reversePatch(patch)
    expect(applyFilePatch("a\nB\nc", reversed)).toBe("a\nb\nc")
    expect(reversed.hunks[0]!.lines.find((line) => line.type === "add")!.content).toBe("b")
  })

  test("parses git style headers and multi-file patches", () => {
    const text = [
      "diff --git a/one.txt b/one.txt",
      "index 123..456 100644",
      "--- a/one.txt",
      "+++ b/one.txt",
      "@@ -1 +1 @@",
      "-old",
      "+new",
      "diff --git a/two.txt b/two.txt",
      "--- a/two.txt",
      "+++ b/two.txt",
      "@@ -1,2 +1,2 @@",
      " keep",
      "-gone",
      "+added",
      "",
    ].join("\n")
    const patches = parsePatch(text)
    expect(patches.length).toBe(2)
    expect(patches[0]!.hunks[0]!.lines.map((line) => line.type)).toEqual(["delete", "add"])
    expect(patches[1]!.hunks[0]!.oldCount).toBe(2)
    expect(patches[1]!.hunks[0]!.newCount).toBe(2)
  })

  test("detects new and deleted files", () => {
    const created = parsePatch("--- /dev/null\n+++ b/new.txt\n@@ -0,0 +1 @@\n+hello\n")
    expect(created[0]!.isNew).toBe(true)
    const removed = parsePatch("--- a/old.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-bye\n")
    expect(removed[0]!.isDeleted).toBe(true)
    const binary = parsePatch("--- a/x.bin\n+++ b/x.bin\nBinary files a/x.bin and b/x.bin differ\n")
    expect(binary[0]!.binary).toBe(true)
    expect(() => applyFilePatch("", binary[0]!)).toThrow(/binary/)
  })

  test("no newline markers are preserved", () => {
    const patch = parsePatch(
      "--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n\\ No newline at end of file\n",
    )
    expect(patch[0]!.hunks[0]!.lines[0]!.noNewline).toBe(true)
    const text = formatPatch(patch)
    expect(text).toContain("\\ No newline at end of file")
  })
})

describe("diff views", () => {
  const patch = createPatch("a\nb\nc\nd", "a\nB\nc\nD\ne", { oldPath: "f", newPath: "f" })

  test("unified lines expose numbers and hunk indexes", () => {
    const lines = toUnifiedLines(patch)
    const added = lines.find((line) => line.type === "add")!
    expect(added.newLine).not.toBeNull()
    expect(added.oldLine).toBeNull()
    expect(added.hunkIndex).toBe(0)
  })

  test("split rows align deletes with adds", () => {
    const rows = toSplitRows(patch)
    const replaced = rows.find((row) => row.left.type === "delete" && row.right.type === "add")!
    expect(replaced.left.content).toBe("b")
    expect(replaced.right.content).toBe("B")
    expect(rows.some((row) => row.left.type === "empty")).toBe(true)
  })

  test("word diff highlights changed tokens", () => {
    const diff = wordDiff("const value = 1", "const value = 2")
    expect(diff.removed).toContain("1")
    expect(diff.added).toContain("2")
    expect(diff.left.some((segment) => !segment.changed)).toBe(true)
  })

  test("summaries, labels and context collapsing", () => {
    const summary = summarizePatch(patch)
    expect(summary.file).toBe("f")
    expect(summary.changed).toBe(true)
    expect(summary.additions).toBeGreaterThan(0)
    expect(hunkLabel(patch.hunks[0]!)).toContain("→")
    const longContext = createPatch(
      Array.from({ length: 20 }, (_, i) => `l${i}`).join("\n"),
      Array.from({ length: 20 }, (_, i) => (i === 10 ? "changed" : `l${i}`)).join("\n"),
      { context: 20 },
    )
    const collapsed = collapseContext(toUnifiedLines(longContext), 4)
    expect(collapsed.some((line) => line.type === "collapsed")).toBe(true)
  })
})
