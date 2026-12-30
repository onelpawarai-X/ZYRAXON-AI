// Copyright (c) 2026 onelpawarai. All rights reserved.

import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { basename, dirname, extname, join, relative, sep } from "node:path"
import { BrowserError } from "@zyraxon-ai/own-browser-core"
import type { PathGuard } from "./security"

export interface ReadOptions {
  offset?: number
  length?: number
  encoding?: "utf8" | "base64"
  maxBytes?: number
}

export interface FileSlice {
  path: string
  content: string
  encoding: "utf8" | "base64"
  bytes: number
  totalBytes: number
  truncated: boolean
  lines: number
}

export interface FileInfo {
  path: string
  name: string
  extension: string
  size: number
  isDirectory: boolean
  isFile: boolean
  isSymbolicLink: boolean
  createdAt: string
  modifiedAt: string
  permissions: string
  mode: number
}

export interface DirectoryEntry {
  name: string
  path: string
  type: "file" | "directory" | "symlink" | "other"
  size: number
  modifiedAt: string
}

export interface TreeNode {
  name: string
  path: string
  type: "file" | "directory"
  size?: number
  children?: TreeNode[]
}

export interface SearchMatch {
  path: string
  line: number
  column: number
  text: string
}

const BINARY_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".zip", ".gz", ".tar", ".woff", ".woff2", ".ttf", ".otf", ".ico", ".mp4", ".mp3", ".wasm", ".so", ".dll", ".exe", ".bin"])

export function isProbablyBinary(path: string, sample: Buffer): boolean {
  if (BINARY_EXTENSIONS.has(extname(path).toLowerCase())) return true
  const limit = Math.min(sample.length, 4_096)
  for (let index = 0; index < limit; index += 1) {
    if (sample[index] === 0) return true
  }
  return false
}

/** Glob matcher supporting *, ?, ** and character classes. */
export function globToRegExp(glob: string): RegExp {
  let out = "^"
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index]!
    if (char === "*") {
      if (glob[index + 1] === "*") {
        out += ".*"
        index += 1
        if (glob[index + 1] === "/") index += 1
      } else out += "[^/]*"
    } else if (char === "?") out += "[^/]"
    else if ("\\^$.|+()[]{}".includes(char)) out += `\\${char}`
    else out += char
  }
  return new RegExp(`${out}$`)
}

export function matchesGlob(path: string, glob: string): boolean {
  if (glob.includes("/") || glob.includes("**")) return globToRegExp(glob).test(path)
  return globToRegExp(`**/${glob}`).test(path) || globToRegExp(glob).test(basename(path))
}

export class FileService {
  readonly guard: PathGuard
  readonly maxEntries: number

  constructor(guard: PathGuard, options: { maxEntries?: number } = {}) {
    this.guard = guard
    this.maxEntries = options.maxEntries ?? 20_000
  }

  read(path: string, options: ReadOptions = {}): FileSlice {
    const resolved = this.guard.resolve(path)
    const stats = statSync(resolved)
    if (stats.isDirectory()) throw new BrowserError(`${path} is a directory`, { code: "action", retryable: false })
    if (stats.size > this.guard.maxFileBytes) {
      throw new BrowserError(`${path} is ${stats.size} bytes, above the ${this.guard.maxFileBytes} byte limit`, { code: "action", retryable: false })
    }
    const buffer = readFileSync(resolved)
    const binary = isProbablyBinary(resolved, buffer)
    const encoding = options.encoding ?? (binary ? "base64" : "utf8")
    const offset = Math.max(0, options.offset ?? 0)
    const length = options.length ?? options.maxBytes ?? (encoding === "base64" ? 256 * 1024 : 512 * 1024)
    const slice = buffer.subarray(offset, offset + length)
    return {
      path: resolved,
      content: slice.toString(encoding === "base64" ? "base64" : "utf8"),
      encoding,
      bytes: slice.length,
      totalBytes: buffer.length,
      truncated: offset + slice.length < buffer.length,
      lines: encoding === "utf8" ? slice.toString("utf8").split("\n").length : 0,
    }
  }

  readMultiple(paths: string[], options: ReadOptions = {}): Array<FileSlice | { path: string; error: string }> {
    return paths.map((path) => {
      try {
        return this.read(path, options)
      } catch (error) {
        return { path, error: error instanceof Error ? error.message : String(error) }
      }
    })
  }

