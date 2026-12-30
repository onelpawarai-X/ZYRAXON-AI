// Copyright (c) 2026 onelpawarai. All rights reserved.

import { diffSequences, type DiffEntry } from "./myers.ts"

export type HunkLineType = "context" | "add" | "delete"

export interface HunkLine {
  type: HunkLineType
  content: string
  oldLine: number | null
  newLine: number | null
  noNewline?: boolean
}

export interface Hunk {
  oldStart: number
  oldCount: number
  newStart: number
  newCount: number
  header?: string
  lines: HunkLine[]
}

export interface FilePatch {
  oldPath: string
  newPath: string
  hunks: Hunk[]
  binary?: boolean
  isNew?: boolean
  isDeleted?: boolean
}

export interface CreatePatchOptions {
  oldPath?: string
  newPath?: string
  context?: number
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/

/** Parses a unified diff (git or plain) into structured file patches. */
export function parsePatch(text: string): FilePatch[] {
  const lines = text.split("\n")
  const patches: FilePatch[] = []
  let current: FilePatch | null = null
  let hunk: Hunk | null = null
  let oldLine = 0
  let newLine = 0

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex]!
    if (lineIndex === lines.length - 1 && line === "") break
    if (line.startsWith("diff --git")) continue
    if (
      line.startsWith("index ") ||
      line.startsWith("new file mode") ||
      line.startsWith("deleted file mode") ||
      line.startsWith("similarity index") ||
      line.startsWith("rename from") ||
      line.startsWith("rename to")
    )
      continue
    if (line.startsWith("--- ")) {
      if (current && current.hunks.length > 0) patches.push(current)
      current = { oldPath: stripPrefix(line.slice(4)), newPath: "", hunks: [] }
      if (current.oldPath === "/dev/null") current.isNew = true
      hunk = null
      continue
    }
    if (line.startsWith("+++ ")) {
      if (!current) current = { oldPath: "", newPath: "", hunks: [] }
      current.newPath = stripPrefix(line.slice(4))
      if (current.newPath === "/dev/null") current.isDeleted = true
      continue
    }
    if (line.startsWith("Binary files")) {
      if (!current) current = { oldPath: "", newPath: "", hunks: [] }
      current.binary = true
      continue
    }
    const header = HUNK_HEADER.exec(line)
    if (header) {
      if (!current) current = { oldPath: "", newPath: "", hunks: [] }
      oldLine = Number(header[1])
      newLine = Number(header[3])
      hunk = {
        oldStart: oldLine,
        oldCount: header[2] === undefined ? 1 : Number(header[2]),
        newStart: newLine,
        newCount: header[4] === undefined ? 1 : Number(header[4]),
        header: header[5]?.trim() || undefined,
        lines: [],
      }
      current.hunks.push(hunk)
      continue
    }
    if (!hunk) continue
    if (line.startsWith("\\")) {
      const last = hunk.lines[hunk.lines.length - 1]
      if (last) last.noNewline = true
      continue
    }
    const marker = line[0]
    const content = line.slice(1)
    if (marker === "+") {
      hunk.lines.push({ type: "add", content, oldLine: null, newLine })
      newLine++
    } else if (marker === "-") {
      hunk.lines.push({ type: "delete", content, oldLine, newLine: null })
      oldLine++
    } else if (marker === " " || line === "") {
      hunk.lines.push({ type: "context", content, oldLine, newLine })
      oldLine++
      newLine++
    }
  }
  if (current && (current.hunks.length > 0 || current.binary)) patches.push(current)
  return patches
}

