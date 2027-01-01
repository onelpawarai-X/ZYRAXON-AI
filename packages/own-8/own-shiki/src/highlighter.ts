// Copyright (c) 2027 onelpawarai. All rights reserved.

import { bundledGrammars, grammarFor } from "./grammars"
import { bundledThemeNames, bundledThemes, fontStyleCode, normalizeTheme, resolveStyle } from "./themes"
import { RuleResolver, tokenizeRaw } from "./tokenizer"
import type {
  CodeToHtmlOptions,
  CodeToTokensResult,
  Grammar,
  HighlightMetrics,
  Highlighter,
  HighlighterOptions,
  ShikiTransformer,
  Theme,
  ThemeRegistration,
  ThemedToken,
  TransformerContext,
} from "./types"

export class HighlightError extends Error {
  override name = "HighlightError"
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char]!)
}

function styleAttribute(token: ThemedToken): string {
  const declarations: string[] = []
  if (token.color) declarations.push(`color:${token.color}`)
  const fontStyle = token.fontStyle ?? 0
  if (fontStyle & 1) declarations.push("font-style:italic")
  if (fontStyle & 2) declarations.push("font-weight:bold")
  if (fontStyle & 4) declarations.push("text-decoration:underline")
  return declarations.join(";")
}

/** Merge adjacent tokens that would render identically. */
function mergeTokens(tokens: ThemedToken[]): ThemedToken[] {
  const out: ThemedToken[] = []
  for (const token of tokens) {
    const last = out[out.length - 1]
    const sameScopes = last !== undefined && last.scopes.length === token.scopes.length && last.scopes.every((scope, index) => scope === token.scopes[index])
    if (last && sameScopes && last.color === token.color && last.fontStyle === token.fontStyle && last.offset + last.content.length === token.offset) {
      out[out.length - 1] = { ...last, content: last.content + token.content }
      continue
    }
    out.push(token)
  }
  return out
}

function splitLines(tokens: ThemedToken[]): ThemedToken[][] {
  const lines: ThemedToken[][] = [[]]
  for (const token of tokens) {
    const parts = token.content.split("\n")
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) lines.push([])
      const part = parts[i]!
      if (part.length === 0) continue
      lines[lines.length - 1]!.push({ ...token, content: part })
    }
  }
  return lines
}

export class HighlighterImpl implements Highlighter {
  readonly #grammars = new Map<string, Grammar>()
  readonly #themes = new Map<string, Theme>()
  readonly #resolver: RuleResolver
  readonly #cache = new Map<string, ThemedToken[][]>()
  readonly #cacheEnabled: boolean
  readonly metrics?: HighlightMetrics

  constructor(options: HighlighterOptions) {
    this.#cacheEnabled = options.cache ?? true
    this.metrics = options.metrics
    for (const grammar of Object.values(bundledGrammars)) this.#registerGrammar(grammar)
    for (const lang of options.langs) this.loadLanguage(lang)
    this.#resolver = new RuleResolver(this.#grammars)
    for (const name of bundledThemeNames) this.#registerTheme(bundledThemes[name]!)
    for (const theme of options.themes) this.loadTheme(theme)
  }

