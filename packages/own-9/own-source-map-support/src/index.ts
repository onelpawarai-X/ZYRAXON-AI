// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Stack trace remapping.
 *
 * `mapStackTrace` rewrites every `at fn (file:line:column)` frame that has a
 * matching source map. `install` hooks `Error.prepareStackTrace` so runtime
 * exceptions are translated automatically; `uninstall` restores the previous
 * handler.
 */
import { readFileSync, existsSync } from 'node:fs'
import { dirname, resolve as resolvePath } from 'node:path'
import { SourceMapConsumer, type RawSourceMap } from './consumer.ts'

export interface RetrieveSourceMapResult {
  url: string
  map: RawSourceMap
}

export type RetrieveSourceMap = (file: string) => RetrieveSourceMapResult | null | undefined

export interface SupportOptions {
  /** Loads a source map for a file (default: reads `file.map` / inline comment). */
  retrieveSourceMap?: RetrieveSourceMap
  /** Cache consumers per file (default `true`). */
  cache?: boolean
  /** Keep unmapped frames as-is (default `true`). */
  keepUnmapped?: boolean
}

const FRAME_PATTERN = /(?:at\s+)(?:(.+?)\s+\()?(?:(.+?):(\d+):(\d+))\)?/

export interface ParsedFrame {
  raw: string
  functionName?: string
  file?: string
  line?: number
  column?: number
}

export function parseFrame(line: string): ParsedFrame | undefined {
  const match = FRAME_PATTERN.exec(line)
  if (!match) return undefined
  const [, functionName, file, lineNumber, column] = match
  if (!file || !lineNumber) return undefined
  return {
    raw: line,
    functionName: functionName?.trim(),
    file: file.trim(),
    line: Number(lineNumber),
    column: column === undefined ? 0 : Number(column),
  }
}

/** Read an inline `//# sourceMappingURL=data:application/json;base64,...` comment. */
export function inlineSourceMap(source: string): RawSourceMap | undefined {
  const match = /\/\/[#@]\s*sourceMappingURL=data:application\/json;base64,([A-Za-z0-9+/=]+)/.exec(source)
  if (!match) return undefined
  try {
    return JSON.parse(Buffer.from(match[1]!, 'base64').toString('utf8')) as RawSourceMap
  } catch {
    return undefined
  }
}

/** Default retriever: sidecar `.map` file, then an inline comment. */
export const defaultRetrieveSourceMap: RetrieveSourceMap = (file) => {
  const path = file.replace(/^file:\/\//, '')
  if (!existsSync(path)) return undefined
  const source = readFileSync(path, 'utf8')
  const inline = inlineSourceMap(source)
  if (inline) return { url: path, map: inline }
  const sidecar = `${path}.map`
  if (existsSync(sidecar)) {
    try {
      return { url: sidecar, map: JSON.parse(readFileSync(sidecar, 'utf8')) as RawSourceMap }
    } catch {
      return undefined
    }
  }
  const comment = /\/\/[#@]\s*sourceMappingURL=(\S+)/.exec(source)
  if (comment) {
    const target = resolvePath(dirname(path), comment[1]!)
    if (existsSync(target)) {
      try {
        return { url: target, map: JSON.parse(readFileSync(target, 'utf8')) as RawSourceMap }
      } catch {
        return undefined
      }
    }
  }
  return undefined
}

export class StackMapper {
  private readonly options: SupportOptions
  private readonly cache = new Map<string, SourceMapConsumer | null>()
  readonly metrics = { frames: 0, mapped: 0, misses: 0 }

  constructor(options: SupportOptions = {}) {
    this.options = options
  }

  private consumerFor(file: string): SourceMapConsumer | undefined {
    if (this.options.cache ?? true) {
      const cached = this.cache.get(file)
      if (cached !== undefined) return cached ?? undefined
    }
    const retrieve = this.options.retrieveSourceMap ?? defaultRetrieveSourceMap
    let consumer: SourceMapConsumer | undefined
    try {
      const result = retrieve(file)
      if (result) consumer = new SourceMapConsumer(result.map)
    } catch {
      consumer = undefined
    }
    if (this.options.cache ?? true) this.cache.set(file, consumer ?? null)
    return consumer
  }

  /** Remap one stack frame line. */
  mapLine(line: string): string {
    const frame = parseFrame(line)
    if (!frame?.file || frame.line === undefined) return line
    this.metrics.frames++
    const consumer = this.consumerFor(frame.file)
    if (!consumer) {
      this.metrics.misses++
      return line
    }
    const original = consumer.originalPositionFor({ line: frame.line, column: frame.column ?? 0 })
    if (!original.source || original.line === undefined) {
      this.metrics.misses++
      return line
    }
    this.metrics.mapped++
    const location = `${original.source}:${original.line}:${original.column ?? 0}`
    return frame.functionName ? `    at ${frame.functionName} (${location})` : `    at ${location}`
  }

  /** Remap an entire stack string. */
  map(stack: string): string {
    return stack
      .split('\n')
      .map((line) => (line.trimStart().startsWith('at ') ? this.mapLine(line) : line))
      .join('\n')
  }

  clearCache(): void {
    this.cache.clear()
  }
}

export function mapStackTrace(stack: string, options: SupportOptions = {}): string {
  return new StackMapper(options).map(stack)
}

type PrepareStackTrace = (error: Error, frames: NodeJS.CallSite[]) => unknown

let previousPrepare: PrepareStackTrace | undefined
let installedMapper: StackMapper | undefined

/** Install the global hook; returns the mapper so callers can read metrics. */
export function install(options: SupportOptions = {}): StackMapper {
  const mapper = new StackMapper(options)
  if (installedMapper) return installedMapper
  previousPrepare = Error.prepareStackTrace as PrepareStackTrace | undefined
  Error.prepareStackTrace = (error, frames) => {
    const header = `${error.name}: ${error.message}`
    const lines = frames.map((frame) => {
      const file = frame.getFileName() ?? frame.getScriptNameOrSourceURL() ?? '<anonymous>'
      const line = frame.getLineNumber() ?? 0
      const column = frame.getColumnNumber() ?? 0
      const fn = frame.getFunctionName() ?? frame.getMethodName()
      const raw = fn ? `    at ${fn} (${file}:${line}:${column})` : `    at ${file}:${line}:${column}`
      return mapper.mapLine(raw)
    })
    return [header, ...lines].join('\n')
  }
  installedMapper = mapper
  return mapper
}

export function uninstall(): void {
  if (!installedMapper) return
  Error.prepareStackTrace = previousPrepare as never
  previousPrepare = undefined
  installedMapper = undefined
}

export function isInstalled(): boolean {
  return installedMapper !== undefined
}

export { SourceMapConsumer, decodeMappings, decodeVlq } from './consumer.ts'
export type { MappingSegment, OriginalPosition, RawSourceMap } from './consumer.ts'
