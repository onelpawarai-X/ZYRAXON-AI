// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Glob matcher with brace expansion, extglobs, character classes, `**`,
 * partial matching and case folding.
 */

export interface MinimatchOptions {
  /** Match dotfiles. Default false. */
  dot?: boolean
  /** Case-insensitive matching. Default false. */
  nocase?: boolean
  /** Treat a leading `#` as a comment. Default true. */
  nocomment?: boolean
  /** Treat a leading `!` as negation. Default true. */
  nonegate?: boolean
  /** Invert the final result (used with negation). */
  flipNegate?: boolean
  /** Match the basename when the pattern has no slash. */
  matchBase?: boolean
  /** Allow the pattern to match a path prefix. */
  partial?: boolean
  /** Treat backslashes as separators instead of escapes. */
  windowsPathsNoEscape?: boolean
  /** Collapse repeated slashes. */
  preserveMultipleSlashes?: boolean
  /** Disable `**`. */
  noglobstar?: boolean
  /** Disable brace expansion. */
  nobrace?: boolean
  /** Disable extglobs. */
  noext?: boolean
  /** Platform separator override. */
  platform?: string
}

export const GLOBSTAR = Symbol("globstar")
export type PatternSegment = string | typeof GLOBSTAR

const ESCAPE_CHARS = new Set([..."\\*?[]{}()!+@|"])

function escapeRegex(value: string): string {
  return value.replace(/[|\\{}()[\]^$+*?.-]/g, "\\$&")
}

function hasMagicSegment(segment: string): boolean {
  let escaped = false
  for (let index = 0; index < segment.length; index++) {
    const char = segment[index]!
    if (escaped) {
      escaped = false
      continue
    }
    if (char === "\\") {
      escaped = true
      continue
    }
    if (char === "*" || char === "?" || char === "[" || char === "{" || char === "(") return true
  }
  return false
}

function splitTopLevel(value: string, separator: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ""
  let escaped = false
  for (const char of value) {
    if (escaped) {
      current += char
      escaped = false
      continue
    }
    if (char === "\\") {
      current += char
      escaped = true
      continue
    }
    if (char === "(" || char === "{" || char === "[") depth++
    if (char === ")" || char === "}" || char === "]") depth = Math.max(0, depth - 1)
    if (char === separator && depth === 0) {
      parts.push(current)
      current = ""
      continue
    }
    current += char
  }
  parts.push(current)
  return parts
}

/** Expands `{a,b}` alternatives, nested braces and `{1..3}` / `{a..c}` ranges. */
export function braceExpand(pattern: string, options: MinimatchOptions = {}): string[] {
  if (options.nobrace || !pattern.includes("{")) return [pattern]
  const expanded: string[] = []

  const walk = (input: string): void => {
    let index = 0
    while (index < input.length) {
      const char = input[index]!
      if (char === "\\") {
        index += 2
        continue
      }
      if (char === "{") {
        let depth = 0
        let end = -1
        for (let cursor = index; cursor < input.length; cursor++) {
          const candidate = input[cursor]!
          if (candidate === "\\") {
            cursor++
            continue
          }
          if (candidate === "{") depth++
          if (candidate === "}") {
            depth--
            if (depth === 0) {
              end = cursor
              break
            }
          }
        }
        if (end === -1) break
        const body = input.slice(index + 1, end)
        const prefix = input.slice(0, index)
        const suffix = input.slice(end + 1)
        const rangeMatch = /^(-?\d+)\.\.(-?\d+)(?:\.\.(-?\d+))?$/.exec(body)
        if (rangeMatch) {
          const start = Number(rangeMatch[1])
          const stop = Number(rangeMatch[2])
          const step = Math.abs(Number(rangeMatch[3] ?? (start <= stop ? 1 : -1))) || 1
          const pad = Math.max(rangeMatch[1]!.replace("-", "").length, rangeMatch[2]!.replace("-", "").length)
          const padded = /^-?0\d/.test(rangeMatch[1]!) || /^-?0\d/.test(rangeMatch[2]!)
          const direction = start <= stop ? 1 : -1
          for (let value = start; direction > 0 ? value <= stop : value >= stop; value += direction * step) {
            const text = padded ? String(Math.abs(value)).padStart(pad, "0") : String(value)
            walk(`${prefix}${value < 0 ? `-${text}` : text}${suffix}`)
          }
          return
        }
        const alternatives = splitTopLevel(body, ",")
        if (alternatives.length === 1) {
          index = end + 1
          continue
        }
        for (const alternative of alternatives) walk(`${prefix}${alternative}${suffix}`)
        return
      }
      index++
    }
    expanded.push(input)
  }

  walk(pattern)
  return expanded.length ? expanded : [pattern]
}

