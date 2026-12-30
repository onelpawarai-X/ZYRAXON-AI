// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Gitignore engine: parses `.gitignore`-style patterns and answers ignore
 * queries with full git semantics — negation, anchoring, `**`, character
 * classes, directory-only rules and parent-directory exclusion.
 */

export interface IgnoreOptions {
  /** Case-insensitive matching (like `core.ignorecase`). Default false. */
  ignorecase?: boolean
  /** Accept absolute paths instead of throwing. Default false. */
  allowRelativePaths?: boolean
}

export type TestResult = { ignored: boolean; unignored: boolean }

export class IgnoreError extends Error {
  readonly code: string

  constructor(message: string, code = "EINVALIDPATH") {
    super(message)
    this.name = "IgnoreError"
    this.code = code
  }
}

interface Rule {
  raw: string
  negative: boolean
  dirOnly: boolean
  anchored: boolean
  regex: RegExp
}

const REGEX_SPECIAL = /[|\\{}()[\]^$+?.]/

function escapeRegex(value: string): string {
  return value.replace(/[|\\{}()[\]^$+*?.-]/g, "\\$&")
}

function parseCharacterClass(pattern: string, start: number): { source: string; next: number } {
  let index = start + 1
  let source = ""
  let negate = false
  if (pattern[index] === "!" || pattern[index] === "^") {
    negate = true
    index++
  }
  if (pattern[index] === "]") {
    source += "\\]"
    index++
  }
  for (; index < pattern.length; index++) {
    const char = pattern[index]!
    if (char === "]") return { source: `[${negate ? "^" : ""}${source}]`, next: index + 1 }
    if (char === "\\") {
      const next = pattern[index + 1]
      if (next === undefined) {
        source += "\\\\"
        break
      }
      source += `\\${next}`
      index++
      continue
    }
    if (char === "-" && source.length > 0 && pattern[index + 1] !== "]") {
      source += "-"
      continue
    }
    source += escapeRegex(char)
  }
  // Unterminated class: treat the bracket literally.
  return { source: "\\[", next: start + 1 }
}

/** Converts a gitignore glob (already stripped of `!`, anchors and slashes) to regex source. */
function globToRegex(glob: string): string {
  let out = ""
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index]!
    if (char === "\\") {
      const next = glob[index + 1]
      if (next !== undefined) {
        out += escapeRegex(next)
        index++
      } else {
        out += "\\\\"
      }
      continue
    }
    if (char === "*") {
      const prevIsBoundary = index === 0 || glob[index - 1] === "/"
      if (glob[index + 1] === "*" && prevIsBoundary) {
        const after = glob[index + 2]
        if (after === "/") {
          out += "(?:[^/]+/)*"
          index += 2
          continue
        }
        if (after === undefined) {
          out += ".*"
          index += 1
          continue
        }
      }
      out += "[^/]*"
      continue
    }
    if (char === "?") {
      out += "[^/]"
      continue
    }
    if (char === "[") {
      const parsed = parseCharacterClass(glob, index)
      out += parsed.source
      index = parsed.next - 1
      continue
    }
    out += REGEX_SPECIAL.test(char) ? `\\${char}` : char
  }
  return out
}

function parseRule(pattern: string, options: Required<IgnoreOptions>): Rule | null {
  let raw = pattern
  if (!raw) return null
  if (raw.startsWith("#")) return null
  let escapedLeading = false
  if (raw.startsWith("\\#") || raw.startsWith("\\!")) {
    raw = raw.slice(1)
    escapedLeading = true
  }

  // Trim unescaped trailing spaces.
  raw = raw.replace(/(?<!\\)\s+$/, "")
  if (!raw) return null

  let negative = false
  if (!escapedLeading && raw.startsWith("!")) {
    negative = true
    raw = raw.slice(1)
    if (!raw) return null
  }

  let dirOnly = false
  if (raw.endsWith("/") && !raw.endsWith("\\/")) {
    dirOnly = true
    raw = raw.slice(0, -1)
  }
  if (!raw) return null

  let anchored = false
  if (raw.startsWith("/")) {
    anchored = true
    raw = raw.slice(1)
  } else if (raw.includes("/")) {
    anchored = true
  }

  const body = globToRegex(raw)
  const prefix = anchored ? "^" : "^(?:.*/)?"
  const flags = options.ignorecase ? "i" : ""
  return {
    raw: pattern,
    negative,
    dirOnly,
    anchored,
    regex: new RegExp(`${prefix}${body}$`, flags),
  }
}

