// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Filesystem globbing: async, sync and streaming walks with ignore patterns,
 * dotfile handling, symlink following, depth limits and cancellation.
 */

import { lstatSync, readdirSync, realpathSync, statSync } from "node:fs"
import { lstat, readdir, realpath, stat } from "node:fs/promises"
import type { Dirent, Stats } from "node:fs"
import { join, resolve, sep } from "node:path"
import { Minimatch, escape as escapeGlob, unescape as unescapeGlob, hasMagic as patternHasMagic } from "@zyraxon-ai/own-minimatch"

export interface GlobOptions {
  cwd?: string
  ignore?: string | string[]
  dot?: boolean
  nodir?: boolean
  follow?: boolean
  absolute?: boolean
  mark?: boolean
  maxDepth?: number
  signal?: AbortSignal
  stat?: boolean
  withFileTypes?: boolean
  nocase?: boolean
  matchBase?: boolean
  windowsPathsNoEscape?: boolean
  nounique?: boolean
  nosort?: boolean
  concurrency?: number
}

export class GlobError extends Error {
  readonly code: string

  constructor(message: string, code = "EGLOB") {
    super(message)
    this.name = "GlobError"
    this.code = code
  }
}

export class GlobAbortError extends Error {
  readonly code = "ABORT_ERR"

  constructor() {
    super("glob was aborted")
    this.name = "AbortError"
  }
}

/** Result object returned when `withFileTypes` or `stat` is enabled. */
export class GlobEntry {
  constructor(
    readonly path: string,
    readonly stats: Stats,
    private readonly base?: string,
  ) {}

  fullpath(): string {
    return this.path
  }

  relative(): string {
    if (!this.base) return this.path
    return this.path.startsWith(`${this.base}/`) ? this.path.slice(this.base.length + 1) : this.path
  }

  isFile(): boolean {
    return this.stats.isFile()
  }

  isDirectory(): boolean {
    return this.stats.isDirectory()
  }

  isSymbolicLink(): boolean {
    return this.stats.isSymbolicLink()
  }

  toString(): string {
    return this.path
  }
}

export type GlobResult = string | GlobEntry

function toPosix(value: string): string {
  return sep === "/" ? value : value.split(sep).join("/")
}

interface Compiled {
  matcher: Minimatch
  partial: Minimatch
  ignore: Minimatch[]
  cwd: string
  pattern: string
  maxDepth: number
  wantEntries: boolean
}

function compile(pattern: string, options: GlobOptions): Compiled {
  if (typeof pattern !== "string" || pattern === "") throw new GlobError("pattern must be a non-empty string")
  const cwd = resolve(options.cwd ?? process.cwd())
  const ignorePatterns = options.ignore === undefined ? [] : Array.isArray(options.ignore) ? options.ignore : [options.ignore]
  const common = {
    dot: options.dot,
    nocase: options.nocase,
    matchBase: options.matchBase,
    windowsPathsNoEscape: options.windowsPathsNoEscape,
  }
  return {
    matcher: new Minimatch(pattern, common),
    partial: new Minimatch(pattern, { ...common, partial: true }),
    ignore: ignorePatterns.map((value) => new Minimatch(value, { ...common, dot: true })),
    cwd,
    pattern,
    maxDepth: options.maxDepth ?? Infinity,
    wantEntries: Boolean(options.withFileTypes || options.stat),
  }
}

function ignored(compiled: Compiled, relative: string, isDir: boolean): boolean {
  if (!compiled.ignore.length) return false
  const segments = relative.split("/")
  let prefix = ""
  for (const segment of segments) {
    prefix = prefix ? `${prefix}/${segment}` : segment
    for (const matcher of compiled.ignore) {
      if (matcher.match(prefix) || (isDir && matcher.match(`${prefix}/`))) return true
    }
  }
  return false
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new GlobAbortError()
}

function finalize(
  compiled: Compiled,
  options: GlobOptions,
  relative: string,
  isDir: boolean,
  stats: Stats | null,
): GlobResult | null {
  if (options.nodir && isDir) return null
  let output = options.absolute ? join(compiled.cwd, relative) : relative
  if (options.mark && isDir && !output.endsWith("/")) output += "/"
  if (compiled.wantEntries) {
    if (!stats) return null
    return new GlobEntry(toPosix(output), stats, toPosix(compiled.cwd))
  }
  return toPosix(output)
}

async function walkAsync(compiled: Compiled, options: GlobOptions): Promise<GlobResult[]> {
  const results: GlobResult[] = []
  const seen = new Set<string>()
  const signal = options.signal

  const add = (value: GlobResult | null): void => {
    if (value === null) return
    const key = typeof value === "string" ? value : value.path
    if (!options.nounique) {
      if (seen.has(key)) return
      seen.add(key)
    }
    results.push(value)
  }

  const descend = async (relativeDir: string, depth: number): Promise<void> => {
    checkAbort(signal)
    const absoluteDir = relativeDir ? join(compiled.cwd, relativeDir) : compiled.cwd
    let entries: Dirent[]
    try {
      entries = await readdir(absoluteDir, { withFileTypes: true, encoding: "utf8" })
    } catch {
      return
    }
    const tasks: Array<Promise<void>> = []
    for (const entry of entries) {
      checkAbort(signal)
      const name = entry.name
      if (!options.dot && name.startsWith(".")) continue
      const relative = relativeDir ? `${relativeDir}/${name}` : name
      const entryPath = join(absoluteDir, name)
      let stats: Stats | null = null
      let isDir = entry.isDirectory()
      let isSymlink = entry.isSymbolicLink()
      if (isSymlink && options.follow) {
        try {
          stats = await lstat(entryPath)
          isDir = (await statSafe(entryPath))?.isDirectory() ?? false
        } catch {
          continue
        }
      }
      if (ignored(compiled, relative, isDir)) continue
      if (compiled.matcher.match(relative)) {
        const finalStats = compiled.wantEntries ? stats ?? (await lstatSafe(entryPath)) : stats
        add(finalize(compiled, options, relative, isDir, finalStats))
      }
      if (isDir && depth < compiled.maxDepth) {
        if (!options.follow && isSymlink) continue
        if (isSymlink && options.follow) {
          const real = await realpathSafe(entryPath)
          if (real && seen.has(`dir:${real}`)) continue
          if (real) seen.add(`dir:${real}`)
        }
        if (!compiled.partial.match(relative) && !compiled.pattern.includes("**")) continue
        tasks.push(descend(relative, depth + 1))
      }
    }
    await Promise.all(tasks)
  }

  await descend("", 0)
  if (!options.nosort) results.sort(compareResults)
  return results
}

