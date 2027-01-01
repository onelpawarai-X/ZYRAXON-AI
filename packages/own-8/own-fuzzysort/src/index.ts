// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Fuzzy matching with explainable scoring.
 *
 * Matching is a left-to-right greedy scan with a local look-ahead: for every
 * query character we prefer the earliest position that yields a word-boundary
 * or consecutive-run bonus. Scores are normalised so results from different
 * target lengths remain comparable.
 */

export interface FuzzyOptions {
  /** Maximum number of results returned by `go`. */
  readonly limit?: number
  /** Minimum normalised score (0..1). Defaults to 0 (any match). */
  readonly threshold?: number
  /** Allow one substitution/omission in the query (edit distance <= 1). */
  readonly allowTypo?: boolean
  /** Compare case-insensitively (default true). */
  readonly ignoreCase?: boolean
  /** Fold diacritics before matching (default true). */
  readonly ignoreDiacritics?: boolean
  /** Search object fields instead of the value itself. */
  readonly keys?: readonly string[]
  /** Per-key weight multipliers for `keys` searches. */
  readonly keyWeights?: Readonly<Record<string, number>>
  /** Custom score transform, receives 0..1 and the candidate. */
  readonly scoreFn?: (score: number, target: unknown) => number
  /** Metrics sink. */
  readonly metrics?: FuzzyMetrics
}

export interface PreparedTarget {
  readonly text: string
  /** Lower-cased, diacritic-folded text used for matching. */
  readonly normalised: string
  readonly original: string
}

export interface FuzzyResult<T = string> {
  readonly target: T
  /** Normalised score in 0..1. */
  readonly score: number
  /** Matched character indexes in the original string. */
  readonly indexes: readonly number[]
  /** The haystack that produced the match when `keys` is used. */
  readonly key?: string
  readonly prepared?: PreparedTarget
}

export interface FuzzyMetricsSnapshot {
  candidates: number
  matched: number
  comparisons: number
  durationMs: number
}

export class FuzzyMetrics {
  candidates = 0
  matched = 0
  comparisons = 0
  durationMs = 0

  snapshot(): FuzzyMetricsSnapshot {
    return { candidates: this.candidates, matched: this.matched, comparisons: this.comparisons, durationMs: this.durationMs }
  }

  reset(): void {
    this.candidates = 0
    this.matched = 0
    this.comparisons = 0
    this.durationMs = 0
  }
}

const DIACRITICS = /[\u0300-\u036f]/g

function fold(value: string, options: FuzzyOptions): string {
  let out = options.ignoreDiacritics === false ? value : value.normalize("NFKD").replace(DIACRITICS, "")
  if (options.ignoreCase !== false) out = out.toLowerCase()
  return out
}

const WORD_BOUNDARY = /[^A-Za-z0-9]/

export function prepare(text: string, options: FuzzyOptions = {}): PreparedTarget {
  return { text, original: text, normalised: fold(text, options) }
}

function isBoundary(text: string, index: number): boolean {
  if (index === 0) return true
  const previous = text[index - 1]!
  const current = text[index]!
  if (WORD_BOUNDARY.test(previous)) return true
  return previous === previous.toLowerCase() && current !== current.toLowerCase()
}

/**
 * Greedy match returning positions and a raw score. `null` when the query is
 * not a subsequence of the target.
 */