function normalize(path: string, options: Required<IgnoreOptions>): { path: string; isDir: boolean } {
  let value = path.replace(/\\/g, "/")
  const isDir = value.endsWith("/")
  if (isDir) value = value.replace(/\/+$/, "")
  const isAbsolute = value.startsWith("/") || /^[a-zA-Z]:\//.test(value)
  if (isAbsolute) {
    if (!options.allowRelativePaths) {
      throw new IgnoreError(`path should be relative: ${path}`)
    }
    value = value.replace(/^[a-zA-Z]:/, "").replace(/^\/+/, "")
  }
  value = value.replace(/^\.\//, "").replace(/\/{2,}/g, "/")
  if (value === "." || value === "") return { path: "", isDir: true }
  return { path: value, isDir }
}

export class Ignore {
  private readonly rules: Rule[] = []
  private readonly options: Required<IgnoreOptions>

  constructor(options: IgnoreOptions = {}) {
    this.options = {
      ignorecase: Boolean(options.ignorecase),
      allowRelativePaths: Boolean(options.allowRelativePaths),
    }
  }

  /** Adds one or many gitignore patterns. */
  add(patterns: string | readonly string[]): this {
    const list = Array.isArray(patterns) ? patterns : [patterns as string]
    for (const pattern of list) {
      if (typeof pattern !== "string") throw new IgnoreError("pattern must be a string")
      for (const line of pattern.split(/\r?\n/)) {
        const rule = parseRule(line, this.options)
        if (rule) this.rules.push(rule)
      }
    }
    return this
  }

  /** Removes patterns that were previously added (by raw text). */
  unignore(patterns: string | readonly string[]): this {
    const list = new Set(Array.isArray(patterns) ? patterns : [patterns as string])
    for (let index = this.rules.length - 1; index >= 0; index--) {
      if (list.has(this.rules[index]!.raw)) this.rules.splice(index, 1)
    }
    return this
  }

  /** Removes every rule. */
  clear(): this {
    this.rules.length = 0
    return this
  }

  /** Raw patterns in insertion order. */
  get patterns(): string[] {
    return this.rules.map((rule) => rule.raw)
  }

  /** Full ignore decision, including whether a negation re-included the path. */
  test(path: string): TestResult {
    const { path: normalized, isDir } = normalize(path, this.options)
    if (!normalized) return { ignored: false, unignored: false }

    const segments = normalized.split("/").filter(Boolean)
    let prefix = ""
    let unignored = false

    for (let index = 0; index < segments.length; index++) {
      prefix = prefix ? `${prefix}/${segments[index]}` : segments[index]!
      const last = index === segments.length - 1
      const candidateIsDir = last ? isDir : true
      const rule = this.lastMatch(prefix, candidateIsDir)
      if (!rule) continue
      if (rule.negative) {
        unignored = true
        if (last) return { ignored: false, unignored: true }
        continue
      }
      // An ignored directory excludes everything beneath it, even negations.
      return { ignored: true, unignored: false }
    }

    return { ignored: false, unignored }
  }

  private lastMatch(path: string, isDir: boolean): Rule | null {
    let match: Rule | null = null
    for (const rule of this.rules) {
      if (rule.dirOnly && !isDir) continue
      if (rule.regex.test(path)) match = rule
    }
    return match
  }

  /** Whether the path is ignored. */
  ignores(path: string): boolean {
    return this.test(path).ignored
  }

  /** The raw patterns that matched, or `null` when the path is not ignored. */
  checkIgnore(path: string): string[] | null {
    const { path: normalized, isDir } = normalize(path, this.options)
    if (!normalized) return null
    const segments = normalized.split("/").filter(Boolean)
    let prefix = ""
    const matched: string[] = []
    for (let index = 0; index < segments.length; index++) {
      prefix = prefix ? `${prefix}/${segments[index]}` : segments[index]!
      const isLast = index === segments.length - 1
      const rule = this.lastMatch(prefix, isLast ? isDir : true)
      if (!rule) continue
      matched.push(rule.raw)
      if (!rule.negative) return matched
    }
    return matched.some((pattern) => !pattern.startsWith("!")) ? matched : null
  }

  /** Filters a list, keeping paths that are not ignored. */
  filter<T extends string>(paths: Iterable<T>): T[] {
    const result: T[] = []
    for (const path of paths) if (!this.ignores(path)) result.push(path)
    return result
  }

  /** Creates a reusable predicate. */
  createFilter(): (path: string) => boolean {
    return (path: string) => !this.ignores(path)
  }
}

export function ignore(options: IgnoreOptions = {}): Ignore {
  return new Ignore(options)
}

export default ignore
