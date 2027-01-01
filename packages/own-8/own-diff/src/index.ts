// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Text diffing: Myers O(ND) edit script, tokenisers, unified patches and apply.
 */

export interface Change {
  readonly value: string
  readonly added?: boolean
  readonly removed?: boolean
  /** Number of tokens (lines for line diffs) in this change. */
  readonly count?: number
}

export interface DiffOptions {
  /** Ignore case when comparing tokens. */
  readonly ignoreCase?: boolean
  /** Treat runs of whitespace as equal when comparing. */
  readonly ignoreWhitespace?: boolean
  /** Collapse all whitespace before comparing. */
  readonly ignoreAllWhitespace?: boolean
  /** Optional metrics sink. */
  readonly metrics?: DiffMetrics
}

export interface DiffMetricsSnapshot {
  comparisons: number
  edits: number
  added: number
  removed: number
  durationMs: number
}

/** Counters for one or more diff operations. */
export class DiffMetrics {
  comparisons = 0
  edits = 0
  added = 0
  removed = 0
  durationMs = 0

  record(durationMs: number): void {
    this.durationMs += durationMs
  }

  snapshot(): DiffMetricsSnapshot {
    return {
      comparisons: this.comparisons,
      edits: this.edits,
      added: this.added,
      removed: this.removed,
      durationMs: this.durationMs,
    }
  }

  reset(): void {
    this.comparisons = 0
    this.edits = 0
    this.added = 0
    this.removed = 0
    this.durationMs = 0
  }
}

type Op = { type: "equal" | "delete" | "insert"; value: string }

interface MyersResult {
  readonly ops: Op[]
  readonly edits: number
}

/**
 * Myers shortest edit script over token arrays.
 *
 * `maxEdits` bounds the search (useful for huge inputs); when exceeded the
 * remaining middle is emitted as a single delete+insert pair.
 */
export function computeEditScript(
  before: readonly string[],
  after: readonly string[],
  metrics?: DiffMetrics,
  maxEdits = Number.POSITIVE_INFINITY,
): MyersResult {
  const n = before.length
  const m = after.length
  const max = n + m
  const limit = Math.min(max, maxEdits)
  let v = new Map<number, number>([[1, 0]])
  const trace: Array<Map<number, number>> = []
  let found = false
  let depth = 0

  for (let d = 0; d <= limit; d++) {
    trace.push(new Map(v))
    for (let k = -d; k <= d; k += 2) {
      const down = v.get(k + 1) ?? Number.NEGATIVE_INFINITY
      const right = v.get(k - 1) ?? Number.NEGATIVE_INFINITY
      let x: number
      if (k === -d || (k !== d && right < down)) x = down === Number.NEGATIVE_INFINITY ? 0 : down
      else x = right === Number.NEGATIVE_INFINITY ? 0 : right + 1
      let y = x - k
      while (x < n && y < m && before[x] === after[y]) {
        x++
        y++
      }
      if (metrics) metrics.comparisons++
      v.set(k, x)
      if (x >= n && y >= m) {
        depth = d
        found = true
        break
      }
    }
    if (found) break
  }

  const ops: Op[] = []
  if (!found) {
    for (const value of before) ops.push({ type: "delete", value })
    for (const value of after) ops.push({ type: "insert", value })
    return { ops, edits: before.length + after.length }
  }

  let x = n
  let y = m
  for (let d = depth; d >= 0; d--) {
    const snapshot = trace[d]!
    const k = x - y
    const down = snapshot.get(k + 1) ?? Number.NEGATIVE_INFINITY
    const right = snapshot.get(k - 1) ?? Number.NEGATIVE_INFINITY
    const prevK = k === -d || (k !== d && right < down) ? k + 1 : k - 1
    const prevX = snapshot.get(prevK) ?? 0
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      ops.push({ type: "equal", value: before[x - 1]! })
      x--
      y--
    }
    if (d === 0) break
    if (x === prevX) ops.push({ type: "insert", value: after[prevY]! })
    else ops.push({ type: "delete", value: before[prevX]! })
    x = prevX
    y = prevY
  }
  ops.reverse()
  return { ops, edits: depth }
}