export function match(query: string, target: string): { positions: number[]; score: number } | null {
  if (query.length === 0) return { positions: [], score: 1 }
  const positions: number[] = []
  let score = 0
  let targetIndex = 0
  let previousMatch = -2

  for (let q = 0; q < query.length; q++) {
    const needle = query[q]!
    let found = -1
    let bestScore = Number.NEGATIVE_INFINITY
    const lookahead = Math.min(target.length, targetIndex + 64)
    for (let t = targetIndex; t < lookahead; t++) {
      if (target[t] !== needle) continue
      let candidateScore = 1
      if (t === previousMatch + 1) candidateScore += 4
      if (isBoundary(target, t)) candidateScore += 6
      if (t === 0) candidateScore += 8
      candidateScore -= (t - targetIndex) * 0.15
      if (candidateScore > bestScore) {
        bestScore = candidateScore
        found = t
        if (candidateScore >= 11) break
      }
    }
    if (found === -1) {
      // Fall back to the rest of the string before giving up.
      found = target.indexOf(needle, targetIndex)
      if (found === -1) return null
      bestScore = 1 - (found - targetIndex) * 0.05
    }
    positions.push(found)
    score += bestScore
    previousMatch = found
    targetIndex = found + 1
  }

  const coverage = query.length / Math.max(1, target.length)
  const exact = target === query ? 12 : 0
  const prefix = target.startsWith(query) ? 6 : 0
  const contiguous = positions.length > 1 ? positions[positions.length - 1]! - positions[0]! + 1 === positions.length ? 5 : 0 : 5
  const raw = score + exact + prefix + contiguous + coverage * 10
  return { positions, score: raw }
}

/** Bounded Damerau-Levenshtein (optimal string alignment) distance. */
export function editDistance(a: string, b: string, max = 2): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > max) return max + 1
  const rows = a.length + 1
  const cols = b.length + 1
  const matrix: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0))
  for (let i = 0; i < rows; i++) matrix[i]![0] = i
  for (let j = 0; j < cols; j++) matrix[0]![j] = j
  for (let i = 1; i < rows; i++) {
    let rowMin = Number.POSITIVE_INFINITY
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let value = Math.min(matrix[i - 1]![j]! + 1, matrix[i]![j - 1]! + 1, matrix[i - 1]![j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, matrix[i - 2]![j - 2]! + 1)
      }
      matrix[i]![j] = value
      rowMin = Math.min(rowMin, value)
    }
    if (rowMin > max) return max + 1
  }
  return matrix[a.length]![b.length]!
}

function normaliseScore(raw: number, query: string): number {
  // Raw scores grow with query length; normalise into 0..1 for comparability.
  const theoretical = query.length * 11 + 12
  return Math.max(0, Math.min(1, raw / theoretical))
}

export function single(query: string, target: string, options: FuzzyOptions = {}): FuzzyResult<string> | null {
  const metrics = options.metrics
  if (metrics) metrics.candidates++
  const prepared = prepare(target, options)
  const needle = fold(query, options)
  if (needle.length === 0) {
    const result = { target, score: 1, indexes: [], prepared }
    if (metrics) metrics.matched++
    return result
  }
  const found = match(needle, prepared.normalised)
  if (!found) {
    if (options.allowTypo) {
      const words = prepared.normalised.split(/\s+/)
      let distance = editDistance(needle, prepared.normalised, 1)
      for (const word of words) distance = Math.min(distance, editDistance(needle, word, 1))
      if (distance <= 1) {
        const result = { target, score: distance === 0 ? 0.9 : 0.35, indexes: [], prepared }
        if (metrics) metrics.matched++
        return result
      }
    }
    return null
  }
  if (metrics) {
    metrics.matched++
    metrics.comparisons += prepared.normalised.length
  }
  let score = normaliseScore(found.score, needle)
  if (options.scoreFn) score = options.scoreFn(score, target)
  if (score < (options.threshold ?? 0)) return null
  return { target, score, indexes: found.positions, prepared }
}

export function go<T = string>(query: string, targets: readonly T[], options: FuzzyOptions = {}): Array<FuzzyResult<T>> {
  const metrics = options.metrics
  const started = performance.now()
  const limit = options.limit ?? 100
  const results: Array<FuzzyResult<T>> = []

  if (options.keys && options.keys.length > 0) {
    for (const target of targets) {
      if (metrics) metrics.candidates++
      let best: FuzzyResult<T> | null = null
      for (const key of options.keys) {
        const value = (target as unknown as Record<string, unknown>)[key]
        if (typeof value !== "string") continue
        const result = single(query, value, { ...options, keys: undefined, metrics: undefined })
        if (!result) continue
        const weight = options.keyWeights?.[key] ?? 1
        const weighted: FuzzyResult<T> = {
          target,
          score: Math.min(1, result.score * weight),
          indexes: result.indexes,
          key,
          prepared: result.prepared,
        }
        if (!best || weighted.score > best.score) best = weighted
      }
      if (best) {
        if (metrics) metrics.matched++
        results.push(best)
      }
    }
  } else {
    for (const target of targets) {
      const text = String(target)
      const result = single(query, text, { ...options, metrics })
      if (result) results.push({ ...result, target } as FuzzyResult<T>)
    }
  }

  results.sort((a, b) => b.score - a.score)
  if (metrics) metrics.durationMs += performance.now() - started
  return results.slice(0, limit)
}