async function statSafe(path: string): Promise<Stats | null> {
  try {
    return await stat(path)
  } catch {
    return null
  }
}

async function lstatSafe(path: string): Promise<Stats | null> {
  try {
    return await lstat(path)
  } catch {
    return null
  }
}

async function realpathSafe(path: string): Promise<string | null> {
  try {
    return await realpath(path)
  } catch {
    return null
  }
}

function compareResults(a: GlobResult, b: GlobResult): number {
  const left = typeof a === "string" ? a : a.path
  const right = typeof b === "string" ? b : b.path
  return left < right ? -1 : left > right ? 1 : 0
}

function walkSync(compiled: Compiled, options: GlobOptions): GlobResult[] {
  const results: GlobResult[] = []
  const seen = new Set<string>()

  const add = (value: GlobResult | null): void => {
    if (value === null) return
    const key = typeof value === "string" ? value : value.path
    if (!options.nounique) {
      if (seen.has(key)) return
      seen.add(key)
    }
    results.push(value)
  }

  const descend = (relativeDir: string, depth: number): void => {
    checkAbort(options.signal)
    const absoluteDir = relativeDir ? join(compiled.cwd, relativeDir) : compiled.cwd
    let entries: Dirent[]
    try {
      entries = readdirSync(absoluteDir, { withFileTypes: true, encoding: "utf8" })
    } catch {
      return
    }
    for (const entry of entries) {
      checkAbort(options.signal)
      const name = entry.name
      if (!options.dot && name.startsWith(".")) continue
      const relative = relativeDir ? `${relativeDir}/${name}` : name
      const entryPath = join(absoluteDir, name)
      let isDir = entry.isDirectory()
      const isSymlink = entry.isSymbolicLink()
      let stats: Stats | null = null
      if (isSymlink && options.follow) {
        try {
          stats = lstatSync(entryPath)
          isDir = statSync(entryPath).isDirectory()
        } catch {
          continue
        }
      }
      if (ignored(compiled, relative, isDir)) continue
      if (compiled.matcher.match(relative)) {
        const finalStats = compiled.wantEntries ? stats ?? safeLstatSync(entryPath) : stats
        add(finalize(compiled, options, relative, isDir, finalStats))
      }
      if (isDir && depth < compiled.maxDepth) {
        if (!options.follow && isSymlink) continue
        if (isSymlink && options.follow) {
          try {
            const real = realpathSync(entryPath)
            if (seen.has(`dir:${real}`)) continue
            seen.add(`dir:${real}`)
          } catch {
            continue
          }
        }
        if (!compiled.partial.match(relative) && !compiled.pattern.includes("**")) continue
        descend(relative, depth + 1)
      }
    }
  }

  descend("", 0)
  if (!options.nosort) results.sort(compareResults)
  return results
}

function safeLstatSync(path: string): Stats | null {
  try {
    return lstatSync(path)
  } catch {
    return null
  }
}

/** Globbing entry point mirroring the original `Glob` class. */
export class Glob {
  readonly pattern: string
  readonly options: GlobOptions
  private readonly compiled: Compiled

  constructor(pattern: string, options: GlobOptions = {}) {
    this.pattern = pattern
    this.options = options
    this.compiled = compile(pattern, options)
  }

  async walk(): Promise<GlobResult[]> {
    return walkAsync(this.compiled, this.options)
  }

  walkSync(): GlobResult[] {
    return walkSync(this.compiled, this.options)
  }

  async *stream(): AsyncGenerator<GlobResult> {
    for (const result of await this.walk()) yield result
  }

  hasMagic(): boolean {
    return patternHasMagic(this.pattern, this.options)
  }
}

export async function glob(pattern: string, options: GlobOptions = {}): Promise<GlobResult[]> {
  return new Glob(pattern, options).walk()
}

export function globSync(pattern: string, options: GlobOptions = {}): GlobResult[] {
  return new Glob(pattern, options).walkSync()
}

export async function* globStream(pattern: string, options: GlobOptions = {}): AsyncGenerator<GlobResult> {
  for (const result of await glob(pattern, options)) yield result
}

export const globIterate = globStream

export function hasMagic(pattern: string, options: GlobOptions = {}): boolean {
  return patternHasMagic(pattern, options)
}

export const escape = escapeGlob
export const unescape = unescapeGlob

export interface GlobApi {
  (pattern: string, options?: GlobOptions): Promise<GlobResult[]>
  sync: typeof globSync
  stream: typeof globStream
  iterate: typeof globIterate
  hasMagic: typeof hasMagic
  escape: typeof escape
  unescape: typeof unescape
  Glob: typeof Glob
}

const globFn = glob as GlobApi
globFn.sync = globSync
globFn.stream = globStream
globFn.iterate = globIterate
globFn.hasMagic = hasMagic
globFn.escape = escape
globFn.unescape = unescape
globFn.Glob = Glob

export default globFn
