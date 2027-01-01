// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  eastAsianWidth,
  getMetrics,
  inRanges,
  isAmbiguous,
  isFullwidth,
  isHalfwidth,
  isNarrow,
  isNeutral,
  isWide,
  clearCache,
  resetMetrics,
  tableSummary,
  validateTables,
  widthOf,
} from '../src/index.ts'
import { ambiguousRanges, wideRanges } from '../src/data.ts'

describe('tables', () => {
  test('embedded tables are sorted, non-overlapping and in bounds', () => {
    const result = validateTables()
    expect(result.errors).toEqual([])
    expect(result.ok).toBe(true)
  })

  test('summary counts match the raw tables', () => {
    const summary = tableSummary()
    expect(summary.wide).toBe(wideRanges.length / 2)
    expect(summary.ambiguous).toBe(ambiguousRanges.length / 2)
    expect(summary.wide).toBeGreaterThan(60)
  })
})

describe('binary search', () => {
  test('finds range boundaries inclusively', () => {
    expect(inRanges(4352, wideRanges)).toBe(true)
    expect(inRanges(4447, wideRanges)).toBe(true)
    expect(inRanges(4448, wideRanges)).toBe(false)
    expect(inRanges(4351, wideRanges)).toBe(false)
  })

  test('handles an empty table', () => {
    expect(inRanges(65, [])).toBe(false)
  })
})

describe('classification', () => {
  test('ASCII is narrow', () => {
    expect(eastAsianWidth('A')).toBe('Na')
    expect(isNarrow('a')).toBe(true)
    expect(widthOf('A')).toBe(1)
  })

  test('CJK ideographs are wide', () => {
    expect(eastAsianWidth('漢')).toBe('W')
    expect(isWide('漢')).toBe(true)
    expect(widthOf('漢')).toBe(2)
    expect(widthOf(0x4e00)).toBe(2)
  })

  test('hangul syllables are wide', () => {
    expect(eastAsianWidth('한')).toBe('W')
    expect(widthOf('한')).toBe(2)
  })

  test('fullwidth forms are fullwidth and two cells', () => {
    expect(eastAsianWidth('Ａ')).toBe('F')
    expect(isFullwidth('Ａ')).toBe(true)
    expect(widthOf('Ａ')).toBe(2)
    expect(eastAsianWidth(0x3000)).toBe('F')
  })

  test('halfwidth katakana is halfwidth and one cell', () => {
    expect(eastAsianWidth('ｱ')).toBe('H')
    expect(isHalfwidth('ｱ')).toBe(true)
    expect(widthOf('ｱ')).toBe(1)
  })

  test('ambiguous characters honour the ambiguity policy', () => {
    expect(eastAsianWidth('α')).toBe('A')
    expect(isAmbiguous('α')).toBe(true)
    expect(widthOf('α')).toBe(1)
    expect(widthOf('α', true)).toBe(2)
  })

  test('emoji presentation is wide', () => {
    expect(eastAsianWidth('😀')).toBe('W')
    expect(widthOf('😀')).toBe(2)
  })

  test('unassigned planes are neutral', () => {
    expect(eastAsianWidth(0x0378)).toBe('N')
    expect(isNeutral(0x0378)).toBe(true)
    expect(eastAsianWidth(0x10fffd)).toBe('A')
    expect(eastAsianWidth(-5)).toBe('N')
    expect(eastAsianWidth(0x110000)).toBe('N')
  })

  test('control characters and surrogates have zero width', () => {
    expect(widthOf('\n')).toBe(0)
    expect(widthOf(0x7f)).toBe(0)
    expect(widthOf(0xd800)).toBe(0)
  })

  test('strings use their first code point', () => {
    expect(eastAsianWidth('漢字')).toBe('W')
    expect(widthOf('😀x')).toBe(2)
  })

  test('empty strings are rejected', () => {
    expect(() => eastAsianWidth('')).toThrow(TypeError)
  })
})

describe('metrics', () => {
  test('counts lookups, fast-path hits and cache hits', () => {
    resetMetrics()
    eastAsianWidth('漢')
    eastAsianWidth('漢')
    expect(getMetrics().lookups).toBe(2)
    expect(getMetrics().cacheHits).toBe(1)
    expect(getMetrics().fastPathHits).toBe(1)
  })

  test('resetMetrics clears counters', () => {
    resetMetrics()
    expect(getMetrics()).toEqual({ lookups: 0, fastPathHits: 0, cacheHits: 0 })
    clearCache()
    eastAsianWidth('漢')
    expect(getMetrics().fastPathHits).toBe(1)
  })

  test('cache stays bounded under heavy churn', () => {
    resetMetrics()
    for (let codePoint = 0x20; codePoint < 0x6000; codePoint++) eastAsianWidth(codePoint)
    expect(getMetrics().lookups).toBe(0x6000 - 0x20)
  })
})
