// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Source map support.
 *
 * Decodes source map v3 `mappings` (base64 VLQ), indexed maps (`sections`),
 * inline `data:` URIs and external map files, then rewrites stack traces and
 * `CallSite` objects to their original positions. Everything that touches the
 * filesystem or `Error.prepareStackTrace` is injectable.
 */
import { readFileSync } from 'node:fs'

export interface RawSourceMap {
  version: number
  file?: string
  sourceRoot?: string
  sources: string[]
  sourcesContent?: Array<string | null>
  names?: string[]
  mappings: string
  sections?: RawSection[]
}

export interface RawSection {
  offset: { line: number; column: number }
  map: RawSourceMap
}

export interface MappingItem {
  generatedLine: number
  generatedColumn: number
  originalLine: number | null
  originalColumn: number | null
  source: string | null
  name: string | null
}

export interface OriginalPosition {
  source: string | null
  line: number | null
  column: number | null
  name: string | null
}

export interface ConsumerMetrics {
  segments: number
  lookups: number
  hits: number
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const BASE64_VALUES = new Int8Array(128).fill(-1)
for (let i = 0; i < BASE64.length; i++) BASE64_VALUES[BASE64.charCodeAt(i)] = i

/** Decode one base64 VLQ value starting at `index`, advancing the cursor. */
export function decodeVlq(input: string, index: number): { value: number; next: number } {
  let result = 0
  let shift = 0
  let cursor = index
  for (;;) {
    if (cursor >= input.length) throw new Error('unexpected end of VLQ sequence')
    const code = input.charCodeAt(cursor++)
    const digit = code < 128 ? BASE64_VALUES[code]! : -1
    if (digit < 0) throw new Error(`invalid base64 VLQ character "${input[cursor - 1]}"`)
    result += (digit & 31) << shift
    if ((digit & 32) === 0) break
    shift += 5
  }
  const negative = (result & 1) === 1
  result >>>= 1
  return { value: negative ? -result : result, next: cursor }
}

interface Segment {
  generatedColumn: number
  sourceIndex: number
  originalLine: number
  originalColumn: number
  nameIndex: number
}

function decodeMappings(mappings: string): Segment[][] {
  const lines: Segment[][] = []
  let sourceIndex = 0
  let originalLine = 0
  let originalColumn = 0
  let nameIndex = 0

  for (const line of mappings.split(';')) {
    const segments: Segment[] = []
    let generatedColumn = 0
    if (line.length > 0) {
      for (const chunk of line.split(',')) {
        if (chunk.length === 0) continue
        let cursor = 0
        let decoded = decodeVlq(chunk, cursor)
        generatedColumn += decoded.value
        cursor = decoded.next
        const segment: Segment = {
          generatedColumn,
          sourceIndex: -1,
          originalLine: 0,
          originalColumn: 0,
          nameIndex: -1,
        }
        if (cursor < chunk.length) {
          decoded = decodeVlq(chunk, cursor)
          sourceIndex += decoded.value
          cursor = decoded.next
          segment.sourceIndex = sourceIndex
          decoded = decodeVlq(chunk, cursor)
          originalLine += decoded.value
          cursor = decoded.next
          decoded = decodeVlq(chunk, cursor)
          originalColumn += decoded.value
          cursor = decoded.next
          segment.originalLine = originalLine
          segment.originalColumn = originalColumn
          if (cursor < chunk.length) {
            decoded = decodeVlq(chunk, cursor)
            nameIndex += decoded.value
            segment.nameIndex = nameIndex
          }
        }
        segments.push(segment)
      }
      segments.sort((a, b) => a.generatedColumn - b.generatedColumn)
    }
    lines.push(segments)
  }
  return lines
}

function resolveSource(sourceRoot: string | undefined, source: string): string {
  if (!sourceRoot) return source
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(source) || source.startsWith('/')) return source
  return sourceRoot.endsWith('/') ? sourceRoot + source : `${sourceRoot}/${source}`
}

/** Decoded, queryable source map. Lines and columns are 1-based on the public API. */
export class SourceMapConsumer {
  readonly sources: string[]
  readonly file: string | undefined
  private readonly lines: Segment[][]
  private readonly names: string[]
  private readonly contents: Map<string, string | null>
  private readonly sections: Array<{ lineOffset: number; columnOffset: number; consumer: SourceMapConsumer }> = []
  readonly metrics: ConsumerMetrics = { segments: 0, lookups: 0, hits: 0 }