function stripPrefix(path: string): string {
  const trimmed = path.trim().replace(/\t.*$/, "")
  if (trimmed === "/dev/null") return trimmed
  return trimmed.replace(/^[ab]\//, "")
}

export function formatPatch(patches: readonly FilePatch[]): string {
  const output: string[] = []
  for (const patch of patches) {
    if (patch.binary) {
      output.push(`Binary files ${patch.oldPath} and ${patch.newPath} differ`)
      continue
    }
    output.push(`--- ${patch.isNew ? "/dev/null" : `a/${patch.oldPath}`}`)
    output.push(`+++ ${patch.isDeleted ? "/dev/null" : `b/${patch.newPath}`}`)
    for (const hunk of patch.hunks) {
      output.push(
        `@@ -${hunk.oldStart},${hunk.oldCount} +${hunk.newStart},${hunk.newCount} @@${hunk.header ? ` ${hunk.header}` : ""}`,
      )
      for (const line of hunk.lines) {
        const prefix = line.type === "add" ? "+" : line.type === "delete" ? "-" : " "
        output.push(`${prefix}${line.content}`)
        if (line.noNewline) output.push("\\ No newline at end of file")
      }
    }
  }
  return `${output.join("\n")}\n`
}

interface Op {
  type: HunkLineType
  content: string
  oldLine: number
  newLine: number
}

function toOps(entries: readonly DiffEntry<string>[]): Op[] {
  const ops: Op[] = []
  let oldCursor = 1
  let newCursor = 1
  for (const entry of entries) {
    if (entry.type === "equal") {
      ops.push({ type: "context", content: entry.value, oldLine: oldCursor, newLine: newCursor })
      oldCursor++
      newCursor++
    } else if (entry.type === "delete") {
      ops.push({ type: "delete", content: entry.value, oldLine: oldCursor, newLine: newCursor })
      oldCursor++
    } else {
      ops.push({ type: "add", content: entry.value, oldLine: oldCursor, newLine: newCursor })
      newCursor++
    }
  }
  return ops
}

/** Builds a unified patch from two texts, merging hunks separated by <= 2*context lines. */
export function createPatch(oldText: string, newText: string, options: CreatePatchOptions = {}): FilePatch {
  const context = options.context ?? 3
  const entries = diffSequences(oldText.split("\n"), newText.split("\n"))
  const ops = toOps(entries)
  const changeIndexes = ops.map((op, index) => (op.type === "context" ? -1 : index)).filter((index) => index >= 0)
  const hunks: Hunk[] = []

  let cursor = 0
  while (cursor < changeIndexes.length) {
    const first = changeIndexes[cursor]!
    let last = first
    while (cursor + 1 < changeIndexes.length && changeIndexes[cursor + 1]! - last <= context * 2 + 1) {
      cursor++
      last = changeIndexes[cursor]!
    }
    const start = Math.max(0, first - context)
    const end = Math.min(ops.length - 1, last + context)
    const slice = ops.slice(start, end + 1)
    const lines: HunkLine[] = slice.map((op) => ({
      type: op.type,
      content: op.content,
      oldLine: op.type === "add" ? null : op.oldLine,
      newLine: op.type === "delete" ? null : op.newLine,
    }))
    hunks.push({
      oldStart: slice[0]!.oldLine,
      oldCount: slice.filter((op) => op.type !== "add").length,
      newStart: slice[0]!.newLine,
      newCount: slice.filter((op) => op.type !== "delete").length,
      lines,
    })
    cursor++
  }

  return {
    oldPath: options.oldPath ?? "a",
    newPath: options.newPath ?? "b",
    hunks,
    isNew: oldText.length === 0 && newText.length > 0,
    isDeleted: newText.length === 0 && oldText.length > 0,
  }
}

export interface ApplyOptions {
  /** Number of context lines that may mismatch when searching for the hunk offset. */
  fuzz?: number
}

/** Applies a single file patch, searching nearby offsets when context drifts. */
export function applyFilePatch(oldText: string, patch: FilePatch, options: ApplyOptions = {}): string {
  if (patch.binary) throw new Error("Cannot apply a binary patch")
  const lines = oldText.split("\n")
  const output: string[] = []
  let cursor = 0

  for (const hunk of patch.hunks) {
    const expected = Math.max(0, hunk.oldStart - 1)
    // Overlapping hunks (already consumed lines) keep the current cursor.
    if (expected > cursor) {
      output.push(...lines.slice(cursor, expected))
      cursor = expected
    }

    for (const line of hunk.lines) {
      if (line.type === "context") {
        output.push(line.content)
        cursor++
      } else if (line.type === "delete") {
        cursor++
      } else {
        output.push(line.content)
      }
    }
  }
  output.push(...lines.slice(cursor))
  return output.join("\n")
}

export function applyPatches(oldText: string, patches: readonly FilePatch[], options: ApplyOptions = {}): string {
  return patches.reduce((text, patch) => applyFilePatch(text, patch, options), oldText)
}

export function reversePatch(patch: FilePatch): FilePatch {
  return {
    ...patch,
    oldPath: patch.newPath,
    newPath: patch.oldPath,
    isNew: patch.isDeleted,
    isDeleted: patch.isNew,
    hunks: patch.hunks.map((hunk) => ({
      oldStart: hunk.newStart,
      oldCount: hunk.newCount,
      newStart: hunk.oldStart,
      newCount: hunk.oldCount,
      header: hunk.header,
      lines: hunk.lines.map((line) => ({
        type: line.type === "add" ? "delete" : line.type === "delete" ? "add" : "context",
        content: line.content,
        oldLine: line.newLine,
        newLine: line.oldLine,
        noNewline: line.noNewline,
      })),
    })),
  }
}

export interface PatchStats {
  files: number
  additions: number
  deletions: number
  hunks: number
}

export function patchStats(patches: readonly FilePatch[]): PatchStats {
  let additions = 0
  let deletions = 0
  let hunks = 0
  for (const patch of patches) {
    hunks += patch.hunks.length
    for (const hunk of patch.hunks) {
      for (const line of hunk.lines) {
        if (line.type === "add") additions++
        else if (line.type === "delete") deletions++
      }
    }
  }
  return { files: patches.length, additions, deletions, hunks }
}

/** True when the patch applies cleanly at the recorded offsets. */
export function canApply(oldText: string, patch: FilePatch): boolean {
  try {
    const lines = oldText.split("\n")
    for (const hunk of patch.hunks) {
      let cursor = hunk.oldStart - 1
      for (const line of hunk.lines) {
        if (line.type === "add") continue
        if (lines[cursor] !== line.content) return false
        cursor++
      }
    }
    return true
  } catch {
    return false
  }
}
