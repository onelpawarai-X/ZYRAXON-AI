// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Cross-platform `PATH` lookup: resolves executables with `PATHEXT` support on
 * Windows, executable-bit checks on POSIX, optional caching and all-match mode.
 */

import { accessSync, constants, statSync } from "node:fs"
import { delimiter as pathDelimiter, isAbsolute, join, resolve } from "node:path"
import { homedir } from "node:os"

export interface WhichOptions {
  /** Colon/semicolon separated search path. Defaults to `process.env.PATH`. */
  path?: string
  /** Windows executable extensions. Defaults to `PATHEXT` or `.COM;.EXE;.BAT;.CMD`. */
  pathExt?: string
  /** Return every match instead of the first. */
  all?: boolean
  /** Return `null`/`[]` instead of throwing when nothing is found. */
  nothrow?: boolean
  /** Base directory for relative commands. */
  cwd?: string
  /** Path list separator. Defaults to the platform separator. */
  delimiter?: string
  /** Enable the resolution cache. Default true. */
  cache?: boolean
  /** Cache entry lifetime in milliseconds. Default 5000. */
  cacheTtl?: number
  /** Skip the POSIX executable-bit check (useful for exotic filesystems). */
  checkExecutable?: boolean
}

export class WhichError extends Error {
  readonly code = "ENOENT"
  readonly command: string

  constructor(command: string) {
    super(`not found: ${command}`)
    this.name = "WhichError"
    this.command = command
  }
}

interface CacheEntry {
  value: string | null
  expires: number
}

const cache = new Map<string, CacheEntry>()
let cacheHits = 0
let cacheMisses = 0

export function clearCache(): void {
  cache.clear()
  cacheHits = 0
  cacheMisses = 0
}

export function cacheStats(): { size: number; hits: number; misses: number } {
  return { size: cache.size, hits: cacheHits, misses: cacheMisses }
}

function isWindows(): boolean {
  return process.platform === "win32"
}

function expandHome(input: string): string {
  if (input === "~") return homedir()
  if (input.startsWith("~/") || input.startsWith("~\\")) return join(homedir(), input.slice(2))
  return input
}

function executableExtensions(options: WhichOptions): string[] {
  if (!isWindows()) return [""]
  const raw = options.pathExt ?? process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD"
  const exts = raw
    .split(";")
    .map((ext) => ext.trim())
    .filter(Boolean)
    .map((ext) => (ext.startsWith(".") ? ext : `.${ext}`))
  return ["", ...exts]
}

function isExecutableFile(file: string, options: WhichOptions): boolean {
  try {
    if (!statSync(file).isFile()) return false
  } catch {
    return false
  }
  if (isWindows() || options.checkExecutable === false) return true
  try {
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function searchDirectories(options: WhichOptions): string[] {
  const raw = options.path ?? process.env.PATH ?? ""
  const delimiter = options.delimiter ?? pathDelimiter
  return raw
    .split(delimiter)
    .filter((dir) => dir.length > 0)
    .map(expandHome)
}

function lookup(command: string, options: WhichOptions, collect: string[]): void {
  if (!command) return
  const cwd = options.cwd ?? process.cwd()
  const hasSeparator = command.includes("/") || command.includes("\\")
  const extensions = executableExtensions(options)

  if (hasSeparator || isAbsolute(command)) {
    const base = isAbsolute(command) ? command : resolve(cwd, command)
    for (const ext of extensions) {
      const candidate = `${base}${ext}`
      if (isExecutableFile(candidate, options)) {
        collect.push(candidate)
        if (!options.all) return
      }
    }
    return
  }

  for (const dir of searchDirectories(options)) {
    const base = join(dir, command)
    for (const ext of extensions) {
      const candidate = `${base}${ext}`
      if (isExecutableFile(candidate, options)) {
        collect.push(candidate)
        if (!options.all) return
        break
      }
    }
  }
}

function cacheKey(command: string, options: WhichOptions): string {
  return [
    command,
    options.path ?? process.env.PATH ?? "",
    options.pathExt ?? process.env.PATHEXT ?? "",
    options.cwd ?? process.cwd(),
    options.all ? "all" : "first",
    options.checkExecutable === false ? "nocheck" : "check",
  ].join("\u0000")
}

function fromCache(command: string, options: WhichOptions): string[] | null {
  if (options.cache === false) return null
  const key = cacheKey(command, options)
  const entry = cache.get(key)
  if (!entry) {
    cacheMisses++
    return null
  }
  if (entry.expires < Date.now()) {
    cache.delete(key)
    cacheMisses++
    return null
  }
  cacheHits++
  return entry.value === null ? [] : entry.value.split("\u0000")
}

function toCache(command: string, options: WhichOptions, matches: string[]): void {
  if (options.cache === false) return
  const ttl = options.cacheTtl ?? 5000
  cache.set(cacheKey(command, options), { value: matches.length ? matches.join("\u0000") : null, expires: Date.now() + ttl })
}

function resolveAllSync(command: string, options: WhichOptions): string[] {
  const cached = fromCache(command, options)
  if (cached) return cached
  const matches: string[] = []
  lookup(command, options, matches)
  toCache(command, options, matches)
  return matches
}

/** Synchronously resolves a command to its absolute path (or `null`). */
export function whichSync(command: string, options: WhichOptions = {}): string | null {
  if (options.all) {
    const matches = resolveAllSync(command, options)
    return matches[0] ?? null
  }
  const match = resolveAllSync(command, options)[0] ?? null
  if (match === null && !options.nothrow) throw new WhichError(command)
  return match
}

/** Synchronously resolves every match for a command. */
export function whichAllSync(command: string, options: WhichOptions = {}): string[] {
  const matches = resolveAllSync(command, { ...options, all: true })
  if (!matches.length && !options.nothrow) throw new WhichError(command)
  return matches
}

/** Asynchronously resolves a command to its absolute path (or `null`). */
export function which(command: string, options: WhichOptions = {}): Promise<string | null> {
  try {
    return Promise.resolve(whichSync(command, options))
  } catch (error) {
    return Promise.reject(error)
  }
}

/** Asynchronously resolves every match for a command. */
export function whichAll(command: string, options: WhichOptions = {}): Promise<string[]> {
  try {
    return Promise.resolve(whichAllSync(command, options))
  } catch (error) {
    return Promise.reject(error)
  }
}

export interface Which {
  (command: string, options?: WhichOptions): Promise<string | null>
  sync: typeof whichSync
  all: typeof whichAll
  allSync: typeof whichAllSync
  clearCache: typeof clearCache
  cacheStats: typeof cacheStats
  WhichError: typeof WhichError
}

const whichFn = which as Which
whichFn.sync = whichSync
whichFn.all = whichAll
whichFn.allSync = whichAllSync
whichFn.clearCache = clearCache
whichFn.cacheStats = cacheStats
whichFn.WhichError = WhichError

export default whichFn