function compileSegment(segment: string, options: MinimatchOptions, nested = false, boundary = "$"): string {
  let out = ""
  let index = 0
  let escaped = false

  while (index < segment.length) {
    const char = segment[index]!

    if (escaped) {
      out += escapeRegex(char)
      escaped = false
      index++
      continue
    }
    if (char === "\\" && !options.windowsPathsNoEscape) {
      escaped = true
      index++
      continue
    }
    if (char === "\\" && options.windowsPathsNoEscape) {
      out += "[\\\\/]"
      index++
      continue
    }

    if (!options.noext && (char === "?" || char === "*" || char === "+" || char === "@" || char === "!") && segment[index + 1] === "(") {
      const parsed = parseExtglob(segment, index, options, boundary)
      out += parsed.source
      index = parsed.next
      continue
    }

    if (char === "*") {
      while (segment[index] === "*") index++
      out += "[^/]*"
      continue
    }
    if (char === "?") {
      out += "[^/]"
      index++
      continue
    }
    if (char === "[") {
      const parsed = parseCharacterClass(segment, index)
      out += parsed.source
      index = parsed.next
      continue
    }

    out += escapeRegex(char)
    index++
  }

  if (!nested && !options.dot && out.length > 0 && /^[*?[(]/.test(segment)) {
    return `(?!\\.)${out}`
  }
  return out
}

function parseExtglob(
  segment: string,
  start: number,
  options: MinimatchOptions,
  boundary: string,
): { source: string; next: number } {
  const type = segment[start]!
  let index = start + 1
  let depth = 0
  let body = ""
  for (; index < segment.length; index++) {
    const char = segment[index]!
    if (char === "\\") {
      body += char + (segment[index + 1] ?? "")
      index++
      continue
    }
    if (char === "(") {
      depth++
      if (depth === 1) continue
    }
    if (char === ")") {
      depth--
      if (depth === 0) {
        index++
        break
      }
    }
    body += char
  }
  const alternatives = splitTopLevel(body, "|").map((alternative) => compileSegment(alternative, options, true, boundary))
  const inner = alternatives.join("|")
  switch (type) {
    case "@":
      return { source: `(?:${inner})`, next: index }
    case "?":
      return { source: `(?:${inner})?`, next: index }
    case "*":
      return { source: `(?:${inner})*`, next: index }
    case "+":
      return { source: `(?:${inner})+`, next: index }
    default: {
      // `!(...)` must exclude the whole remaining segment, not just the group.
      const rest = compileSegment(segment.slice(index), options, true, boundary)
      return { source: `(?:(?!(?:${inner}${rest})${boundary})[^/]*)${rest}`, next: segment.length }
    }
  }
}

function parseCharacterClass(segment: string, start: number): { source: string; next: number } {
  let index = start + 1
  let source = ""
  let negate = false
  if (segment[index] === "!" || segment[index] === "^") {
    negate = true
    index++
  }
  if (segment[index] === "]") {
    source += "\\]"
    index++
  }
  for (; index < segment.length; index++) {
    const char = segment[index]!
    if (char === "]") return { source: `[${negate ? "^" : ""}${source}]`, next: index + 1 }
    if (char === "\\") {
      const next = segment[index + 1]
      if (next === undefined) {
        source += "\\\\"
        break
      }
      source += `\\${next}`
      index++
      continue
    }
    source += char === "-" ? "-" : escapeRegex(char)
  }
  return { source: "\\[", next: start + 1 }
}

function normalizePath(value: string, options: MinimatchOptions): string {
  let path = options.windowsPathsNoEscape ? value.replace(/\\/g, "/") : value
  if (!options.preserveMultipleSlashes) path = path.replace(/\/{2,}/g, "/")
  return path.replace(/^\.\//, "").replace(/\/$/, "")
}

export class Minimatch {
  readonly pattern: string
  readonly options: MinimatchOptions
  readonly negate: boolean
  readonly comment: boolean
  readonly empty: boolean
  readonly partial: boolean
  readonly set: PatternSegment[][] = []
  private regexp: RegExp | null = null

  constructor(pattern: string, options: MinimatchOptions = {}) {
    this.pattern = pattern
    this.options = { ...options }
    this.partial = Boolean(options.partial)

    let body = pattern
    if (!options.nocomment && body.startsWith("#")) {
      this.comment = true
      this.negate = false
      this.empty = false
      return
    }
    this.comment = false

    let negate = false
    if (!options.nonegate) {
      // A leading `!(` is an extglob, not pattern negation.
      while (body.startsWith("!") && body[1] !== "(") {
        negate = !negate
        body = body.slice(1)
      }
    }
    this.negate = negate

    if (options.windowsPathsNoEscape) body = body.replace(/\\/g, "/")
    if (options.matchBase && !body.includes("/")) body = `**/${body}`

    this.empty = body === ""
    const alternatives = options.nobrace ? [body] : braceExpand(body, options)
    for (const alternative of alternatives) {
      const segments = alternative.split("/").filter((segment, index, all) => segment !== "" || index === all.length - 1)
      this.set.push(segments.map((segment) => (segment === "**" && !options.noglobstar ? GLOBSTAR : segment)))
    }
  }

  /** Whether the pattern contains glob magic. */
  hasMagic(): boolean {
    return this.set.some((segments) => segments.some((segment) => segment !== GLOBSTAR && hasMagicSegment(segment)))
  }

  /** Compiled full-path regular expression. */
  makeRe(): RegExp {
    if (this.regexp) return this.regexp
    const alternatives = this.set.map((segments) => this.compileSegments(segments))
    const flags = this.options.nocase ? "i" : ""
    this.regexp = new RegExp(`^(?:${alternatives.join("|")})$`, flags)
    return this.regexp
  }

  private compileSegments(segments: PatternSegment[]): string {
    return segments
      .map((segment) => {
        if (segment === GLOBSTAR) return this.options.dot ? ".*" : "(?:(?!\\.)[^/]*/)*[^/]*"
        return compileSegment(segment, this.options, false, "(?=/|$)")
      })
      .join("/")
  }

  private segmentRegex(segment: string): RegExp {
    return new RegExp(`^${compileSegment(segment, this.options)}$`, this.options.nocase ? "i" : "")
  }

  /** Matches a single path against the pattern. */
  match(path: string): boolean {
    if (this.comment) return false
    if (this.empty) return path === ""
    const normalized = normalizePath(path, this.options)
    if (normalized === "") return false
    const file = normalized.split("/")
    const hit = this.set.some((segments) => this.matchOne(file, segments))
    return this.negate && !this.options.flipNegate ? !hit : hit
  }

  /** Recursive segment matcher, honouring `**` and `partial`. */
  matchOne(file: string[], pattern: PatternSegment[], partial = this.partial): boolean {
    if (pattern.length === 0) return file.length === 0
    const [head, ...rest] = pattern

    if (head === GLOBSTAR) {
      if (rest.length === 0) {
        if (partial) return true
        return file.every((segment) => this.options.dot || !segment.startsWith("."))
      }
      if (this.matchOne(file, rest, partial)) return true
      for (let index = 0; index < file.length; index++) {
        if (!this.options.dot && file[index]!.startsWith(".")) return false
        if (this.matchOne(file.slice(index + 1), rest, partial)) return true
      }
      return false
    }

    if (file.length === 0) return partial
    if (!this.segmentRegex(head).test(file[0]!)) return false
    return this.matchOne(file.slice(1), rest, partial)
  }
}

export function match(list: Iterable<string>, pattern: string, options: MinimatchOptions = {}): string[] {
  const matcher = new Minimatch(pattern, options)
  const result: string[] = []
  for (const path of list) if (matcher.match(path)) result.push(path)
  return result
}

export function filter(pattern: string, options: MinimatchOptions = {}): (path: string) => boolean {
  const matcher = new Minimatch(pattern, options)
  return (path: string) => matcher.match(path)
}

export function makeRe(pattern: string, options: MinimatchOptions = {}): RegExp | false {
  const matcher = new Minimatch(pattern, options)
  if (matcher.comment || matcher.empty) return false
  return matcher.makeRe()
}

export function hasMagic(pattern: string | Minimatch, options: MinimatchOptions = {}): boolean {
  const matcher = typeof pattern === "string" ? new Minimatch(pattern, options) : pattern
  return matcher.hasMagic()
}

/** Escapes every glob metacharacter. */
export function escape(pattern: string): string {
  return pattern.replace(/[*?[\]{}()!+@|\\]/g, "\\$&")
}

/** Removes escaping backslashes. */
export function unescape(pattern: string): string {
  let out = ""
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index]!
    if (char === "\\" && index + 1 < pattern.length && ESCAPE_CHARS.has(pattern[index + 1]!)) {
      out += pattern[++index]
      continue
    }
    out += char
  }
  return out
}

export interface MinimatchApi {
  (pattern: string, options?: MinimatchOptions): Minimatch
  Minimatch: typeof Minimatch
  match: typeof match
  filter: typeof filter
  makeRe: typeof makeRe
  hasMagic: typeof hasMagic
  escape: typeof escape
  unescape: typeof unescape
  braceExpand: typeof braceExpand
  GLOBSTAR: typeof GLOBSTAR
}

const minimatch = ((pattern: string, options: MinimatchOptions = {}) => new Minimatch(pattern, options)) as MinimatchApi
minimatch.Minimatch = Minimatch
minimatch.match = match
minimatch.filter = filter
minimatch.makeRe = makeRe
minimatch.hasMagic = hasMagic
minimatch.escape = escape
minimatch.unescape = unescape
minimatch.braceExpand = braceExpand
minimatch.GLOBSTAR = GLOBSTAR

export default minimatch
