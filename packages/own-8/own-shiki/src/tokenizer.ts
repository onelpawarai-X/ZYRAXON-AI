// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { CaptureRule, Grammar, Rule } from "./types"

export interface RawToken {
  content: string
  scopes: string[]
  offset: number
}

const regexCache = new Map<string, RegExp>()

function compile(pattern: string): RegExp {
  let regex = regexCache.get(pattern)
  if (!regex) {
    regex = new RegExp(pattern, "my")
    regexCache.set(pattern, regex)
  }
  return regex
}

function execAt(pattern: string, text: string, position: number): RegExpExecArray | null {
  const regex = compile(pattern)
  regex.lastIndex = position
  const match = regex.exec(text)
  return match && match.index === position ? match : null
}

const MAX_DEPTH = 48

/** Resolves `include` references into flat rule lists, memoised per grammar. */
export class RuleResolver {
  readonly #grammars: Map<string, Grammar>
  readonly #cache = new WeakMap<Rule, Map<string, Rule[]>>()

  constructor(grammars: Map<string, Grammar>) {
    this.#grammars = grammars
  }

  grammarFor(name: string): Grammar | undefined {
    return this.#grammars.get(name)
  }

  flatten(rules: readonly Rule[], grammar: Grammar, seen: Set<string> = new Set()): Rule[] {
    const out: Rule[] = []
    for (const rule of rules) {
      if (rule.include) {
        const resolved = this.resolveInclude(rule.include, grammar, seen)
        out.push(...resolved)
        continue
      }
      out.push(rule)
    }
    return out
  }

  private resolveInclude(reference: string, grammar: Grammar, seen: Set<string>): Rule[] {
    const key = `${grammar.name}:${reference}`
    if (seen.has(key)) return []
    seen.add(key)
    if (reference === "#self" || reference === "$self" || reference === "$base") {
      return this.flatten(grammar.patterns, grammar, seen)
    }
    if (reference.startsWith("#")) {
      const entry = grammar.repository?.[reference.slice(1)]
      if (!entry) return []
      const rules = Array.isArray(entry) ? entry : [entry as Rule]
      return this.flatten(rules, grammar, seen)
    }
    const embedded = this.grammarFor(reference) ?? this.findByScope(reference)
    if (!embedded) return []
    return this.flatten(embedded.patterns, embedded, seen)
  }

  private findByScope(scopeName: string): Grammar | undefined {
    for (const grammar of this.#grammars.values()) {
      if (grammar.scopeName === scopeName) return grammar
      if (grammar.aliases?.includes(scopeName)) return grammar
    }
    return undefined
  }

  patternsFor(rule: Rule, grammar: Grammar): Rule[] {
    if (!rule.patterns) return []
    let perGrammar = this.#cache.get(rule)
    if (!perGrammar) {
      perGrammar = new Map()
      this.#cache.set(rule, perGrammar)
    }
    const cached = perGrammar.get(grammar.name)
    if (cached) return cached
    const resolved = this.flatten(rule.patterns, grammar)
    perGrammar.set(grammar.name, resolved)
    return resolved
  }
}

interface ScanContext {
  readonly resolver: RuleResolver
  readonly out: RawToken[]
  readonly metrics?: { tokens: number }
}

function push(context: ScanContext, content: string, scopes: readonly string[], offset: number): void {
  if (!content) return
  const last = context.out[context.out.length - 1]
  if (last && last.offset + last.content.length === offset && sameScopes(last.scopes, scopes)) {
    last.content += content
    return
  }
  context.out.push({ content, scopes: [...scopes], offset })
  if (context.metrics) context.metrics.tokens++
}

function sameScopes(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false
  return true
}

interface CaptureSpec {
  group: number
  spec: string | CaptureRule
}

function captureSpecs(rule: Rule, match: RegExpExecArray, kind: "match" | "begin" | "end"): CaptureSpec[] {
  const source = kind === "begin" ? rule.beginCaptures ?? rule.captures : kind === "end" ? rule.endCaptures ?? rule.captures : rule.captures
  const specs: CaptureSpec[] = []
  if (source) {
    for (const [group, spec] of Object.entries(source)) {
      const index = Number(group)
      if (!Number.isInteger(index) || index <= 0 || index >= match.length) continue
      if (match[index] === undefined) continue
      specs.push({ group: index, spec })
    }
    return specs.sort((a, b) => a.group - b.group)
  }
  return specs
}