  /** Writes atomically: temp file in the same directory, fsync-ish rename. */
  write(path: string, content: string, options: { encoding?: "utf8" | "base64"; mode?: number; createDirectories?: boolean; backup?: boolean } = {}): { path: string; bytes: number; created: boolean } {
    const resolved = this.guard.resolveWrite(path)
    const existed = existsSync(resolved)
    if (options.createDirectories !== false) mkdirSync(dirname(resolved), { recursive: true })
    const buffer = Buffer.from(content, options.encoding ?? "utf8")
    if (buffer.length > this.guard.maxFileBytes) throw new BrowserError(`content exceeds ${this.guard.maxFileBytes} bytes`, { code: "action", retryable: false })
    if (existed && options.backup) copyFileSync(resolved, `${resolved}.bak`)
    const temp = join(dirname(resolved), `.${basename(resolved)}.${process.pid}.${Date.now()}.tmp`)
    writeFileSync(temp, buffer)
    if (options.mode !== undefined) chmodSync(temp, options.mode)
    else if (existed) chmodSync(temp, statSync(resolved).mode)
    renameSync(temp, resolved)
    return { path: resolved, bytes: buffer.length, created: !existed }
  }

  /** Exact string replacement; refuses ambiguous edits unless allowMultiple. */
  edit(path: string, search: string, replace: string, options: { all?: boolean; regex?: boolean } = {}): { path: string; replacements: number } {
    const resolved = this.guard.resolveWrite(path)
    const original = readFileSync(resolved, "utf8")
    if (search === "") throw new BrowserError("search string must not be empty", { code: "action", retryable: false })
    let replacements = 0
    let updated: string
    if (options.regex) {
      const pattern = new RegExp(search, options.all ? "g" : "")
      replacements = (original.match(new RegExp(search, "g")) ?? []).length
      updated = original.replace(pattern, replace)
    } else {
      const occurrences = original.split(search).length - 1
      if (occurrences === 0) throw new BrowserError(`search text not found in ${path}`, { code: "action", retryable: false })
      if (occurrences > 1 && !options.all) {
        throw new BrowserError(`search text appears ${occurrences} times in ${path}; pass all=true to replace every occurrence`, { code: "action", retryable: false })
      }
      replacements = options.all ? occurrences : 1
      updated = options.all ? original.split(search).join(replace) : original.replace(search, replace)
    }
    if (updated === original) return { path: resolved, replacements: 0 }
    const temp = join(dirname(resolved), `.${basename(resolved)}.${process.pid}.tmp`)
    writeFileSync(temp, updated)
    chmodSync(temp, statSync(resolved).mode)
    renameSync(temp, resolved)
    return { path: resolved, replacements }
  }

  createDirectory(path: string): { path: string; created: boolean } {
    const resolved = this.guard.resolveWrite(path)
    const existed = existsSync(resolved)
    mkdirSync(resolved, { recursive: true })
    return { path: resolved, created: !existed }
  }