  constructor(raw: RawSourceMap) {
    if (raw.version !== 3 && raw.version !== undefined) {
      throw new Error(`unsupported source map version ${raw.version}`)
    }
    this.file = raw.file
    this.names = raw.names ?? []
    if (raw.sections && raw.sections.length > 0) {
      this.sources = []
      this.lines = []
      this.contents = new Map()
      for (const section of raw.sections) {
        const consumer = new SourceMapConsumer(section.map)
        this.sections.push({
          lineOffset: section.offset.line,
          columnOffset: section.offset.column,
          consumer,
        })
        for (const source of consumer.sources) this.sources.push(source)
        this.metrics.segments += consumer.metrics.segments
      }
      return
    }
    const root = raw.sourceRoot
    this.sources = raw.sources.map((source) => resolveSource(root, source))
    this.contents = new Map()
    raw.sources.forEach((source, index) => {
      this.contents.set(this.sources[index]!, raw.sourcesContent?.[index] ?? null)
    })
    this.lines = decodeMappings(raw.mappings ?? '')
    this.metrics.segments = this.lines.reduce((total, line) => total + line.length, 0)
  }

  private lookup(line: number, column: number): OriginalPosition {
    const segments = this.lines[line - 1]
    if (!segments || segments.length === 0) return { source: null, line: null, column: null, name: null }
    let low = 0
    let high = segments.length - 1
    let found: Segment | undefined
    while (low <= high) {
      const middle = (low + high) >> 1
      const segment = segments[middle]!
      if (segment.generatedColumn <= column) {
        found = segment
        low = middle + 1
      } else {
        high = middle - 1
      }
    }
    if (!found || found.sourceIndex < 0) return { source: null, line: null, column: null, name: null }
    return {
      source: this.sources[found.sourceIndex] ?? null,
      line: found.originalLine + 1,
      column: found.originalColumn,
      name: found.nameIndex >= 0 ? (this.names[found.nameIndex] ?? null) : null,
    }
  }

  /** Map a generated position (1-based line, 0-based column) to its origin. */
  originalPositionFor(position: { line: number; column: number }): OriginalPosition {
    this.metrics.lookups++
    if (this.sections.length > 0) {
      for (const section of this.sections) {
        const relativeLine = position.line - section.lineOffset
        if (relativeLine < 1) continue
        const column = relativeLine === 1 ? position.column - section.columnOffset : position.column
        if (column < 0) continue
        const result = section.consumer.originalPositionFor({ line: relativeLine, column })
        if (result.source !== null) {
          this.metrics.hits++
          return result
        }
      }
      return { source: null, line: null, column: null, name: null }
    }
    const result = this.lookup(position.line, position.column)
    if (result.source !== null) this.metrics.hits++
    return result
  }

  /** Original source text, when the map embeds `sourcesContent`. */
  sourceContentFor(source: string): string | null {
    if (this.sections.length > 0) {
      for (const section of this.sections) {
        const content = section.consumer.sourceContentFor(source)
        if (content !== null) return content
      }
      return null
    }
    return this.contents.get(source) ?? null
  }

  eachMapping(callback: (mapping: MappingItem) => void): void {
    if (this.sections.length > 0) {
      for (const section of this.sections) {
        section.consumer.eachMapping((mapping) => {
          callback({
            ...mapping,
            generatedLine: mapping.generatedLine + section.lineOffset,
            generatedColumn:
              mapping.generatedLine === 1 ? mapping.generatedColumn + section.columnOffset : mapping.generatedColumn,
          })
        })
      }
      return
    }
    this.lines.forEach((segments, lineIndex) => {
      for (const segment of segments) {
        callback({
          generatedLine: lineIndex + 1,
          generatedColumn: segment.generatedColumn,
          originalLine: segment.sourceIndex >= 0 ? segment.originalLine + 1 : null,
          originalColumn: segment.sourceIndex >= 0 ? segment.originalColumn : null,
          source: segment.sourceIndex >= 0 ? (this.sources[segment.sourceIndex] ?? null) : null,
          name: segment.nameIndex >= 0 ? (this.names[segment.nameIndex] ?? null) : null,
        })
      }
    })
  }
}

/* --------------------------------------------------------------- retrieval */

export type MapKind = 'inline-base64' | 'inline-uri' | 'file'

export interface SourceMappingUrl {
  url: string
  kind: MapKind
}

