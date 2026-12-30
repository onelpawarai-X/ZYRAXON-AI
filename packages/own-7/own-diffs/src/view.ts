// Copyright (c) 2026 onelpawarai. All rights reserved.

import { diffWords, type DiffEntry } from "./myers.ts"
import type { FilePatch, Hunk, HunkLine } from "./patch.ts"

export interface UnifiedLine {
  type: HunkLineType
  content: string
  oldLine: number | null
  newLine: number | null
  hunkIndex: number
  noNewline?: boolean
}

type HunkLineType = HunkLine["type"]

/** Flattens hunks into render-ready rows with line numbers. */
export function toUnifiedLines(patch: FilePatch): UnifiedLine[] {
  const lines: UnifiedLine[] = []
  patch.hunks.forEach((hunk, hunkIndex) => {
    for (const line of hunk.lines) {
      lines.push({
        type: line.type,
        content: line.content,
        oldLine: line.oldLine,
        newLine: line.newLine,
        hunkIndex,
        noNewline: line.noNewline,
      })
    }
  })
  return lines
}

export interface SplitCell {
  line: number | null
  content: string
  type: "context" | "add" | "delete" | "empty"
}

export interface SplitRow {
  left: SplitCell
  right: SplitCell
  hunkIndex: number
}

const emptyCell = (): SplitCell => ({ line: null, content: "", type: "empty" })

/** Aligns deletes and adds side by side for split (side-by-side) diff views. */
export function toSplitRows(patch: FilePatch): SplitRow[] {
  const rows: SplitRow[] = []
  patch.hunks.forEach((hunk, hunkIndex) => {
    let index = 0
    while (index < hunk.lines.length) {
      const line = hunk.lines[index]!
      if (line.type === "context") {
        rows.push({
          left: { line: line.oldLine, content: line.content, type: "context" },
          right: { line: line.newLine, content: line.content, type: "context" },
          hunkIndex,
        })
        index++
        continue
      }
      const deletes: HunkLine[] = []
      const adds: HunkLine[] = []
      while (index < hunk.lines.length && hunk.lines[index]!.type === "delete") deletes.push(hunk.lines[index++]!)
      while (index < hunk.lines.length && hunk.lines[index]!.type === "add") adds.push(hunk.lines[index++]!)
      const count = Math.max(deletes.length, adds.length)
      for (let pair = 0; pair < count; pair++) {
        const left = deletes[pair]
        const right = adds[pair]
        rows.push({
          left: left ? { line: left.oldLine, content: left.content, type: "delete" } : emptyCell(),
          right: right ? { line: right.newLine, content: right.content, type: "add" } : emptyCell(),
          hunkIndex,
        })
      }
    }
  })
  return rows
}

export interface WordSegment {
  value: string
  changed: boolean
}

export interface WordDiff {
  left: WordSegment[]
  right: WordSegment[]
  added: string[]
  removed: string[]
}

/** Word-level highlight of a replaced line pair, trimming the common prefix/suffix. */
export function wordDiff(oldLine: string, newLine: string): WordDiff {
  const entries: DiffEntry<string>[] = diffWords(oldLine, newLine)
  const left: WordSegment[] = []
  const right: WordSegment[] = []
  const added: string[] = []
  const removed: string[] = []
  for (const entry of entries) {
    if (entry.type === "equal") {
      left.push({ value: entry.value, changed: false })
      right.push({ value: entry.value, changed: false })
    } else if (entry.type === "delete") {
      left.push({ value: entry.value, changed: true })
      removed.push(entry.value)
    } else {
      right.push({ value: entry.value, changed: true })
      added.push(entry.value)
    }
  }
  return { left, right, added, removed }
}

export interface PatchSummary {
  file: string
  additions: number
  deletions: number
  hunks: number
  changed: boolean
}

export function summarizePatch(patch: FilePatch): PatchSummary {
  let additions = 0
  let deletions = 0
  for (const hunk of patch.hunks) {
    for (const line of hunk.lines) {
      if (line.type === "add") additions++
      else if (line.type === "delete") deletions++
    }
  }
  return {
    file: patch.newPath || patch.oldPath,
    additions,
    deletions,
    hunks: patch.hunks.length,
    changed: additions > 0 || deletions > 0,
  }
}

/** Collapses long runs of context lines into expandable separators. */
export function collapseContext(
  lines: readonly UnifiedLine[],
  maxContext = 6,
): Array<UnifiedLine | { type: "collapsed"; count: number }> {
  const output: Array<UnifiedLine | { type: "collapsed"; count: number }> = []
  let run: UnifiedLine[] = []
  const flush = (): void => {
    if (run.length === 0) return
    if (run.length > maxContext) {
      const head = run.slice(0, Math.floor(maxContext / 2))
      const tail = run.slice(run.length - Math.floor(maxContext / 2))
      output.push(...head)
      output.push({ type: "collapsed", count: run.length - head.length - tail.length })
      output.push(...tail)
    } else {
      output.push(...run)
    }
    run = []
  }
  for (const line of lines) {
    if (line.type === "context") run.push(line)
    else {
      flush()
      output.push(line)
    }
  }
  flush()
  return output
}

/** Accessible label describing a hunk range. */
export function hunkLabel(hunk: Hunk): string {
  return `Lines ${hunk.oldStart}-${hunk.oldStart + hunk.oldCount - 1} → ${hunk.newStart}-${hunk.newStart + hunk.newCount - 1}`
}