/** Render matched characters wrapped in tags. */
export function highlight(
  result: FuzzyResult<string>,
  openTag = "<b>",
  closeTag = "</b>",
): string {
  const text = result.target
  if (result.indexes.length === 0) return text
  const marks = new Set(result.indexes)
  let out = ""
  let inside = false
  for (let i = 0; i < text.length; i++) {
    const marked = marks.has(i)
    if (marked && !inside) {
      out += openTag
      inside = true
    } else if (!marked && inside) {
      out += closeTag
      inside = false
    }
    out += text[i]
  }
  if (inside) out += closeTag
  return out
}

export function cleanup(): void {
  FuzzyIndexRegistry.clear()
}

const FuzzyIndexRegistry = new Map<string, FuzzyIndex<unknown>>()

/**
 * Reusable index: normalises each target once and caches it, so repeated
 * keystroke searches skip the fold step.
 */
export class FuzzyIndex<T = string> {
  readonly #items: Array<{ target: T; prepared: PreparedTarget }> = []
  #options: FuzzyOptions

  constructor(targets: readonly T[] = [], options: FuzzyOptions = {}) {
    this.#options = options
    for (const target of targets) this.add(target)
  }

  add(target: T): this {
    this.#items.push({ target, prepared: prepare(String(target), this.#options) })
    return this
  }

  remove(target: T): this {
    const index = this.#items.findIndex((item) => item.target === target)
    if (index >= 0) this.#items.splice(index, 1)
    return this
  }

  get size(): number {
    return this.#items.length
  }

  search(query: string, options: FuzzyOptions = {}): Array<FuzzyResult<T>> {
    const merged = { ...this.#options, ...options }
    const metrics = merged.metrics
    const started = performance.now()
    const needle = fold(query, merged)
    const results: Array<FuzzyResult<T>> = []
    for (const item of this.#items) {
      if (metrics) metrics.candidates++
      if (needle.length === 0) {
        results.push({ target: item.target, score: 1, indexes: [], prepared: item.prepared })
        continue
      }
      const found = match(needle, item.prepared.normalised)
      if (!found) continue
      let score = normaliseScore(found.score, needle)
      if (merged.scoreFn) score = merged.scoreFn(score, item.target)
      if (score < (merged.threshold ?? 0)) continue
      if (metrics) {
        metrics.matched++
        metrics.comparisons += item.prepared.normalised.length
      }
      results.push({ target: item.target, score, indexes: found.positions, prepared: item.prepared })
    }
    results.sort((a, b) => b.score - a.score)
    if (metrics) metrics.durationMs += performance.now() - started
    return results.slice(0, merged.limit ?? 100)
  }

  static cached<T>(key: string, targets: readonly T[], options: FuzzyOptions = {}): FuzzyIndex<T> {
    const existing = FuzzyIndexRegistry.get(key)
    if (existing) return existing as unknown as FuzzyIndex<T>
    const index = new FuzzyIndex<T>(targets, options)
    FuzzyIndexRegistry.set(key, index as unknown as FuzzyIndex<unknown>)
    return index
  }
}

/** Lazily yield matches so callers can render progressively. */
export function* goLazy<T = string>(
  query: string,
  targets: Iterable<T>,
  options: FuzzyOptions = {},
): Generator<FuzzyResult<T>> {
  for (const target of targets) {
    const result = single(query, String(target), options)
    if (result) yield { ...result, target } as FuzzyResult<T>
  }
}