  #registerGrammar(grammar: Grammar): void {
    this.#grammars.set(grammar.name, grammar)
    for (const alias of grammar.aliases ?? []) this.#grammars.set(alias, grammar)
  }

  #registerTheme(theme: ThemeRegistration): void {
    this.#themes.set(theme.name, normalizeTheme(theme))
  }

  loadLanguage(lang: Grammar | string): void {
    if (typeof lang === "string") {
      const grammar = grammarFor(lang)
      if (!grammar) throw new HighlightError(`Unknown language: ${lang}`)
      this.#registerGrammar(grammar)
      return
    }
    this.#registerGrammar(lang)
  }

  loadTheme(theme: ThemeRegistration | Theme): void {
    const normalized = normalizeTheme(theme)
    this.#themes.set(normalized.name, normalized)
  }

  getLoadedLanguages(): string[] {
    return [...new Set([...this.#grammars.values()].map((grammar) => grammar.name))]
  }

  getLoadedThemes(): string[] {
    return [...this.#themes.keys()]
  }

  getTheme(name: string): Theme {
    const theme = this.#themes.get(name)
    if (!theme) throw new HighlightError(`Unknown theme: ${name}`)
    return theme
  }

  getGrammar(name: string): Grammar {
    const grammar = this.#grammars.get(name)
    if (!grammar) throw new HighlightError(`Unknown language: ${name}`)
    return grammar
  }

  codeToTokens(
    code: string,
    options: { lang: string; theme: string; transformers?: readonly ShikiTransformer[] },
  ): CodeToTokensResult {
    const started = performance.now()
    const grammar = this.getGrammar(options.lang)
    const theme = this.getTheme(options.theme)
    const cacheKey = `${grammar.name}\u0000${theme.name}\u0000${code}`
    let tokens: ThemedToken[][]

    const cached = this.#cacheEnabled && !options.transformers?.length ? this.#cache.get(cacheKey) : undefined
    if (cached) {
      tokens = cached
      if (this.metrics) this.metrics.cacheHits++
    } else {
      if (this.metrics) {
        if (this.#cacheEnabled) this.metrics.cacheMisses++
        this.metrics.tokenizations++
      }
      const raw = tokenizeRaw(code, grammar, this.#resolver)
      const themed: ThemedToken[] = raw.map((token) => {
        const style = resolveStyle(theme, token.scopes)
        const fontStyle = fontStyleCode(style)
        return {
          content: token.content,
          offset: token.offset,
          scopes: token.scopes,
          ...(style.color ? { color: style.color } : {}),
          ...(fontStyle ? { fontStyle } : {}),
        }
      })
      tokens = splitLines(themed).map(mergeTokens)
      if (this.#cacheEnabled && !options.transformers?.length) this.#cache.set(cacheKey, tokens)
    }

    if (options.transformers?.length) {
      tokens = applyTokenTransformers(tokens, options.transformers, {
        code,
        lang: grammar.name,
        theme: theme.name,
        options: {},
        meta: {},
        lines: tokens,
      })
    }

    if (this.metrics) {
      this.metrics.lines += tokens.length
      for (const line of tokens) this.metrics.tokens += line.length
      this.metrics.durationMs += performance.now() - started
    }

    return { tokens, fg: theme.fg, bg: theme.bg, themeName: theme.name, lang: grammar.name }
  }

  codeToHtml(code: string, options: CodeToHtmlOptions): string {
    const grammar = this.getGrammar(options.lang)
    const theme = this.getTheme(options.theme)
    const { tokens } = this.codeToTokens(code, {
      lang: grammar.name,
      theme: theme.name,
      ...(options.transformers ? { transformers: options.transformers } : {}),
    })
    const context: TransformerContext = {
      code,
      lang: grammar.name,
      theme: theme.name,
      options: options.options ?? {},
      meta: options.meta ?? {},
      lines: tokens,
    }
    const pre = { className: ["shiki", theme.name], style: { "background-color": theme.bg, color: theme.fg } as Record<string, string>, content: "" }
    for (const transformer of options.transformers ?? []) transformer.pre?.(pre, context)

    const renderedLines: string[] = []
    for (let index = 0; index < tokens.length; index++) {
      const lineNode = { className: ["line"], style: {} as Record<string, string>, index }
      for (const transformer of options.transformers ?? []) transformer.line?.(lineNode, context)
      const line = tokens[index] ?? []
      const content = line.map((token) => tokenToHtml(token)).join("")
      const newline = index < tokens.length - 1 ? "\n" : ""
      const classAttribute = lineNode.className.length > 0 ? ` class="${lineNode.className.join(" ")}"` : ""
      const styleEntries = Object.entries(lineNode.style)
      const styleAttributeValue = styleEntries.length > 0 ? ` style="${styleEntries.map(([key, value]) => `${key}:${value}`).join(";")}"` : ""
      renderedLines.push(`<span${classAttribute}${styleAttributeValue}>${content}${newline}</span>`)
    }

    const codeNode = { className: [], style: {} as Record<string, string>, content: renderedLines.join("") }
    for (const transformer of options.transformers ?? []) transformer.code?.(codeNode, context)
    const codeClass = codeNode.className.length > 0 ? ` class="${codeNode.className.join(" ")}"` : ""
    const codeStyle = Object.keys(codeNode.style).length > 0
      ? ` style="${Object.entries(codeNode.style).map(([key, value]) => `${key}:${value}`).join(";")}"`
      : ""
    const preClass = pre.className.length > 0 ? ` class="${pre.className.join(" ")}"` : ""
    const preStyle = Object.keys(pre.style).length > 0
      ? ` style="${Object.entries(pre.style).map(([key, value]) => `${key}:${value}`).join(";")}"`
      : ""

    let html = `<pre${preClass}${preStyle} tabindex="0"><code${codeClass}${codeStyle}>${codeNode.content}</code></pre>`
    for (const transformer of options.transformers ?? []) {
      if (transformer.postprocess) html = transformer.postprocess(html, context)
    }
    return html
  }

  dispose(): void {
    this.#cache.clear()
    this.#grammars.clear()
    this.#themes.clear()
  }
}

function tokenToHtml(token: ThemedToken): string {
  const style = styleAttribute(token)
  const content = escapeHtml(token.content)
  const classAttribute = token.className ? ` class="${token.className}"` : ""
  if (!style && !classAttribute) return content
  return `<span${classAttribute}${style ? ` style="${style}"` : ""}>${content}</span>`
}

function applyTokenTransformers(
  tokens: ThemedToken[][],
  transformers: readonly ShikiTransformer[],
  context: TransformerContext,
): ThemedToken[][] {
  const result: ThemedToken[][] = []
  for (let lineIndex = 0; lineIndex < tokens.length; lineIndex++) {
    const line = tokens[lineIndex]!
    const transformed: ThemedToken[] = []
    for (const token of line) {
      let current: ThemedToken | ThemedToken[] = token
      for (const transformer of transformers) {
        if (!transformer.token) continue
        if (Array.isArray(current)) {
          current = current.flatMap((item) => {
            const next = transformer.token!(item, line, lineIndex, context)
            return next === undefined ? [item] : Array.isArray(next) ? next : [next]
          })
          continue
        }
        const next = transformer.token(current, line, lineIndex, context)
        if (next) current = next
      }
      if (Array.isArray(current)) transformed.push(...current)
      else transformed.push(current)
    }
    result.push(mergeTokens(transformed))
  }
  return result
}

/** Create a highlighter (async for API parity with Shiki's loader). */
export async function createHighlighter(options: HighlighterOptions): Promise<Highlighter> {
  return new HighlighterImpl(options)
}

export function createHighlighterSync(options: HighlighterOptions): Highlighter {
  return new HighlighterImpl(options)
}

export function getSingletonHighlighter(options: HighlighterOptions): Highlighter {
  return new HighlighterImpl(options)
}

export interface IncrementalUpdate {
  readonly tokens: ThemedToken[][]
  readonly changedLines: number
  readonly reusedLines: number
  readonly fullRepaint: boolean
}

/**
 * Incremental highlighter for editor-like workloads.
 *
 * Line-safe grammars reuse both the unchanged prefix and suffix token arrays;
 * grammars with multi-line constructs (strings, comments, fences) re-tokenize
 * the changed window because a line's tokens depend on earlier lines.
 */
export class IncrementalHighlighter {
  readonly #highlighter: Highlighter
  readonly #lang: string
  readonly #theme: string
  #code = ""
  #tokens: ThemedToken[][] = []

  constructor(highlighter: Highlighter, options: { lang: string; theme: string }) {
    this.#highlighter = highlighter
    this.#lang = options.lang
    this.#theme = options.theme
  }

  get code(): string {
    return this.#code
  }

  get tokens(): ThemedToken[][] {
    return this.#tokens
  }

  update(code: string): IncrementalUpdate {
    if (code === this.#code) {
      return { tokens: this.#tokens, changedLines: 0, reusedLines: this.#tokens.length, fullRepaint: false }
    }
    const grammar = this.#highlighter.getGrammar(this.#lang)
    const oldLines = this.#code.split("\n")
    const newLines = code.split("\n")

    if (!grammar.lineSafe) {
      const { tokens } = this.#highlighter.codeToTokens(code, { lang: this.#lang, theme: this.#theme })
      this.#code = code
      this.#tokens = tokens
      return { tokens, changedLines: newLines.length, reusedLines: 0, fullRepaint: true }
    }

    let prefix = 0
    while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++
    let suffix = 0
    while (
      suffix < oldLines.length - prefix &&
      suffix < newLines.length - prefix &&
      oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
    ) {
      suffix++
    }

    const changed = newLines.slice(prefix, newLines.length - suffix)
    const middleCode = changed.join("\n")
    const middle = middleCode.length > 0 || changed.length > 0
      ? this.#highlighter.codeToTokens(middleCode, { lang: this.#lang, theme: this.#theme }).tokens
      : []
    const reusedPrefix = this.#tokens.slice(0, prefix)
    const reusedSuffix = suffix > 0 ? this.#tokens.slice(this.#tokens.length - suffix) : []
    this.#tokens = [...reusedPrefix, ...middle, ...reusedSuffix]
    this.#code = code
    return {
      tokens: this.#tokens,
      changedLines: changed.length,
      reusedLines: prefix + suffix,
      fullRepaint: false,
    }
  }

  toHtml(): string {
    return this.#highlighter.codeToHtml(this.#code, { lang: this.#lang, theme: this.#theme })
  }
}

/** Render already-themed tokens to HTML (used by streaming integrations). */
export function tokensToHtml(
  tokens: readonly ThemedToken[][],
  options: { theme: string; bg?: string; fg?: string; className?: string },
): string {
  const lines = tokens.map((line, index) => {
    const content = line.map(tokenToHtml).join("")
    const newline = index < tokens.length - 1 ? "\n" : ""
    return `<span class="line">${content}${newline}</span>`
  })
  const style = `${options.bg ? `background-color:${options.bg};` : ""}${options.fg ? `color:${options.fg}` : ""}`
  return `<pre class="shiki ${options.className ?? options.theme}"${style ? ` style="${style}"` : ""} tabindex="0"><code>${lines.join("")}</code></pre>`
}

export { bundledGrammars, bundledThemes, grammarFor }
export type { Grammar, Theme, ThemeRegistration, ThemedToken, ShikiTransformer }
