// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Terminal display width and width-aware string operations.
 *
 * `stringWidth` understands ANSI escape sequences, grapheme clusters, ZWJ emoji,
 * regional indicator flags, combining marks, fullwidth forms and East Asian
 * ambiguous characters. On top of the width primitive this module ships
 * width-correct slicing, padding, truncation and wrapping helpers.
 */
import { eastAsianWidth, widthOf } from '@zyraxon-ai/own-east-asian-width'
import { hasAnsi, stripAnsi } from './ansi.ts'
import { analyzeGrapheme, graphemes } from './segment.ts'

export { hasAnsi, scanAnsi, stripAnsi } from './ansi.ts'
export { analyzeGrapheme, graphemeCount, graphemes } from './segment.ts'
export type { AnsiSegment } from './ansi.ts'
export type { Grapheme, GraphemeAnalysis } from './segment.ts'

export interface StringWidthOptions {
  /** Treat East Asian ambiguous characters as one cell (default `true`). */
  ambiguousIsNarrow?: boolean
  /** Cells per tab character (default `0`, i.e. tabs are ignored). */
  tabWidth?: number
  /** Cells reserved for emoji clusters (default `2`). */
  emojiWidth?: 1 | 2
}

export interface WidthMetrics {
  calls: number
  /** Clusters measured. */
  graphemes: number
  /** Cluster width cache hits. */
  cacheHits: number
  /** Strings that contained escape sequences. */
  ansiStrings: number
}

const metrics: WidthMetrics = { calls: 0, graphemes: 0, cacheHits: 0, ansiStrings: 0 }
const clusterCache = new Map<string, number>()

function cacheKey(segment: string, options: StringWidthOptions): string {
  const { ambiguousIsNarrow = true, tabWidth = 0, emojiWidth = 2 } = options
  if (ambiguousIsNarrow && tabWidth === 0 && emojiWidth === 2) return segment
  return `${ambiguousIsNarrow ? 1 : 0}:${tabWidth}:${emojiWidth}:${segment}`
}
const CACHE_LIMIT = 8192

export function getMetrics(): Readonly<WidthMetrics> {
  return { ...metrics }
}

export function resetMetrics(): void {
  metrics.calls = 0
  metrics.graphemes = 0
  metrics.cacheHits = 0
  metrics.ansiStrings = 0
  clusterCache.clear()
}

// Format, control and combining-only clusters occupy no cells, which is what the
// third-party `string-width` this replaces reports for them.
const zeroWidthCluster = /^[\p{Cc}\p{Cf}\p{Mn}\p{Me}\p{Zl}\p{Zp}]$/u

/** Width of a single grapheme cluster (or code point) in terminal cells. */
export function charWidth(input: string, options: StringWidthOptions = {}): number {
  const { ambiguousIsNarrow = true, emojiWidth = 2 } = options
  if (input === '\n' || input === '\r') return 0
  if (input === '\t') return options.tabWidth ?? 0
  if (zeroWidthCluster.test(input)) return 0
  const analysis = analyzeGrapheme(input)
  if (analysis.emoji) return emojiWidth
  const codePoint = input.codePointAt(0)
  if (codePoint === undefined) return 0
  return widthOf(codePoint, !ambiguousIsNarrow)
}

/**
 * Display width of a string in terminal cells.
 *
 * Escape sequences are ignored, control characters take no space and each
 * grapheme cluster is measured as a whole.
 */
export function stringWidth(input: string, options: StringWidthOptions = {}): number {
  if (typeof input !== 'string') throw new TypeError('stringWidth: expected a string')
  metrics.calls++
  if (input === '') return 0

  const { tabWidth = 0, emojiWidth = 2 } = options
  let text = input
  if (hasAnsi(text)) {
    metrics.ansiStrings++
    text = stripAnsi(text)
    if (text === '') return 0
  }

  let total = 0
  for (const { segment } of graphemes(text)) {
    metrics.graphemes++
    const key = cacheKey(segment, options)
    const cached = clusterCache.get(key)
    if (cached !== undefined) {
      metrics.cacheHits++
      total += cached
      continue
    }

    let width: number
    if (segment === '\n' || segment === '\r') width = 0
    else if (segment === '\t') width = tabWidth
    else if (zeroWidthCluster.test(segment)) width = 0
    else {
      const analysis = analyzeGrapheme(segment)
      if (analysis.emoji) width = emojiWidth
      else width = widthOf(segment.codePointAt(0)!, options.ambiguousIsNarrow === false)
    }

    if (clusterCache.size >= CACHE_LIMIT) clusterCache.clear()
    clusterCache.set(key, width)
    total += width
  }
  return total
}

/** Per-cluster widths with their original code unit offsets. */
export function widthMap(
  input: string,
  options: StringWidthOptions = {},
): Array<{ segment: string; width: number; index: number }> {
  const out: Array<{ segment: string; width: number; index: number }> = []
  for (const { segment, index } of graphemes(input)) out.push({ segment, width: stringWidth(segment, options), index })
  return out
}

