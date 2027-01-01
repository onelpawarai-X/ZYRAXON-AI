// Copyright (c) 2027 onelpawarai. All rights reserved.

export type DiffOperation = "equal" | "insert" | "delete"

export interface DiffEntry<T> {
  type: DiffOperation
  value: T
  aIndex: number
  bIndex: number
}

export interface DiffOptions<T> {
  equals?: (a: T, b: T) => boolean
}

/**
 * Myers O(ND) diff with a backtracking trace. Produces a minimal edit script and
 * is used for line, word and character granularity alike.
 */
export function diffSequences<T>(a: readonly T[], b: readonly T[], options: DiffOptions<T> = {}): DiffEntry<T>[] {
  const equals = options.equals ?? ((left: T, right: T) => left === right)
  const n = a.length
  const m = b.length
  if (n === 0) return b.map((value, index) => ({ type: "insert" as const, value, aIndex: 0, bIndex: index }))
  if (m === 0) return a.map((value, index) => ({ type: "delete" as const, value, aIndex: index, bIndex: 0 }))

  const max = n + m
  const offset = max
  const v = new Int32Array(2 * max + 1)
  const trace: Int32Array[] = []
  let found = false

  for (let d = 0; d <= max; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x: number
      if (k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!)) x = v[offset + k + 1]!
      else x = v[offset + k - 1]! + 1
      let y = x - k
      while (x < n && y < m && equals(a[x]!, b[y]!)) {
        x++
        y++
      }
      v[offset + k] = x
      if (x >= n && y >= m) {
        found = true
        break
      }
    }
    if (found) break
  }

  const entries: DiffEntry<T>[] = []
  let x = n
  let y = m
  for (let d = trace.length - 1; d >= 0; d--) {
    const snapshot = trace[d]!
    const k = x - y
    const previousK = k === -d || (k !== d && snapshot[offset + k - 1]! < snapshot[offset + k + 1]!) ? k + 1 : k - 1
    const previousX = snapshot[offset + previousK] ?? 0
    const previousY = previousX - previousK
    while (x > previousX && y > previousY) {
      x--
      y--
      entries.push({ type: "equal", value: a[x]!, aIndex: x, bIndex: y })
    }
    if (d > 0) {
      if (x === previousX) {
        y--
        entries.push({ type: "insert", value: b[y]!, aIndex: x, bIndex: y })
      } else {
        x--
        entries.push({ type: "delete", value: a[x]!, aIndex: x, bIndex: y })
      }
    }
    x = previousX
    y = previousY
  }
  return entries.reverse()
}

export function diffLines(oldText: string, newText: string, options: DiffOptions<string> = {}): DiffEntry<string>[] {
  return diffSequences(oldText.split("\n"), newText.split("\n"), options)
}

const TOKEN_PATTERN = /(\s+|[A-Za-z0-9_]+|[^\sA-Za-z0-9_])/g

export function tokenizeWords(text: string): string[] {
  return text.match(TOKEN_PATTERN) ?? []
}

export function diffWords(oldText: string, newText: string): DiffEntry<string>[] {
  return diffSequences(tokenizeWords(oldText), tokenizeWords(newText))
}

export function diffChars(oldText: string, newText: string): DiffEntry<string>[] {
  return diffSequences([...oldText], [...newText])
}

export interface DiffStats {
  additions: number
  deletions: number
  unchanged: number
}

export function diffStats(entries: readonly DiffEntry<unknown>[]): DiffStats {
  let additions = 0
  let deletions = 0
  let unchanged = 0
  for (const entry of entries) {
    if (entry.type === "insert") additions++
    else if (entry.type === "delete") deletions++
    else unchanged++
  }
  return { additions, deletions, unchanged }
}

/** Groups entries into runs of the same operation for rendering. */
export function groupDiff<T>(
  entries: readonly DiffEntry<T>[],
): Array<{ type: DiffOperation; values: T[]; startA: number; startB: number }> {
  const groups: Array<{ type: DiffOperation; values: T[]; startA: number; startB: number }> = []
  for (const entry of entries) {
    const last = groups[groups.length - 1]
    if (last && last.type === entry.type) last.values.push(entry.value)
    else groups.push({ type: entry.type, values: [entry.value], startA: entry.aIndex, startB: entry.bIndex })
  }
  return groups
}

/** Similarity ratio in [0,1] derived from the edit script length. */
export function similarity<T>(a: readonly T[], b: readonly T[], options: DiffOptions<T> = {}): number {
  if (a.length === 0 && b.length === 0) return 1
  const entries = diffSequences(a, b, options)
  const unchanged = entries.filter((entry) => entry.type === "equal").length
  return (2 * unchanged) / (a.length + b.length)
}

/** Longest common subsequence of two sequences (values, not indexes). */
export function longestCommonSubsequence<T>(
  a: readonly T[],
  b: readonly T[],
  equals: (left: T, right: T) => boolean = (left, right) => left === right,
): T[] {
  const lengths: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      lengths[i]![j] = equals(a[i - 1]!, b[j - 1]!)
        ? lengths[i - 1]![j - 1]! + 1
        : Math.max(lengths[i - 1]![j]!, lengths[i]![j - 1]!)
    }
  }
  const result: T[] = []
  let i = a.length
  let j = b.length
  while (i > 0 && j > 0) {
    if (equals(a[i - 1]!, b[j - 1]!)) {
      result.unshift(a[i - 1]!)
      i--
      j--
    } else if (lengths[i - 1]![j]! >= lengths[i]![j - 1]!) i--
    else j--
  }
  return result
}
