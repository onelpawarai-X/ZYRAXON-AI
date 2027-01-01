// Copyright (c) 2027 onelpawarai. All rights reserved.

import { existsSync, realpathSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join, normalize, relative, resolve, sep } from "node:path"
import { BrowserError } from "@zyraxon-ai/own-browser-core"

export interface PathGuardOptions {
  allowedDirectories: string[]
  readOnly?: boolean
  maxFileBytes?: number
}

/**
 * Resolves paths inside an allow-list, defeating traversal (`..`), symlink
 * escapes and case-folding tricks on case-insensitive volumes.
 */
export class PathGuard {
  readonly allowedDirectories: string[]
  readonly readOnly: boolean
  readonly maxFileBytes: number
  readonly violations: Array<{ path: string; reason: string }> = []

  constructor(options: PathGuardOptions) {
    if (options.allowedDirectories.length === 0) throw new BrowserError("at least one allowed directory is required", { code: "sandbox" })
    this.allowedDirectories = options.allowedDirectories.map((directory) => this.#canonicalize(directory))
    this.readOnly = options.readOnly ?? false
    this.maxFileBytes = options.maxFileBytes ?? 10 * 1024 * 1024
  }

  #canonicalize(path: string): string {
    const absolute = isAbsolute(path) ? path : resolve(homedir(), path)
    try {
      return realpathSync(absolute)
    } catch {
      return normalize(absolute)
    }
  }

  #record(path: string, reason: string): BrowserError {
    this.violations.push({ path, reason })
    return new BrowserError(`path ${path} rejected: ${reason}`, { code: "sandbox", retryable: false, details: { path, reason } })
  }

  /** Resolves the nearest existing ancestor so not-yet-created files can be checked. */
  #realpathFor(path: string): string {
    let current = path
    for (;;) {
      if (existsSync(current)) {
        const real = realpathSync(current)
        return current === path ? real : join(real, relative(current, path))
      }
      const parent = resolve(current, "..")
      if (parent === current) return path
      current = parent
    }
  }

  resolve(path: string, options: { forWrite?: boolean } = {}): string {
    if (typeof path !== "string" || path.trim() === "") throw new BrowserError("path must be a non-empty string", { code: "sandbox" })
    if (path.includes("\0")) throw this.#record(path, "contains a NUL byte")
    const absolute = isAbsolute(path) ? normalize(path) : resolve(this.allowedDirectories[0]!, path)
    const real = this.#realpathFor(absolute)
    const allowed = this.allowedDirectories.some((directory) => real === directory || real.startsWith(directory + sep))
    if (!allowed) throw this.#record(path, `outside allowed directories (${this.allowedDirectories.join(", ")})`)
    if (options.forWrite && this.readOnly) throw this.#record(path, "write blocked: server is read-only")
    return real
  }

  resolveWrite(path: string): string {
    return this.resolve(path, { forWrite: true })
  }

  isInside(path: string): boolean {
    try {
      this.resolve(path)
      return true
    } catch {
      return false
    }
  }
}
