// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Grapheme cluster segmentation without dependencies.
 *
 * Uses `Intl.Segmenter` when the runtime provides it (Bun and Node >= 16 do) and
 * falls back to a hand written state machine that understands surrogate pairs,
 * combining marks, ZWJ emoji sequences, variation selectors, keycaps, skin tone
 * modifiers and regional indicator flag pairs.
 */

export interface Grapheme {
  segment: string
  index: number
}

const segmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : undefined

const combining = /\p{Mark}/u
const extendedPictographic = /\p{Extended_Pictographic}/u
const regionalIndicator = /\p{Regional_Indicator}/u
const emojiPresentation = /\p{Emoji_Presentation}/u
const modifierSymbol = /\p{Emoji_Modifier}/u

export function isRegionalIndicator(codePoint: number): boolean {
  return codePoint >= 0x1f1e6 && codePoint <= 0x1f1ff
}

export function isVariationSelector(codePoint: number): boolean {
  return (codePoint >= 0xfe00 && codePoint <= 0xfe0f) || (codePoint >= 0xe0100 && codePoint <= 0xe01ef)
}

export function isZeroWidthCodePoint(codePoint: number): boolean {
  if (codePoint === 0x200d) return true // ZWJ
  if (codePoint === 0x200b || codePoint === 0x200c) return true // ZWSP / ZWNJ
  if (codePoint === 0xfeff) return true // BOM
  return isVariationSelector(codePoint)
}

function fallbackSegment(input: string): Grapheme[] {
  const result: Grapheme[] = []
  let current = ''
  let start = 0
  let joinNext = false
  let flagOpen = false
  let previousWasRegional = false

  for (let index = 0; index < input.length; ) {
    const codePoint = input.codePointAt(index)!
    const char = String.fromCodePoint(codePoint)
    const size = char.length
    const mark = combining.test(char)
    const modifier = modifierSymbol.test(char)

    if (current === '') {
      current = char
      start = index
      previousWasRegional = isRegionalIndicator(codePoint)
      index += size
      continue
    }

    if (joinNext || mark || modifier || isVariationSelector(codePoint)) {
      current += char
      joinNext = codePoint === 0x200d
      index += size
      continue
    }

    if (isRegionalIndicator(codePoint) && previousWasRegional && !flagOpen) {
      current += char
      flagOpen = true
      previousWasRegional = false
      index += size
      continue
    }

    result.push({ segment: current, index: start })
    current = char
    start = index
    joinNext = codePoint === 0x200d
    flagOpen = false
    previousWasRegional = isRegionalIndicator(codePoint)
    index += size
  }

  if (current !== '') result.push({ segment: current, index: start })
  return result
}

export function graphemes(input: string): Grapheme[] {
  if (segmenter) {
    const out: Grapheme[] = []
    for (const part of segmenter.segment(input)) out.push({ segment: part.segment, index: part.index })
    return out
  }
  return fallbackSegment(input)
}

export function graphemeCount(input: string): number {
  let count = 0
  for (const _ of segmenter ? segmenter.segment(input) : fallbackSegment(input)) count++
  return count
}

export interface GraphemeAnalysis {
  segment: string
  /** Terminal cells occupied by the cluster. */
  width: number
  /** True when the cluster renders as an emoji (2 cells by convention). */
  emoji: boolean
}

export function analyzeGrapheme(segment: string): GraphemeAnalysis {
  const emoji =
    extendedPictographic.test(segment) ||
    emojiPresentation.test(segment) ||
    regionalIndicator.test(segment) ||
    modifierSymbol.test(segment) ||
    segment.includes('\u200d') ||
    segment.includes('\ufe0f')
  return { segment, width: emoji ? 2 : 1, emoji }
}
