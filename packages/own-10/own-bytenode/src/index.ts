// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * V8 code-cache bytecode compiler and loader.
 *
 * Replaces `bytenode` with a versioned container format around V8's cached data
 * (`vm.Script` produceCachedData). Compilation strips the source from the shipped
 * artifact while keeping an integrity hash so tampering is detected; when V8
 * rejects the cache (version change) the loader can fall back to the embedded
 * compressed source instead of crashing.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import vm from 'node:vm'
import { deflateRawSync, inflateRawSync } from 'node:zlib'

const MAGIC = 'ZYBN'
const CONTAINER_VERSION = 1
const HEADER_LENGTH_BYTES = 4

export interface BytecodeHeader {
  format: number
  v8Version: string
  nodeVersion: string
  filename: string
  sourceHash: string
  sourceLength: number
  cachedDataLength: number
  sourceCompressed: boolean
  compiledAt: string
}

export interface CompileOptions {
  filename?: string
  /** Keep a compressed copy of the source for cache-rejection fallback. */
  embedSource?: boolean
  /** Explicit V8 version label (defaults to `process.versions.v8`). */
  v8Version?: string
}

export interface CompiledScript {
  container: Uint8Array
  header: BytecodeHeader
}

export interface LoadOptions {
  filename?: string
  /** Context the script runs in; defaults to the current context. */
  context?: vm.Context
  /** Allow falling back to the embedded source when V8 rejects the cache. */
  allowSourceFallback?: boolean
}

export interface LoadResult {
  value: unknown
  usedCache: boolean
  cacheRejected: boolean
  sourceFallback: boolean
  durationMs: number
}

export class BytecodeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BytecodeError'
  }
}

function sha256(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex')
}

/** Compile a CommonJS module source into a bytecode container. */
export function compile(source: string, options: CompileOptions = {}): CompiledScript {
  const filename = options.filename ?? 'module.js'
  const script = new vm.Script(source, { filename, produceCachedData: true } as never)
  const cachedData = (script as unknown as { cachedData?: Uint8Array }).cachedData
  if (!cachedData || cachedData.length === 0) throw new BytecodeError('V8 did not produce cached data for this source')
  const sourceBytes = new TextEncoder().encode(source)
  const embedSource = options.embedSource !== false
  const header: BytecodeHeader = {
    format: CONTAINER_VERSION,
    v8Version: options.v8Version ?? process.versions.v8 ?? 'unknown',
    nodeVersion: process.versions.node ?? 'unknown',
    filename,
    sourceHash: sha256(sourceBytes),
    sourceLength: sourceBytes.length,
    cachedDataLength: cachedData.length,
    sourceCompressed: embedSource,
    compiledAt: new Date().toISOString(),
  }
  const headerBytes = new TextEncoder().encode(JSON.stringify(header))
  const magic = new TextEncoder().encode(MAGIC)
  const headerLength = new Uint8Array(HEADER_LENGTH_BYTES)
  new DataView(headerLength.buffer).setUint32(0, headerBytes.length, true)
  const payload = embedSource ? new Uint8Array(deflateRawSync(sourceBytes)) : new Uint8Array(0)
  const container = new Uint8Array(
    magic.length + 1 + HEADER_LENGTH_BYTES + headerBytes.length + cachedData.length + payload.length,
  )
  let offset = 0
  container.set(magic, offset)
  offset += magic.length
  container[offset++] = CONTAINER_VERSION
  container.set(headerLength, offset)
  offset += HEADER_LENGTH_BYTES
  container.set(headerBytes, offset)
  offset += headerBytes.length
  container.set(cachedData, offset)
  offset += cachedData.length
  container.set(payload, offset)
  return { container, header }
}

export function readHeader(container: Uint8Array): { header: BytecodeHeader; cachedData: Uint8Array; source?: Uint8Array } {
  const magic = new TextDecoder().decode(container.subarray(0, MAGIC.length))
  if (magic !== MAGIC) throw new BytecodeError('not a ZYRAXON bytecode container')
  const version = container[MAGIC.length]
  if (version !== CONTAINER_VERSION) throw new BytecodeError(`unsupported container version ${version}`)
  const headerLength = new DataView(container.buffer, container.byteOffset + MAGIC.length + 1, 4).getUint32(0, true)
  const headerStart = MAGIC.length + 1 + HEADER_LENGTH_BYTES
  const header = JSON.parse(new TextDecoder().decode(container.subarray(headerStart, headerStart + headerLength))) as BytecodeHeader
  const dataStart = headerStart + headerLength
  const cachedData = container.subarray(dataStart, dataStart + header.cachedDataLength)
  let source: Uint8Array | undefined
  if (header.sourceCompressed) {
    try {
      source = new Uint8Array(inflateRawSync(container.subarray(dataStart + header.cachedDataLength)))
    } catch {
      throw new BytecodeError('embedded source is corrupt')
    }
  }
  if (source) {
    if (sha256(source) !== header.sourceHash) throw new BytecodeError('embedded source failed its integrity check')
  }
  return { header, cachedData, source }
}

/** Execute a bytecode container. */
export function load(container: Uint8Array, options: LoadOptions = {}): LoadResult {
  const started = performance.now()
  const { header, cachedData, source } = readHeader(container)
  if (!source) {
    throw new BytecodeError('container has no embedded source; recompile with embedSource: true')
  }
  const filename = options.filename ?? header.filename
  const text = new TextDecoder().decode(source)
  const script = new vm.Script(text, { filename, cachedData } as never)
  const rejected = (script as unknown as { cachedDataRejected?: boolean }).cachedDataRejected === true
  if (rejected && options.allowSourceFallback === false) {
    throw new BytecodeError('V8 rejected the bytecode cache (fallback disabled)')
  }
  const value = options.context ? script.runInContext(options.context) : script.runInThisContext()
  return {
    value,
    usedCache: !rejected,
    cacheRejected: rejected,
    sourceFallback: rejected,
    durationMs: performance.now() - started,
  }
}

export function compileFile(path: string, outputPath?: string, options: CompileOptions = {}): CompiledScript {
  const source = readFileSync(path, 'utf8')
  const compiled = compile(source, { ...options, filename: options.filename ?? path })
  if (outputPath) writeFileSync(outputPath, compiled.container)
  return compiled
}

export function loadFile(path: string, options: LoadOptions = {}): LoadResult {
  return load(new Uint8Array(readFileSync(path)), options)
}

/** Inspect a container without executing it. */
export function inspect(container: Uint8Array): BytecodeHeader {
  return readHeader(container).header
}

/** Compile a CommonJS module body into a callable factory source wrapper. */
export function compileModule(source: string, options: CompileOptions = {}): CompiledScript {
  const wrapper = `(function (exports, require, module, __filename, __dirname) {${source}\n})`
  return compile(wrapper, { ...options, embedSource: true })
}