/** Group raw ops into coalesced changes. */
function buildChanges(ops: readonly Op[], options: DiffOptions, metrics: DiffMetrics): Change[] {
  const changes: Change[] = []
  for (const op of ops) {
    const last = changes[changes.length - 1]
    const added = op.type === "insert"
    const removed = op.type === "delete"
    if (last && Boolean(last.added) === added && Boolean(last.removed) === removed) {
      changes[changes.length - 1] = { ...last, value: last.value + op.value, count: (last.count ?? 1) + 1 }
      continue
    }
    changes.push({ value: op.value, ...(added ? { added: true } : {}), ...(removed ? { removed: true } : {}), count: 1 })
  }
  for (const change of changes) {
    if (change.added) metrics.added += change.count ?? 1
    if (change.removed) metrics.removed += change.count ?? 1
  }
  metrics.edits += changes.filter((change) => change.added || change.removed).length
  return changes
}

function normalise(token: string, options: DiffOptions): string {
  let value = token
  if (options.ignoreAllWhitespace) value = value.replace(/\s+/g, "")
  else if (options.ignoreWhitespace) value = value.replace(/\s+/g, " ").trim()
  if (options.ignoreCase) value = value.toLowerCase()
  return value
}

function run(
  before: readonly string[],
  after: readonly string[],
  options: DiffOptions,
  maxEdits?: number,
): { changes: Change[]; metrics: DiffMetrics } {
  const metrics = options.metrics ?? new DiffMetrics()
  const started = performance.now()
  const left = before.map((token) => normalise(token, options))
  const right = after.map((token) => normalise(token, options))
  const { ops } = computeEditScript(left, right, metrics, maxEdits)
  // Map normalised values back to the original tokens by walking both arrays.
  let li = 0
  let ri = 0
  for (const op of ops) {
    if (op.type === "equal") {
      op.value = before[li]!
      li++
      ri++
    } else if (op.type === "delete") {
      op.value = before[li]!
      li++
    } else {
      op.value = after[ri]!
      ri++
    }
  }
  const changes = buildChanges(ops, options, metrics)
  metrics.record(performance.now() - started)
  return { changes, metrics }
}

// ---------------------------------------------------------------------------
// Tokenisers
// ---------------------------------------------------------------------------

/** Split into unicode code points so surrogate pairs are never torn apart. */
export function tokenizeChars(value: string): string[] {
  return Array.from(value)
}

const WORD_PATTERN = /[A-Za-z0-9_\u00C0-\uFFFF]+|[^\sA-Za-z0-9_\u00C0-\uFFFF]|\s+/g

export function tokenizeWords(value: string): string[] {
  return value.match(WORD_PATTERN) ?? []
}

export function tokenizeLines(value: string): string[] {
  if (value === "") return []
  const lines = value.match(/[^\n]*\n|[^\n]+$/g) ?? []
  return lines
}

const SENTENCE_PATTERN = /[^.!?\n]+[.!?]+(?:\s+|$)|\s+|[^.!?\n]+$/g

export function tokenizeSentences(value: string): string[] {
  return value.match(SENTENCE_PATTERN) ?? []
}

// ---------------------------------------------------------------------------
// Public diff functions
// ---------------------------------------------------------------------------

export function diffChars(before: string, after: string, options: DiffOptions = {}): Change[] {
  return run(tokenizeChars(before), tokenizeChars(after), options).changes
}

export function diffWords(before: string, after: string, options: DiffOptions = {}): Change[] {
  const changes = run(tokenizeWords(before), tokenizeWords(after), options).changes
  return changes.map((change) => ({ ...change, value: change.value }))
}