const SOURCE_MAPPING_URL = /[#@]\s*sourceMappingURL=([^\s'"]+)/

/** Extract the last `sourceMappingURL` comment from compiled code. */
export function extractSourceMappingURL(code: string): SourceMappingUrl | null {
  let match: RegExpExecArray | null = null
  const pattern = new RegExp(SOURCE_MAPPING_URL.source, 'g')
  for (let current = pattern.exec(code); current; current = pattern.exec(code)) match = current
  if (!match) return null
  const url = match[1]!
  if (url.startsWith('data:')) {
    const kind: MapKind = /;base64,/.test(url) ? 'inline-base64' : 'inline-uri'
    return { url, kind }
  }
  return { url, kind: 'file' }
}

/** Decode a `data:` URI (base64 or percent-encoded) into text. */
export function decodeDataUri(uri: string): string {
  const comma = uri.indexOf(',')
  if (!uri.startsWith('data:') || comma < 0) throw new Error('not a data URI')
  const meta = uri.slice(5, comma)
  const payload = uri.slice(comma + 1)
  if (/;base64/i.test(meta)) {
    const binary = atob(payload)
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  }
  return decodeURIComponent(payload)
}

export interface CacheOptions {
  /** Read a file as UTF-8, returning `null` when missing (default `fs.readFileSync`). */
  readFile?: (path: string) => string | null
  /** Maximum number of parsed maps kept (default `64`). */
  maxEntries?: number
  /** Resolve a relative map URL against the source file directory. */
  resolvePath?: (from: string, to: string) => string
}

export interface CacheMetrics {
  mapsLoaded: number
  mapErrors: number
  hits: number
  misses: number
  evictions: number
}

/** Lazily loads, parses and caches the source map for a file. */
export class SourceMapCache {
  private readonly entries = new Map<string, SourceMapConsumer | null>()
  private readonly options: Required<Pick<CacheOptions, 'maxEntries'>> & CacheOptions
  readonly metrics: CacheMetrics = { mapsLoaded: 0, mapErrors: 0, hits: 0, misses: 0, evictions: 0 }

  constructor(options: CacheOptions = {}) {
    this.options = { maxEntries: 64, ...options }
  }

  private read(path: string): string | null {
    if (this.options.readFile) return this.options.readFile(path)
    try {
      return readFileSync(path, 'utf8')
    } catch {
      return null
    }
  }

  /** Parse a map from raw JSON text. */
  static parse(text: string): SourceMapConsumer {
    return new SourceMapConsumer(JSON.parse(text) as RawSourceMap)
  }

  /** Consumer for a generated file, or `null` when it has no usable map. */
  get(sourcePath: string): SourceMapConsumer | null {
    if (this.entries.has(sourcePath)) {
      this.metrics.hits++
      return this.entries.get(sourcePath) ?? null
    }
    this.metrics.misses++
    let consumer: SourceMapConsumer | null = null
    try {
      const code = this.read(sourcePath)
      if (code === null) {
        this.store(sourcePath, null)
        return null
      }
      const reference = extractSourceMappingURL(code)
      if (!reference) {
        this.store(sourcePath, null)
        return null
      }
      let json: string
      if (reference.kind === 'inline-base64' || reference.kind === 'inline-uri') {
        json = decodeDataUri(reference.url)
      } else {
        const mapPath = this.options.resolvePath
          ? this.options.resolvePath(sourcePath, reference.url)
          : resolveRelative(sourcePath, reference.url)
        const text = this.read(mapPath)
        if (text === null) {
          this.store(sourcePath, null)
          return null
        }
        json = text
      }
      consumer = SourceMapCache.parse(json)
      this.metrics.mapsLoaded++
    } catch {
      this.metrics.mapErrors++
      consumer = null
    }
    this.store(sourcePath, consumer)
    return consumer
  }

  private store(key: string, consumer: SourceMapConsumer | null): void {
    if (this.entries.size >= this.options.maxEntries) {
      const oldest = this.entries.keys().next().value
      if (oldest !== undefined) {
        this.entries.delete(oldest)
        this.metrics.evictions++
      }
    }
    this.entries.set(key, consumer)
  }

  clear(): void {
    this.entries.clear()
  }

  get size(): number {
    return this.entries.size
  }
}

function resolveRelative(from: string, to: string): string {
  if (to.startsWith('/') || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(to)) return to
  const slash = from.lastIndexOf('/')
  if (slash < 0) return to
  return `${from.slice(0, slash + 1)}${to}`
}

/* ------------------------------------------------------------ stack mapping */

export interface StackFrame {
  raw: string
  functionName: string | null
  file: string | null
  line: number | null
  column: number | null
}

const FRAME_PATTERN = /^\s*at\s+(?:(.*?)\s+\()?(?:(.+?):(\d+):(\d+))\)?$/

export function parseStackFrame(line: string): StackFrame | null {
  const match = FRAME_PATTERN.exec(line)
  if (!match) return null
  return {
    raw: line,
    functionName: match[1] ?? null,
    file: match[2] ?? null,
    line: match[3] ? Number(match[3]) : null,
    column: match[4] ? Number(match[4]) : null,
  }
}

export interface MapStackOptions {
  cache?: SourceMapCache
  /** Only map frames inside these roots. */
  include?: (file: string) => boolean
}

/** Rewrite every mappable frame in a V8 stack string. */
export function mapStackTrace(stack: string, options: MapStackOptions = {}): string {
  const cache = options.cache ?? new SourceMapCache()
  return stack
    .split('\n')
    .map((line) => {
      const frame = parseStackFrame(line)
      if (!frame?.file || frame.line === null) return line
      if (options.include && !options.include(frame.file)) return line
      const consumer = cache.get(frame.file)
      if (!consumer) return line
      const original = consumer.originalPositionFor({ line: frame.line, column: frame.column ?? 0 })
      if (!original.source || original.line === null) return line
      const location = `${original.source}:${original.line}:${(original.column ?? 0) + 1}`
      return frame.functionName ? line.replace(`${frame.file}:${frame.line}:${frame.column ?? 0}`, location) : `    at ${location}`
    })
    .join('\n')
}

/* --------------------------------------------------------------- CallSites */

export interface CallSiteLike {
  getFileName(): string | null | undefined
  getLineNumber(): number | null | undefined
  getColumnNumber(): number | null | undefined
  getFunctionName(): string | null | undefined
  isEval?(): boolean
}

export interface MappedCallSite {
  fileName: string | null
  lineNumber: number | null
  columnNumber: number | null
  functionName: string | null
}

/** Map a V8 `CallSite` to original coordinates (used by `install`). */
export function mapCallSite(callSite: CallSiteLike, cache: SourceMapCache): MappedCallSite {
  const fileName = callSite.getFileName() ?? null
  const lineNumber = callSite.getLineNumber() ?? null
  const columnNumber = callSite.getColumnNumber() ?? null
  const functionName = callSite.getFunctionName() ?? null
  if (!fileName || lineNumber === null || callSite.isEval?.()) {
    return { fileName, lineNumber, columnNumber, functionName }
  }
  const consumer = cache.get(fileName)
  if (!consumer) return { fileName, lineNumber, columnNumber, functionName }
  const original = consumer.originalPositionFor({ line: lineNumber, column: (columnNumber ?? 1) - 1 })
  if (!original.source || original.line === null) {
    return { fileName, lineNumber, columnNumber, functionName }
  }
  return {
    fileName: original.source,
    lineNumber: original.line,
    columnNumber: (original.column ?? 0) + 1,
    functionName: original.name ?? functionName,
  }
}

export interface InstallOptions {
  cache?: SourceMapCache
  /** Restore the previous handler with the returned function. */
  prepareStackTrace?: (error: Error, callSites: CallSiteLike[]) => string
}

const previousPrepare = new WeakMap<object, unknown>()

/**
 * Install `Error.prepareStackTrace` so `error.stack` is mapped lazily.
 * Returns a function that restores the previous handler.
 */
export function install(options: InstallOptions = {}): () => void {
  const cache = options.cache ?? new SourceMapCache()
  const target = Error as unknown as Record<string, unknown>
  const previous = target.prepareStackTrace
  previousPrepare.set(Error, previous)

  target.prepareStackTrace = (error: Error, callSites: CallSiteLike[]) => {
    const header = `${error.name}: ${error.message}`
    const frames = callSites.map((callSite) => {
      const mapped = mapCallSite(callSite, cache)
      const fn = mapped.functionName ? `${mapped.functionName} (` : ''
      const close = mapped.functionName ? ')' : ''
      const location =
        mapped.fileName === null
          ? '<anonymous>'
          : `${mapped.fileName}:${mapped.lineNumber ?? 0}:${mapped.columnNumber ?? 0}`
      return `    at ${fn}${location}${close}`
    })
    return [header, ...frames].join('\n')
  }

  return () => {
    target.prepareStackTrace = previousPrepare.get(Error)
  }
}