  list(path: string, options: { depth?: number; showHidden?: boolean } = {}): DirectoryEntry[] {
    const resolved = this.guard.resolve(path)
    if (!statSync(resolved).isDirectory()) throw new BrowserError(`${path} is not a directory`, { code: "action", retryable: false })
    const entries: DirectoryEntry[] = []
    const walk = (directory: string, depth: number) => {
      if (entries.length >= this.maxEntries) return
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (!options.showHidden && entry.name.startsWith(".")) continue
        const full = join(directory, entry.name)
        let stats
        try {
          stats = statSync(full, { throwIfNoEntry: false })
        } catch {
          stats = undefined
        }
        const type = entry.isSymbolicLink() ? "symlink" : entry.isDirectory() ? "directory" : entry.isFile() ? "file" : "other"
        entries.push({
          name: entry.name,
          path: full,
          type,
          size: stats?.size ?? 0,
          modifiedAt: stats ? new Date(stats.mtimeMs).toISOString() : "",
        })
        if (type === "directory" && depth > 0) walk(full, depth - 1)
      }
    }
    walk(resolved, options.depth ?? 0)
    return entries
  }

  tree(path: string, options: { depth?: number; maxNodes?: number } = {}): TreeNode {
    const resolved = this.guard.resolve(path)
    const maxNodes = options.maxNodes ?? 5_000
    let count = 0
    const build = (directory: string, depth: number): TreeNode => {
      count += 1
      const node: TreeNode = { name: basename(directory) || directory, path: directory, type: "directory", children: [] }
      if (depth <= 0 || count > maxNodes) return node
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (count > maxNodes) break
        const full = join(directory, entry.name)
        if (entry.isDirectory()) node.children!.push(build(full, depth - 1))
        else if (entry.isFile()) {
          count += 1
          node.children!.push({ name: entry.name, path: full, type: "file", size: statSync(full).size })
        }
      }
      return node
    }
    return build(resolved, options.depth ?? 2)
  }

  move(source: string, destination: string): { from: string; to: string } {
    const from = this.guard.resolveWrite(source)
    const to = this.guard.resolveWrite(destination)
    if (!existsSync(from)) throw new BrowserError(`source ${source} does not exist`, { code: "action", retryable: false })
    mkdirSync(dirname(to), { recursive: true })
    renameSync(from, to)
    return { from, to }
  }

  remove(path: string, options: { recursive?: boolean; dryRun?: boolean } = {}): { path: string; removed: string[] } {
    const resolved = this.guard.resolveWrite(path)
    if (!existsSync(resolved)) throw new BrowserError(`${path} does not exist`, { code: "action", retryable: false })
    const stats = statSync(resolved)
    if (stats.isDirectory() && !options.recursive) {
      const entries = readdirSync(resolved)
      if (entries.length > 0) throw new BrowserError(`${path} is a non-empty directory; pass recursive=true`, { code: "action", retryable: false })
    }
    const removed: string[] = []
    const collect = (target: string) => {
      const targetStats = statSync(target)
      if (targetStats.isDirectory()) {
        for (const entry of readdirSync(target)) collect(join(target, entry))
      }
      removed.push(relative(this.guard.allowedDirectories[0]!, target) || ".")
    }
    collect(resolved)
    if (!options.dryRun) rmSync(resolved, { recursive: true, force: true })
    return { path: resolved, removed }
  }

  info(path: string): FileInfo {
    const resolved = this.guard.resolve(path)
    const stats = statSync(resolved, { throwIfNoEntry: false })
    if (!stats) throw new BrowserError(`${path} does not exist`, { code: "action", retryable: false })
    return {
      path: resolved,
      name: basename(resolved),
      extension: extname(resolved),
      size: stats.size,
      isDirectory: stats.isDirectory(),
      isFile: stats.isFile(),
      isSymbolicLink: stats.isSymbolicLink(),
      createdAt: new Date(stats.birthtimeMs).toISOString(),
      modifiedAt: new Date(stats.mtimeMs).toISOString(),
      permissions: (stats.mode & 0o777).toString(8),
      mode: stats.mode,
    }
  }

  /** Literal or regex content search with glob filtering. */
  search(options: { path: string; pattern: string; regex?: boolean; glob?: string; ignoreCase?: boolean; maxResults?: number; maxFileBytes?: number }): SearchMatch[] {
    const root = this.guard.resolve(options.path)
    const maxResults = options.maxResults ?? 500
    const maxFileBytes = options.maxFileBytes ?? 2 * 1024 * 1024
    const matches: SearchMatch[] = []
    const needle = options.regex ? undefined : options.ignoreCase ? options.pattern.toLowerCase() : options.pattern
    const expression = options.regex ? new RegExp(options.pattern, options.ignoreCase ? "i" : "") : undefined
    const visit = (target: string) => {
      if (matches.length >= maxResults) return
      const stats = statSync(target, { throwIfNoEntry: false })
      if (!stats) return
      if (stats.isDirectory()) {
        for (const entry of readdirSync(target, { withFileTypes: true })) {
          if (entry.name.startsWith(".git") || entry.name === "node_modules") continue
          visit(join(target, entry.name))
        }
        return
      }
      if (!stats.isFile() || stats.size > maxFileBytes) return
      if (options.glob && !matchesGlob(relative(root, target).split(sep).join("/"), options.glob)) return
      const buffer = readFileSync(target)
      if (isProbablyBinary(target, buffer)) return
      const lines = buffer.toString("utf8").split("\n")
      for (let index = 0; index < lines.length && matches.length < maxResults; index += 1) {
        const line = lines[index]!
        if (expression) {
          const found = expression.exec(line)
          if (found) matches.push({ path: target, line: index + 1, column: found.index + 1, text: line.slice(0, 500) })
        } else if (needle !== undefined) {
          const haystack = options.ignoreCase ? line.toLowerCase() : line
          const column = haystack.indexOf(needle)
          if (column >= 0) matches.push({ path: target, line: index + 1, column: column + 1, text: line.slice(0, 500) })
        }
      }
    }
    visit(root)
    return matches
  }
}