export function diffWordsWithSpace(before: string, after: string, options: DiffOptions = {}): Change[] {
  const tokenize = (value: string) => value.match(/\s+|[^\s]+/g) ?? []
  return run(tokenize(before), tokenize(after), options).changes
}

export function diffLines(before: string, after: string, options: DiffOptions = {}): Change[] {
  const changes = run(tokenizeLines(before), tokenizeLines(after), options).changes
  return changes.map((change) => ({ ...change, value: change.value }))
}

export function diffSentences(before: string, after: string, options: DiffOptions = {}): Change[] {
  return run(tokenizeSentences(before), tokenizeSentences(after), options).changes
}

export function diffArrays<T>(
  before: readonly T[],
  after: readonly T[],
  options: DiffOptions & { readonly equals?: (a: T, b: T) => boolean } = {},
): Array<{ value: T[]; added?: boolean; removed?: boolean; count: number }> {
  const equals = options.equals ?? ((a: T, b: T) => Object.is(a, b))
  const metrics = options.metrics ?? new DiffMetrics()
  const started = performance.now()
  const ops = diffWithEquality(before, after, equals, metrics)
  const out: Array<{ value: T[]; added?: boolean; removed?: boolean; count: number }> = []
  for (const op of ops) {
    const last = out[out.length - 1]
    const added = op.type === "insert"
    const removed = op.type === "delete"
    if (last && Boolean(last.added) === added && Boolean(last.removed) === removed) {
      last.value.push(op.value)
      last.count++
      continue
    }
    out.push({ value: [op.value], ...(added ? { added: true } : {}), ...(removed ? { removed: true } : {}), count: 1 })
  }
  for (const change of out) {
    if (change.added) metrics.added += change.count
    if (change.removed) metrics.removed += change.count
  }
  metrics.edits += out.filter((change) => change.added || change.removed).length
  metrics.record(performance.now() - started)
  return out
}

function diffWithEquality<T>(
  before: readonly T[],
  after: readonly T[],
  equals: (a: T, b: T) => boolean,
  metrics: DiffMetrics,
): Array<{ type: "equal" | "delete" | "insert"; value: T }> {
  const ids = new Map<T, string>()
  let nextId = 0
  const keyOf = (value: T): string => {
    if (typeof value === "object" && value !== null) {
      let existing: string | undefined
      for (const [candidate, id] of ids) {
        if (equals(candidate, value)) {
          existing = id
          break
        }
      }
      if (existing !== undefined) return existing
      const id = `o${nextId++}`
      ids.set(value, id)
      return id
    }
    return `p:${String(value)}`
  }
  const left = before.map(keyOf)
  const right = after.map(keyOf)
  const { ops } = computeEditScript(left, right, metrics)
  let li = 0
  let ri = 0
  const out: Array<{ type: "equal" | "delete" | "insert"; value: T }> = []
  for (const op of ops) {
    if (op.type === "equal") out.push({ type: "equal", value: before[li++]! }), ri++
    else if (op.type === "delete") out.push({ type: "delete", value: before[li++]! })
    else out.push({ type: "insert", value: after[ri++]! })
  }
  return out
}

/** Structural JSON diff rendered as a text change list. */
export function diffJson(before: unknown, after: unknown, options: DiffOptions = {}): Change[] {
  const pretty = (value: unknown) => JSON.stringify(value, null, 2)
  return diffLines(pretty(before), pretty(after), options)
}

// ---------------------------------------------------------------------------
// Patches
// ---------------------------------------------------------------------------

export interface Hunk {
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  lines: string[]
}

export interface StructuredPatch {
  oldFileName: string
  newFileName: string
  oldHeader?: string
  newHeader?: string
  hunks: Hunk[]
}

export interface PatchOptions extends DiffOptions {
  /** Context lines around each hunk (default 4). */
  readonly context?: number
}

function splitKeepEnds(value: string): string[] {
  return tokenizeLines(value)
}

