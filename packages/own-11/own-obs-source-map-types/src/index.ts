// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Types for `source-map-support` consumers.
 *
 * The original `@types/source-map-support` package is type-only; this package
 * ships the same shapes plus runtime guards so callers can validate options and
 * retrieve-results coming from user configuration or plugin manifests.
 */

export interface RawSourceMap {
  version: number | string
  file?: string
  sourceRoot?: string
  sources: string[]
  sourcesContent?: Array<string | null>
  names?: string[]
  mappings: string
  sections?: Array<{ offset: { line: number; column: number }; map: RawSourceMap }>
}

export interface SourceMapRetrieverResult {
  url: string
  map: string
}

export type RetrieveSourceMap = (source: string) => SourceMapRetrieverResult | null

export interface CallSite {
  getThis(): unknown
  getTypeName(): string | null
  getFunction(): Function | undefined
  getFunctionName(): string | null
  getMethodName(): string | null
  getFileName(): string | null
  getLineNumber(): number | null
  getColumnNumber(): number | null
  getEvalOrigin(): string | undefined
  isToplevel(): boolean
  isEval(): boolean
  isNative(): boolean
  isConstructor(): boolean
  isAsync(): boolean
  isPromiseAll(): boolean
  getPromiseIndex(): number | null
}

export interface SourceMapSupportOptions {
  /** Custom map lookup, e.g. for maps served over HTTP. */
  retrieveSourceMap?: RetrieveSourceMap
  /** Install an `uncaughtException` handler that prints mapped traces. */
  handleUncaughtExceptions?: boolean
  /** `'node'` maps V8 frames, `'browser'` maps Firefox frames. */
  environment?: 'node' | 'browser' | 'auto'
  /** Custom stack formatter, receives `(error, frames)`. */
  prepareStackTrace?: (error: Error, frames: CallSite[]) => string
  /** Only map frames whose file name matches. */
  filter?: (path: string) => boolean
}

export interface SourceMapSupportApi {
  (options?: SourceMapSupportOptions): void
  install(options?: SourceMapSupportOptions): void
  resetRetrieveHandlers(): void
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Validate a raw source map payload (shape only, mappings are not decoded). */
export function isRawSourceMap(value: unknown): value is RawSourceMap {
  if (!isRecord(value)) return false
  if (typeof value.version !== 'number' && typeof value.version !== 'string') return false
  if (typeof value.mappings !== 'string') return false
  const sections = value.sections
  if (sections !== undefined) {
    if (!Array.isArray(sections)) return false
    return sections.every((section) => {
      if (!isRecord(section) || !isRecord(section.offset)) return false
      return typeof section.offset.line === 'number' && isRawSourceMap(section.map)
    })
  }
  if (!Array.isArray(value.sources)) return false
  return value.sources.every((source) => typeof source === 'string')
}

/** Validate a `retrieveSourceMap` return value. */
export function isSourceMapRetrieverResult(value: unknown): value is SourceMapRetrieverResult {
  return isRecord(value) && typeof value.url === 'string' && typeof value.map === 'string'
}

/** Parse a retrieve result, returning `null` for anything malformed. */
export function normalizeRetrieverResult(value: unknown): SourceMapRetrieverResult | null {
  if (isSourceMapRetrieverResult(value)) return { url: value.url, map: value.map }
  if (typeof value === 'string') return { url: '', map: value }
  return null
}

/** Narrow `unknown` options coming from plugin config into a typed object. */
export function normalizeOptions(value: unknown): SourceMapSupportOptions {
  if (!isRecord(value)) return {}
  const options: SourceMapSupportOptions = {}
  if (typeof value.retrieveSourceMap === 'function') {
    options.retrieveSourceMap = value.retrieveSourceMap as RetrieveSourceMap
  }
  if (typeof value.handleUncaughtExceptions === 'boolean') {
    options.handleUncaughtExceptions = value.handleUncaughtExceptions
  }
  if (value.environment === 'node' || value.environment === 'browser' || value.environment === 'auto') {
    options.environment = value.environment
  }
  if (typeof value.filter === 'function') options.filter = value.filter as (path: string) => boolean
  return options
}
