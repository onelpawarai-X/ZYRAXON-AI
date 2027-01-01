// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Source map v3 decoding.
 *
 * Supports plain maps and indexed maps (`sections`), `sourceRoot` resolution and
 * inline `sourcesContent`. Mappings are decoded once into per-line segment arrays
 * and queried with binary search, so repeated lookups stay cheap.
 */

export interface RawSourceMap {
  version: number
  file?: string
  sourceRoot?: string
  sources?: string[]
  sourcesContent?: Array<string | null>
  names?: string[]
  mappings?: string
  sections?: Array<{ offset: { line: number; column: number }; map: RawSourceMap }>
}

export interface MappingSegment {
  generatedColumn: number
  sourceIndex?: number
  originalLine?: number
  originalColumn?: number
  nameIndex?: number
}

export interface OriginalPosition {
  source?: string
  line?: number
  column?: number
  name?: string
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const BASE64_INDEX = new Map<string, number>([...BASE64].map((char, index) => [char, index]))

/** Decode one VLQ value starting at `index`; returns the value and the next index. */
export function decodeVlq(input: string, index: number): { value: number; index: number } {
  let result = 0
  let shift = 0
  let continuation = true
  let cursor = index
  while (continuation) {
    if (cursor >= input.length) throw new RangeError('vlq: unexpected end of input')
    const digit = BASE64_INDEX.get(input[cursor]!)
    if (digit === undefined) throw new RangeError(`vlq: invalid base64 character '${input[cursor]}'`)
    continuation = (digit & 32) !== 0
    result += (digit & 31) << shift
    shift += 5
    cursor++
  }
  const negative = (result & 1) === 1
  const value = result >> 1
  return { value: negative ? -value : value, index: cursor }
}

/** Decode a full `mappings` string into segments per generated line. */
export function decodeMappings(mappings: string): MappingSegment[][] {
  const lines: MappingSegment[][] = []
  let sourceIndex = 0
  let originalLine = 0
  let originalColumn = 0
  let nameIndex = 0

  for (const line of mappings.split(';')) {
    const segments: MappingSegment[] = []
    let generatedColumn = 0
    if (line !== '') {
      for (const group of line.split(',')) {
        if (group === '') continue
        let cursor = 0
        const columnResult = decodeVlq(group, cursor)
        generatedColumn += columnResult.value
        cursor = columnResult.index
        const segment: MappingSegment = { generatedColumn }
        if (cursor < group.length) {
          const sourceResult = decodeVlq(group, cursor)
          sourceIndex += sourceResult.value
          cursor = sourceResult.index
          const lineResult = decodeVlq(group, cursor)
          originalLine += lineResult.value
          cursor = lineResult.index
          const columnValue = decodeVlq(group, cursor)
          originalColumn += columnValue.value
          cursor = columnValue.index
          segment.sourceIndex = sourceIndex
          segment.originalLine = originalLine
          segment.originalColumn = originalColumn
          if (cursor < group.length) {
            const nameResult = decodeVlq(group, cursor)
            nameIndex += nameResult.value
            segment.nameIndex = nameIndex
          }
        }
        segments.push(segment)
      }
    }
    segments.sort((a, b) => a.generatedColumn - b.generatedColumn)
    lines.push(segments)
  }
  return lines
}

/** Resolve a source path against `sourceRoot`. */
export function resolveSource(source: string, sourceRoot?: string): string {
  if (!sourceRoot) return source
  if (/^(?:[a-z]+:)?\/\//i.test(source) || source.startsWith('/')) return source
  const root = sourceRoot.endsWith('/') ? sourceRoot : `${sourceRoot}/`
  return `${root}${source}`
}

export class SourceMapConsumer {
  readonly map: RawSourceMap
  private readonly lines: MappingSegment[][]
  private readonly sections: Array<{ offset: { line: number; column: number }; consumer: SourceMapConsumer }>

  constructor(map: RawSourceMap | string) {
    const parsed: RawSourceMap = typeof map === 'string' ? JSON.parse(map) : map
    if (parsed.version !== 3 && parsed.version !== undefined) {
      throw new TypeError(`source map: unsupported version ${parsed.version}`)
    }
    this.map = parsed
    this.lines = parsed.sections ? [] : decodeMappings(parsed.mappings ?? '')
    this.sections = (parsed.sections ?? []).map((section) => ({
      offset: section.offset,
      consumer: new SourceMapConsumer(section.map),
    }))
  }

  /** Number of generated lines described by this map. */
  get lineCount(): number {
    if (this.sections.length > 0) return Math.max(0, ...this.sections.map((section) => section.offset.line + section.consumer.lineCount))
    return this.lines.length
  }

  /** Source text for an index when `sourcesContent` is present. */
  sourceContentFor(sourceIndex: number): string | undefined {
    return this.map.sourcesContent?.[sourceIndex] ?? undefined
  }

  /**
   * Map a generated position (1-based line, 0-based column) to its original
   * position. Returns `{}` when the position is unmapped.
   */
  originalPositionFor(position: { line: number; column: number }): OriginalPosition {
    if (this.sections.length > 0) {
      let chosen: (typeof this.sections)[number] | undefined
      for (const section of this.sections) {
        if (section.offset.line + 1 > position.line) continue
        if (section.offset.line + 1 === position.line && section.offset.column > position.column) continue
        chosen = section
      }
      if (!chosen) return {}
      return chosen.consumer.originalPositionFor({
        line: position.line - chosen.offset.line,
        column: position.column - (position.line === chosen.offset.line + 1 ? chosen.offset.column : 0),
      })
    }

    const segments = this.lines[position.line - 1]
    if (!segments || segments.length === 0) return {}

    let low = 0
    let high = segments.length - 1
    let match: MappingSegment | undefined
    while (low <= high) {
      const middle = (low + high) >> 1
      const segment = segments[middle]!
      if (segment.generatedColumn <= position.column) {
        match = segment
        low = middle + 1
      } else {
        high = middle - 1
      }
    }
    if (!match || match.sourceIndex === undefined) return {}

    const source = this.map.sources?.[match.sourceIndex]
    return {
      source: source === undefined ? undefined : resolveSource(source, this.map.sourceRoot),
      line: match.originalLine === undefined ? undefined : match.originalLine + 1,
      column: match.originalColumn,
      name: match.nameIndex === undefined ? undefined : this.map.names?.[match.nameIndex],
    }
  }
}

export function createConsumer(map: RawSourceMap | string): SourceMapConsumer {
  return new SourceMapConsumer(map)
}