function hunkify(before: readonly string[], after: readonly string[], context: number, options: PatchOptions): Hunk[] {
  const { changes } = run(before, after, options)
  // Expand changes into a per-line operation list.
  type LineOp = { type: " " | "-" | "+"; text: string }
  const ops: LineOp[] = []
  for (const change of changes) {
    const lines = splitKeepEnds(change.value)
    for (const line of lines) {
      const text = line.endsWith("\n") ? line.slice(0, -1) : line
      if (change.added) ops.push({ type: "+", text })
      else if (change.removed) ops.push({ type: "-", text })
      else ops.push({ type: " ", text })
    }
  }
  const hunks: Hunk[] = []
  let index = 0
  let oldLine = 1
  let newLine = 1
  const positions: Array<{ oldLine: number; newLine: number }> = []
  for (const op of ops) {
    positions.push({ oldLine, newLine })
    if (op.type !== "+") oldLine++
    if (op.type !== "-") newLine++
  }
  while (index < ops.length) {
    while (index < ops.length && ops[index]!.type === " ") index++
    if (index >= ops.length) break
    const start = Math.max(0, index - context)
    let lastChange = index
    let scan = index
    while (scan < ops.length) {
      if (ops[scan]!.type !== " ") lastChange = scan
      if (scan - lastChange > context * 2) break
      scan++
    }
    const end = Math.min(ops.length, lastChange + 1 + context)
    const slice = ops.slice(start, end)
    const oldStart = positions[start]!.oldLine
    const newStart = positions[start]!.newLine
    const oldLines = slice.filter((op) => op.type !== "+").length
    const newLines = slice.filter((op) => op.type !== "-").length
    hunks.push({
      oldStart,
      oldLines,
      newStart,
      newLines,
      lines: slice.map((op) => `${op.type}${op.text}`),
    })
    index = end
  }
  return hunks
}

export function structuredPatch(
  oldFileName: string,
  newFileName: string,
  before: string,
  after: string,
  oldHeader?: string,
  newHeader?: string,
  options: PatchOptions = {},
): StructuredPatch {
  const context = options.context ?? 4
  const patch: StructuredPatch = { oldFileName, newFileName, hunks: [] }
  if (oldHeader !== undefined) patch.oldHeader = oldHeader
  if (newHeader !== undefined) patch.newHeader = newHeader
  patch.hunks = hunkify(splitKeepEnds(before), splitKeepEnds(after), context, options)
  return patch
}

function formatRange(start: number, lines: number): string {
  if (lines === 1) return `${start}`
  return `${start},${lines}`
}

export function formatPatch(patch: StructuredPatch): string {
  const out: string[] = []
  out.push(`--- ${patch.oldFileName}${patch.oldHeader ? `\t${patch.oldHeader}` : ""}`)
  out.push(`+++ ${patch.newFileName}${patch.newHeader ? `\t${patch.newHeader}` : ""}`)
  for (const hunk of patch.hunks) {
    out.push(`@@ -${formatRange(hunk.oldStart, hunk.oldLines)} +${formatRange(hunk.newStart, hunk.newLines)} @@`)
    out.push(...hunk.lines)
  }
  return `${out.join("\n")}\n`
}

export function createTwoFilesPatch(
  oldFileName: string,
  newFileName: string,
  before: string,
  after: string,
  oldHeader?: string,
  newHeader?: string,
  options: PatchOptions = {},
): string {
  return formatPatch(structuredPatch(oldFileName, newFileName, before, after, oldHeader, newHeader, options))
}

