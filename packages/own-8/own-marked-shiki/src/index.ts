// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Syntax highlighting for fenced code in own-marked, powered by own-shiki.
 *
 * Falls back to plaintext for unknown languages and escapes code when no
 * highlighter is supplied, so a missing grammar can never break rendering.
 */

import type { MarkedExtension, Token } from "@zyraxon-ai/own-marked"
import { escapeHtml, type Highlighter, type HighlightMetrics, type ShikiTransformer } from "@zyraxon-ai/own-shiki"

export interface MarkedShikiOptions {
  readonly highlighter: Highlighter
  readonly theme: string
  /** Map fence languages to loaded grammar names. */
  readonly langs?: Readonly<Record<string, string>>
  readonly transformers?: readonly ShikiTransformer[]
  /** Add `language-<lang>` to the generated `<pre>`. Default true. */
  readonly addLanguageClass?: boolean
  readonly fallbackLang?: string
  readonly metrics?: HighlightMetrics
}

export interface ShikiRenderResult {
  readonly html: string
  readonly lang: string
  readonly highlighted: boolean
}

/** Render one code block with the highlighter, falling back to escaped text. */
export function renderCodeBlock(code: string, lang: string, options: MarkedShikiOptions): ShikiRenderResult {
  const mapped = options.langs?.[lang] ?? lang
  const fallback = options.fallbackLang ?? "plaintext"
  const candidates = [mapped, fallback].filter((candidate): candidate is string => Boolean(candidate))
  for (const candidate of candidates) {
    let grammar
    try {
      grammar = options.highlighter.getGrammar(candidate)
    } catch {
      continue
    }
    const html = options.highlighter.codeToHtml(code, {
      lang: grammar.name,
      theme: options.theme,
      ...(options.transformers ? { transformers: options.transformers } : {}),
    })
    const withLanguage =
      options.addLanguageClass === false || !lang
        ? html
        : html.replace('<pre class="shiki', `<pre class="language-${escapeAttribute(lang)} shiki`)
    return { html: withLanguage, lang: grammar.name, highlighted: true }
  }
  return {
    html: `<pre><code${lang ? ` class="language-${escapeAttribute(lang)}"` : ""}>${escapeHtml(code)}</code></pre>`,
    lang: "plaintext",
    highlighted: false,
  }
}

function escapeAttribute(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!)
}

/** Create a marked extension that highlights fenced code with own-shiki. */
export function shikiExtension(options: MarkedShikiOptions): MarkedExtension {
  const render = (token: Token): string => {
    const result = renderCodeBlock(token.text ?? "", token.lang ?? "", options)
    return `${result.html}\n`
  }
  return { renderer: { code: render } }
}

/** Marked option helper: `highlight` callback backed by own-shiki. */
export function shikiHighlight(options: MarkedShikiOptions): (code: string, lang: string) => string | null {
  return (code, lang) => {
    const result = renderCodeBlock(code, lang, options)
    if (!result.highlighted) return null
    const inner = /<code[^>]*>([\s\S]*)<\/code>/.exec(result.html)
    return inner ? inner[1]!.replace(/\n$/, "") : null
  }
}
