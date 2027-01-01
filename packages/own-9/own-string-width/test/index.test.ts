// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  centerByWidth,
  charWidth,
  columnOf,
  fitToWidth,
  getMetrics,
  graphemeCount,
  graphemes,
  hasAnsi,
  padEndByWidth,
  padStartByWidth,
  prefixFitting,
  resetMetrics,
  scanAnsi,
  sliceByWidth,
  stringWidth,
  stripAnsi,
  truncate,
  widthMap,
  wrapByWidth,
} from '../src/index.ts'

describe('stringWidth', () => {
  test('ASCII counts one cell per character', () => {
    expect(stringWidth('hello')).toBe(5)
    expect(stringWidth('')).toBe(0)
  })

  test('CJK and fullwidth characters take two cells', () => {
    expect(stringWidth('漢字')).toBe(4)
    expect(stringWidth('ＡＢ')).toBe(4)
    expect(stringWidth('ｱｲ')).toBe(2)
  })

  test('combining marks do not add width', () => {
    expect(stringWidth('e\u0301')).toBe(1)
    expect(stringWidth('cafe\u0301')).toBe(4)
  })

  test('emoji clusters take two cells', () => {
    expect(stringWidth('😀')).toBe(2)
    expect(stringWidth('a😀b')).toBe(4)
  })

  test('ZWJ sequences count as a single cluster', () => {
    const family = '👨‍👩‍👧‍👦'
    expect(graphemeCount(family)).toBe(1)
    expect(stringWidth(family)).toBe(2)
  })

  test('flags count as one cluster', () => {
    expect(graphemeCount('🇺🇸')).toBe(1)
    expect(stringWidth('🇺🇸')).toBe(2)
  })

  test('ANSI escapes are ignored', () => {
    expect(stringWidth('\u001b[31mred\u001b[0m')).toBe(3)
    expect(stringWidth('\u001b]8;;https://x.dev\u0007link\u001b]8;;\u0007')).toBe(4)
  })

  test('tabs honour the tabWidth option', () => {
    expect(stringWidth('a\tb')).toBe(2)
    expect(stringWidth('a\tb', { tabWidth: 4 })).toBe(6)
  })

  test('ambiguous width is configurable', () => {
    expect(stringWidth('α')).toBe(1)
    expect(stringWidth('α', { ambiguousIsNarrow: false })).toBe(2)
  })

  test('emoji width is configurable', () => {
    expect(stringWidth('😀', { emojiWidth: 1 })).toBe(1)
  })

  test('control characters take no space', () => {
    expect(stringWidth('a\nb')).toBe(2)
    expect(stringWidth('\u0000')).toBe(0)
  })

  test('rejects non strings', () => {
    expect(() => stringWidth(42 as unknown as string)).toThrow(TypeError)
  })
})

describe('ANSI helpers', () => {
  test('stripAnsi removes SGR, OSC and CSI sequences', () => {
    expect(stripAnsi('\u001b[1;32mok\u001b[0m')).toBe('ok')
    expect(stripAnsi('\u001b[2K\u001b[1G')).toBe('')
    expect(stripAnsi('plain')).toBe('plain')
  })

  test('hasAnsi detects escape sequences', () => {
    expect(hasAnsi('\u001b[0m')).toBe(true)
    expect(hasAnsi('plain')).toBe(false)
  })

  test('scanAnsi separates text and escapes', () => {
    const segments = scanAnsi('a\u001b[31mb')
    expect(segments.map((segment) => segment.kind)).toEqual(['text', 'escape', 'text'])
    expect(segments[1]!.value).toBe('\u001b[31m')
  })
})

describe('width aware operations', () => {
  test('sliceByWidth never splits a wide character', () => {
    expect(sliceByWidth('漢字abc', 0, 3)).toBe('漢')
    expect(sliceByWidth('漢字abc', 4, 7)).toBe('abc')
  })

  test('truncate appends an ellipsis', () => {
    expect(truncate('abcdef', 4)).toBe('abc…')
    expect(truncate('abc', 5)).toBe('abc')
    expect(truncate('漢字漢字', 5)).toBe('漢字…')
    expect(truncate('abcdef', 0)).toBe('')
  })

  test('truncate with a wide ellipsis', () => {
    expect(truncate('abcdef', 1, '…')).toBe('…')
  })

  test('padding helpers respect cell width', () => {
    expect(padEndByWidth('漢', 4)).toBe('漢  ')
    expect(padStartByWidth('漢', 4, '.')).toBe('..漢')
    expect(centerByWidth('ab', 6, '-')).toBe('--ab--')
  })

  test('fitToWidth pads and truncates', () => {
    expect(fitToWidth('abcdef', 4)).toBe('abc…')
    expect(fitToWidth('ab', 4)).toBe('ab  ')
    expect(stringWidth(fitToWidth('漢字', 3))).toBe(3)
  })

  test('wrapByWidth wraps on spaces', () => {
    expect(wrapByWidth('the quick brown fox', 10)).toEqual(['the quick', 'brown fox'])
  })

  test('wrapByWidth hard splits long words', () => {
    expect(wrapByWidth('supercalifragilistic', 6)).toEqual(['superc', 'alifra', 'gilist', 'ic'])
  })

  test('wrapByWidth keeps empty lines', () => {
    expect(wrapByWidth('a\n\nb', 5)).toEqual(['a', '', 'b'])
  })

  test('wrapByWidth rejects non positive widths', () => {
    expect(() => wrapByWidth('x', 0)).toThrow(RangeError)
  })

  test('prefixFitting stops before overflow', () => {
    expect(prefixFitting('漢字abc', 3)).toEqual({ text: '漢', width: 2 })
    expect(prefixFitting('abc', 10)).toEqual({ text: 'abc', width: 3 })
  })

  test('columnOf maps offsets to columns', () => {
    expect(columnOf('漢字abc', 1)).toBe(2)
    expect(columnOf('abc', 2)).toBe(2)
  })

  test('widthMap reports per cluster widths', () => {
    expect(widthMap('a漢')).toEqual([
      { segment: 'a', width: 1, index: 0 },
      { segment: '漢', width: 2, index: 1 },
    ])
  })

  test('graphemes returns indices', () => {
    expect(graphemes('a😀').map((grapheme) => grapheme.index)).toEqual([0, 1])
  })

  test('charWidth handles special characters', () => {
    expect(charWidth('a')).toBe(1)
    expect(charWidth('漢')).toBe(2)
    expect(charWidth('\n')).toBe(0)
    expect(charWidth('\t', { tabWidth: 2 })).toBe(2)
  })
})

describe('metrics', () => {
  test('tracks calls, clusters and cache hits', () => {
    resetMetrics()
    stringWidth('abc')
    stringWidth('abc')
    const current = getMetrics()
    expect(current.calls).toBe(2)
    expect(current.graphemes).toBe(6)
    expect(current.cacheHits).toBe(3)
  })

  test('counts ansi strings', () => {
    resetMetrics()
    stringWidth('\u001b[31mx\u001b[0m')
    expect(getMetrics().ansiStrings).toBe(1)
  })
})