export function createPatch(
  fileName: string,
  before: string,
  after: string,
  oldHeader?: string,
  newHeader?: string,
  options: PatchOptions = {},
): string {
  return createTwoFilesPatch(fileName, fileName, before, after, oldHeader, newHeader, options)
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/

export function parsePatch(patch: string): StructuredPatch[] {
  const lines = patch.split("\n")
  const patches: StructuredPatch[] = []
  let current: StructuredPatch | undefined
  let hunk: Hunk | undefined
  for (const line of lines) {
    if (line.startsWith("--- ")) {
      current = { oldFileName: line.slice(4).split("\t")[0]!, newFileName: "", hunks: [] }
      patches.push(current)
      hunk = undefined
      continue
    }
    if (line.startsWith("+++ ")) {
      if (!current) throw new PatchError("patch is missing a --- header")
      current.newFileName = line.slice(4).split("\t")[0]!
      continue
    }
    const match = HUNK_HEADER.exec(line)
    if (match) {
      if (!current) throw new PatchError("hunk before file header")
      hunk = {
        oldStart: Number(match[1]),
        oldLines: match[2] === undefined ? 1 : Number(match[2]),
        newStart: Number(match[3]),
        newLines: match[4] === undefined ? 1 : Number(match[4]),
        lines: [],
      }
      current.hunks.push(hunk)
      continue
    }
    if (hunk && (line.startsWith(" ") || line.startsWith("+") || line.startsWith("-"))) {
      hunk.lines.push(line)
      continue
    }
  }
  return patches
}

export class PatchError extends Error {
  override name = "PatchError"
}

/** Apply a single-file unified patch, tolerating line offsets. */
export function applyPatch(source: string, patch: string | StructuredPatch): string {
  const parsed = typeof patch === "string" ? parsePatch(patch)[0] : patch
  if (!parsed) throw new PatchError("no patch found")
  const sourceLines = tokenizeLines(source).map((line) => (line.endsWith("\n") ? line.slice(0, -1) : line))
  const out: string[] = []
  let cursor = 0
  for (const hunk of parsed.hunks) {
    const target = hunk.oldStart - 1
    const contextBefore = hunk.lines.filter((line) => !line.startsWith("+"))
    const searchFrom = Math.max(cursor, target - 8)
    let offset = -1
    for (let start = searchFrom; start <= Math.min(sourceLines.length, target + 8); start++) {
      if (matchesAt(sourceLines, start, contextBefore)) {
        offset = start
        break
      }
    }
    if (offset === -1) {
      if (matchesAt(sourceLines, target, contextBefore)) offset = target
      else throw new PatchError(`hunk at line ${hunk.oldStart} does not match the source`)
    }
    while (cursor < offset) out.push(sourceLines[cursor++]!)
    for (const line of hunk.lines) {
      const marker = line[0]
      const text = line.slice(1)
      if (marker === " ") {
        out.push(sourceLines[cursor] ?? text)
        cursor++
      } else if (marker === "-") {
        cursor++
      } else {
        out.push(text)
      }
    }
  }
  while (cursor < sourceLines.length) out.push(sourceLines[cursor++]!)
  return out.length === 0 ? "" : `${out.join("\n")}\n`
}

function matchesAt(lines: readonly string[], start: number, expected: readonly string[]): boolean {
  if (start < 0 || start + expected.length > lines.length) return false
  for (let i = 0; i < expected.length; i++) {
    const marker = expected[i]![0]
    if (marker === "+") continue
    const text = expected[i]!.slice(1)
    if (lines[start + i] !== text) return false
  }
  return true
}

export function applyPatches(source: string, patches: readonly string[]): string {
  return patches.reduce((current, patch) => applyPatch(current, patch), source)
}

/** Positions of changed line numbers in the new text. */
export function changedRanges(changes: readonly Change[]): Array<{ start: number; end: number; added: boolean; removed: boolean }> {
  const ranges: Array<{ start: number; end: number; added: boolean; removed: boolean }> = []
  let line = 0
  for (const change of changes) {
    const count = tokenizeLines(change.value).length
    if (change.added || change.removed) ranges.push({ start: line, end: line + count, added: !!change.added, removed: !!change.removed })
    if (!change.removed) line += count
  }
  return ranges
}