function emitCaptured(
  match: RegExpExecArray,
  rule: Rule,
  kind: "match" | "begin" | "end",
  text: string,
  scopes: readonly string[],
  context: ScanContext,
  grammar: Grammar,
  depth: number,
): void {
  const start = match.index
  const end = match.index + match[0].length
  const baseScopes = rule.name ? [...scopes, rule.name] : [...scopes]
  const specs = captureSpecs(rule, match, kind)
  if (specs.length === 0) {
    push(context, match[0], baseScopes, start)
    return
  }

  const offsets: Array<{ group: number; start: number; end: number; spec: string | CaptureRule }> = []
  let cursor = 0
  // Capture offsets are relative to the match; compute them by walking the match.
  for (const { group, spec } of specs) {
    const value = match[group]!
    const relative = match[0].indexOf(value, cursor)
    if (relative === -1) continue
    offsets.push({ group, start: relative, end: relative + value.length, spec })
    cursor = relative + value.length
  }
  offsets.sort((a, b) => a.start - b.start)

  let position = 0
  for (const capture of offsets) {
    if (capture.start > position) {
      push(context, match[0].slice(position, capture.start), baseScopes, start + position)
    }
    const value = match[0].slice(capture.start, capture.end)
    const captureStart = start + capture.start
    if (typeof capture.spec === "string") {
      push(context, value, [...baseScopes, capture.spec], captureStart)
    } else {
      const captureScopes = capture.spec.name ? [...baseScopes, capture.spec.name] : baseScopes
      if (capture.spec.patterns && depth < MAX_DEPTH) {
        const nested = context.resolver.flatten(capture.spec.patterns, grammar)
        scanRange(nested, grammar, value, 0, null, captureScopes, context, depth + 1, captureStart)
      } else {
        push(context, value, captureScopes, captureStart)
      }
    }
    position = capture.end
  }
  if (position < match[0].length) {
    push(context, match[0].slice(position), baseScopes, start + position)
  }
  void end
}

interface EndMatcher {
  pattern: string
}

function scanRange(
  rules: readonly Rule[],
  grammar: Grammar,
  text: string,
  startPosition: number,
  end: EndMatcher | null,
  scopes: readonly string[],
  context: ScanContext,
  depth: number,
  baseOffset = 0,
): number {
  let position = startPosition
  while (position < text.length) {
    if (end) {
      const endMatch = execAt(end.pattern, text, position)
      if (endMatch) return position
    }
    let matched = false
    for (const rule of rules) {
      if (rule.match) {
        const match = execAt(rule.match, text, position)
        if (!match) continue
        emitCaptured(match, rule, "match", text, scopes, context, grammar, depth)
        position += match[0].length
        matched = true
        break
      }
      if (rule.begin) {
        const match = execAt(rule.begin, text, position)
        if (!match) continue
        emitCaptured(match, rule, "begin", text, scopes, context, grammar, depth)
        position += match[0].length
        const contentScopes = rule.contentName ? [...scopes, rule.contentName] : rule.name ? [...scopes, rule.name] : [...scopes]
        if (depth >= MAX_DEPTH) {
          const rest = text.slice(position)
          push(context, rest, contentScopes, baseOffset + position)
          return text.length
        }
        const nested = context.resolver.patternsFor(rule, grammar)
        const endMatcher = rule.end ? { pattern: rule.end } : null
        const stopped = scanRange(nested, grammar, text, position, endMatcher, contentScopes, context, depth + 1, baseOffset)
        position = stopped
        if (endMatcher) {
          const endMatch = execAt(endMatcher.pattern, text, position)
          if (endMatch) {
            emitCaptured(endMatch, rule, "end", text, scopes, context, grammar, depth)
            position += endMatch[0].length
          } else {
            position = text.length
          }
        }
        matched = true
        break
      }
    }
    if (matched) continue
    push(context, text[position]!, scopes, baseOffset + position)
    position++
  }
  return position
}

/** Tokenize `code` into raw scoped tokens. */
export function tokenizeRaw(code: string, grammar: Grammar, resolver: RuleResolver): RawToken[] {
  const context: ScanContext = { resolver, out: [] }
  const rules = resolver.flatten(grammar.patterns, grammar)
  scanRange(rules, grammar, code, 0, null, [grammar.scopeName], context, 0)
  return context.out
}