/** Slice by display columns. Escape sequences are dropped from the result. */
export function sliceByWidth(
  input: string,
  start: number,
  end = Number.POSITIVE_INFINITY,
  options: StringWidthOptions = {},
): string {
  const text = hasAnsi(input) ? stripAnsi(input) : input
  let column = 0
  let output = ''
  for (const { segment } of graphemes(text)) {
    const width = stringWidth(segment, options)
    const next = column + width
    if (column >= start && next <= end) output += segment
    column = next
    if (column >= end) break
  }
  return output
}

/** Truncate to `maxWidth` cells, appending `ellipsis` when content is cut. */
export function truncate(input: string, maxWidth: number, ellipsis = '…', options: StringWidthOptions = {}): string {
  if (maxWidth <= 0) return ''
  if (stringWidth(input, options) <= maxWidth) return input
  const ellipsisWidth = stringWidth(ellipsis, options)
  if (ellipsisWidth > maxWidth) return sliceByWidth(ellipsis, 0, maxWidth, options)
  return sliceByWidth(input, 0, maxWidth - ellipsisWidth, options) + ellipsis
}

function repeatToWidth(fill: string, width: number, options: StringWidthOptions): string {
  const fillWidth = stringWidth(fill, options)
  if (fillWidth <= 0) return ''
  return sliceByWidth(fill.repeat(Math.ceil(width / fillWidth)), 0, width, options)
}

export function padEndByWidth(input: string, width: number, fill = ' ', options: StringWidthOptions = {}): string {
  const padding = width - stringWidth(input, options)
  if (padding <= 0) return input
  return input + repeatToWidth(fill, padding, options)
}

export function padStartByWidth(input: string, width: number, fill = ' ', options: StringWidthOptions = {}): string {
  const padding = width - stringWidth(input, options)
  if (padding <= 0) return input
  return repeatToWidth(fill, padding, options) + input
}

export function centerByWidth(input: string, width: number, fill = ' ', options: StringWidthOptions = {}): string {
  const padding = width - stringWidth(input, options)
  if (padding <= 0) return input
  const left = Math.floor(padding / 2)
  return padEndByWidth(padStartByWidth(input, stringWidth(input, options) + left, fill, options), width, fill, options)
}

function splitLongWord(word: string, width: number, options: StringWidthOptions): string[] {
  const pieces: string[] = []
  let piece = ''
  let pieceWidth = 0
  for (const { segment } of graphemes(word)) {
    const segmentWidth = stringWidth(segment, options)
    if (pieceWidth > 0 && pieceWidth + segmentWidth > width) {
      pieces.push(piece)
      piece = ''
      pieceWidth = 0
    }
    piece += segment
    pieceWidth += segmentWidth
  }
  if (piece !== '') pieces.push(piece)
  return pieces
}

/**
 * Wrap text to `width` cells. Words longer than the limit are hard-split; ANSI
 * escapes survive because wrapping operates on the original string.
 */
export function wrapByWidth(input: string, width: number, options: StringWidthOptions = {}): string[] {
  if (width <= 0) throw new RangeError('wrapByWidth: width must be positive')
  const lines: string[] = []
  for (const rawLine of input.split('\n')) {
    if (rawLine === '') {
      lines.push('')
      continue
    }
    let line = ''
    let lineWidth = 0
    for (const word of rawLine.split(/(\s+)/)) {
      if (word === '') continue
      const wordWidth = stringWidth(word, options)
      if (lineWidth > 0 && lineWidth + wordWidth > width) {
        lines.push(line.replace(/\s+$/, ''))
        line = ''
        lineWidth = 0
        if (/^\s+$/.test(word)) continue
      }
      if (wordWidth > width) {
        for (const piece of splitLongWord(word, width, options)) {
          if (lineWidth > 0) {
            lines.push(line.replace(/\s+$/, ''))
            line = ''
            lineWidth = 0
          }
          lines.push(piece)
        }
        continue
      }
      line += word
      lineWidth += wordWidth
    }
    if (line !== '' || lines.length === 0) lines.push(line.replace(/\s+$/, ''))
  }
  return lines
}

/** Pad or truncate to an exact cell width. */
export function fitToWidth(input: string, width: number, ellipsis = '…', options: StringWidthOptions = {}): string {
  return padEndByWidth(truncate(input, width, ellipsis, options), width, ' ', options)
}

/** Column at which the given code unit offset sits. */
export function columnOf(input: string, offset: number, options: StringWidthOptions = {}): number {
  return stringWidth((hasAnsi(input) ? stripAnsi(input) : input).slice(0, offset), options)
}

/** Longest prefix that fits into `width` cells without breaking a cluster. */
export function prefixFitting(
  input: string,
  width: number,
  options: StringWidthOptions = {},
): { text: string; width: number } {
  let column = 0
  let text = ''
  for (const { segment } of graphemes(input)) {
    const segmentWidth = stringWidth(segment, options)
    if (column + segmentWidth > width) break
    text += segment
    column += segmentWidth
  }
  return { text, width: column }
}

export { eastAsianWidth }

export default stringWidth
