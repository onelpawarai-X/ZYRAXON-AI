// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Unicode East Asian Width (UAX #11) classification.
 *
 * Zero dependencies. Ranges are flat `[start, end, ...]` code point pairs sorted
 * ascending, looked up with binary search plus a single-entry fast-path cache for
 * the hot CJK block.
 */
import {
  ambiguousMaximumCodePoint,
  ambiguousMinimalCodePoint,
  ambiguousRanges,
  fullwidthMaximumCodePoint,
  fullwidthMinimalCodePoint,
  fullwidthRanges,
  halfwidthMaximumCodePoint,
  halfwidthMinimalCodePoint,
  halfwidthRanges,
  narrowMaximumCodePoint,
  narrowMinimalCodePoint,
  narrowRanges,
  wideMaximumCodePoint,
  wideMinimalCodePoint,
  wideRanges,
} from './data.ts'

export type EastAsianWidth = 'A' | 'F' | 'H' | 'N' | 'Na' | 'W'

export interface WidthMetrics {
  /** Total number of classification calls. */
  lookups: number
  /** Calls answered by the fast-path block. */
  fastPathHits: number
  /** Calls answered by the code point cache. */
  cacheHits: number
}

const metrics: WidthMetrics = { lookups: 0, fastPathHits: 0, cacheHits: 0 }

export function getMetrics(): Readonly<WidthMetrics> {
  return { ...metrics }
}

/** Drop the memoised classifications without touching the counters. */
export function clearCache(): void {
  cache.clear()
}

export function resetMetrics(): void {
  metrics.lookups = 0
  metrics.fastPathHits = 0
  metrics.cacheHits = 0
  cache.clear()
}

/** Binary search a flat range table; `false` when the code point is outside every range. */
export function inRanges(codePoint: number, ranges: readonly number[]): boolean {
  let low = 0
  let high = (ranges.length >> 1) - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    const start = ranges[mid * 2]!
    const end = ranges[mid * 2 + 1]!
    if (codePoint < start) high = mid - 1
    else if (codePoint > end) low = mid + 1
    else return true
  }
  return false
}

const CJK_FAST_PATH: readonly [number, number] = (() => {
  for (let index = 0; index < wideRanges.length; index += 2) {
    const start = wideRanges[index]!
    const end = wideRanges[index + 1]!
    if (start <= 0x4e00 && 0x4e00 <= end) return [start, end]
  }
  return [0x4e00, 0x9fff]
})()

const cache = new Map<number, EastAsianWidth>()
const CACHE_LIMIT = 4096

function resolve(input: string | number): number {
  if (typeof input === 'number') return input
  const codePoint = input.codePointAt(0)
  if (codePoint === undefined) throw new TypeError('east-asian-width: expected a non-empty string or code point')
  return codePoint
}

/**
 * Classify a code point (or the first code point of a string).
 *
 * Returns `'W'` (wide), `'F'` (fullwidth), `'A'` (ambiguous), `'H'` (halfwidth),
 * `'Na'` (narrow) or `'N'` (neutral).
 */
export function eastAsianWidth(input: string | number): EastAsianWidth {
  metrics.lookups++
  const codePoint = resolve(input)
  if (codePoint < 0 || codePoint > 0x10ffff) return 'N'

  const cached = cache.get(codePoint)
  if (cached !== undefined) {
    metrics.cacheHits++
    return cached
  }

  let result: EastAsianWidth
  if (codePoint >= CJK_FAST_PATH[0] && codePoint <= CJK_FAST_PATH[1]) {
    metrics.fastPathHits++
    result = 'W'
  } else if (inRanges(codePoint, wideRanges)) result = 'W'
  else if (inRanges(codePoint, fullwidthRanges)) result = 'F'
  else if (inRanges(codePoint, halfwidthRanges)) result = 'H'
  else if (inRanges(codePoint, ambiguousRanges)) result = 'A'
  else if (inRanges(codePoint, narrowRanges)) result = 'Na'
  else result = 'N'

  if (cache.size >= CACHE_LIMIT) cache.clear()
  cache.set(codePoint, result)
  return result
}

export const isWide = (input: string | number): boolean => eastAsianWidth(input) === 'W'
export const isFullwidth = (input: string | number): boolean => eastAsianWidth(input) === 'F'
export const isHalfwidth = (input: string | number): boolean => eastAsianWidth(input) === 'H'
export const isAmbiguous = (input: string | number): boolean => eastAsianWidth(input) === 'A'
export const isNarrow = (input: string | number): boolean => eastAsianWidth(input) === 'Na'
export const isNeutral = (input: string | number): boolean => eastAsianWidth(input) === 'N'

/**
 * Terminal cell width of a single code point under the given ambiguity policy.
 * Control characters and lone surrogates are reported as zero width so callers
 * can decide how to treat them.
 */
export function widthOf(input: string | number, ambiguousAsWide = false): 0 | 1 | 2 {
  const codePoint = resolve(input)
  if (codePoint < 0x20 || (codePoint >= 0x7f && codePoint < 0xa0)) return 0
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return 0
  switch (eastAsianWidth(codePoint)) {
    case 'W':
    case 'F':
      return 2
    case 'A':
      return ambiguousAsWide ? 2 : 1
    default:
      return 1
  }
}

export interface RangeTableSummary {
  ambiguous: number
  fullwidth: number
  halfwidth: number
  narrow: number
  wide: number
}

export function tableSummary(): RangeTableSummary {
  return {
    ambiguous: ambiguousRanges.length / 2,
    fullwidth: fullwidthRanges.length / 2,
    halfwidth: halfwidthRanges.length / 2,
    narrow: narrowRanges.length / 2,
    wide: wideRanges.length / 2,
  }
}

/** Sanity check the embedded tables: sorted, non-overlapping and within Unicode bounds. */
export function validateTables(): { ok: boolean; errors: string[] } {
  const errors: string[] = []
  const tables: Array<[string, readonly number[], number, number]> = [
    ['ambiguous', ambiguousRanges, ambiguousMinimalCodePoint, ambiguousMaximumCodePoint],
    ['fullwidth', fullwidthRanges, fullwidthMinimalCodePoint, fullwidthMaximumCodePoint],
    ['halfwidth', halfwidthRanges, halfwidthMinimalCodePoint, halfwidthMaximumCodePoint],
    ['narrow', narrowRanges, narrowMinimalCodePoint, narrowMaximumCodePoint],
    ['wide', wideRanges, wideMinimalCodePoint, wideMaximumCodePoint],
  ]
  for (const [name, ranges, min, max] of tables) {
    if (ranges.length % 2 !== 0) errors.push(`${name}: odd range table length`)
    if (ranges.length > 0 && ranges[0] !== min) errors.push(`${name}: min mismatch`)
    if (ranges.length > 0 && ranges[ranges.length - 1] !== max) errors.push(`${name}: max mismatch`)
    for (let index = 0; index < ranges.length; index += 2) {
      const start = ranges[index]!
      const end = ranges[index + 1]!
      if (start > end) errors.push(`${name}: inverted range at ${index}`)
      if (end > 0x10ffff) errors.push(`${name}: range beyond U+10FFFF at ${index}`)
      if (index > 0 && start <= ranges[index - 1]!) errors.push(`${name}: unsorted or overlapping at ${index}`)
    }
  }
  return { ok: errors.length === 0, errors }
}
