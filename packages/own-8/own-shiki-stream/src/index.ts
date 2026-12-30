// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Incremental streaming highlighter.
 *
 * A stream is split into a stable prefix (all lines that have been terminated
 * by a newline) and a single unstable tail. Only the tail is re-tokenized on
 * each chunk, so cost stays proportional to the newest line instead of the
 * whole document.
 */

import type { Highlighter, HighlightMetrics, ShikiTransformer, ThemedToken } from "@zyraxon-ai/own-shiki"
import { escapeHtml, tokensToHtml } from "@zyraxon-ai/own-shiki"

export interface StreamHighlighterOptions {
  readonly highlighter: Highlighter
  readonly lang: string
  readonly theme: string
  readonly transformers?: readonly ShikiTransformer[]
  readonly metrics?: StreamMetrics
}

export interface StreamUpdate {
  /** Lines that became stable with this chunk. */
  readonly stableLines: ThemedToken[][]
  /** Tokens of the trailing, still-mutating line. */
  readonly unstableTokens: ThemedToken[]
  /** Full HTML for the stream so far. */
  readonly html: string
  readonly stableLineCount: number
}

export interface StreamMetricsSnapshot {
  chunks: number
  tokenizations: number
  stableLines: number
  reusedLines: number
  characters: number
  durationMs: number
}

export class StreamMetrics {
  chunks = 0
  tokenizations = 0
  stableLines = 0
  reusedLines = 0
  characters = 0
  durationMs = 0

  snapshot(): StreamMetricsSnapshot {
    return {
      chunks: this.chunks,
      tokenizations: this.tokenizations,
      stableLines: this.stableLines,
      reusedLines: this.reusedLines,
      characters: this.characters,
      durationMs: this.durationMs,
    }
  }

  reset(): void {
    this.chunks = 0
    this.tokenizations = 0
    this.stableLines = 0
    this.reusedLines = 0
    this.characters = 0
    this.durationMs = 0
  }
}

export class StreamHighlighter {
  readonly #highlighter: Highlighter
  readonly #lang: string
  readonly #theme: string
  readonly #transformers?: readonly ShikiTransformer[]
  readonly metrics?: StreamMetrics
  #buffer = ""
  #stable: ThemedToken[][] = []
  #unstable: ThemedToken[] = []
  #emittedStable = 0
  #ended = false

  constructor(options: StreamHighlighterOptions) {
    this.#highlighter = options.highlighter
    this.#lang = options.lang
    this.#theme = options.theme
    this.#transformers = options.transformers
    this.metrics = options.metrics
  }

  get text(): string {
    return this.#buffer
  }

  get stableLineCount(): number {
    return this.#stable.length
  }

  get tokens(): ThemedToken[][] {
    return this.#unstable.length > 0 ? [...this.#stable, this.#unstable] : [...this.#stable]
  }

  /** Append a chunk and return the newly stable lines plus the live tail. */
  write(chunk: string): StreamUpdate {
    if (this.#ended) throw new Error("stream already ended")
    const started = performance.now()
    this.#buffer += chunk
    if (this.metrics) {
      this.metrics.chunks++
      this.metrics.characters += chunk.length
    }
    this.#retokenize()
    if (this.metrics) this.metrics.durationMs += performance.now() - started
    return this.#update()
  }

  /** Flush the trailing line and mark the stream complete. */
  end(): StreamUpdate {
    if (this.#ended) return this.#update()
    this.#ended = true
    if (this.#unstable.length > 0) {
      this.#stable = [...this.#stable, this.#unstable]
      this.#unstable = []
    }
    return this.#update()
  }

  #retokenize(): void {
    const lines = this.#buffer.split("\n")
    const hasTrailingNewline = this.#buffer.endsWith("\n")
    // Everything except the final segment is stable once a newline exists.
    const stableTexts = lines.slice(0, -1)
    const unstableText = hasTrailingNewline ? "" : lines[lines.length - 1] ?? ""

    const baseOffset = stableTexts.length > 0 ? stableTexts.join("\n").length + 1 : 0
    const previousStable = this.#stable.length
    if (stableTexts.length > 0) {
      const code = stableTexts.join("\n")
      const { tokens } = this.#highlighter.codeToTokens(code, {
        lang: this.#lang,
        theme: this.#theme,
        ...(this.#transformers ? { transformers: this.#transformers } : {}),
      })
      this.#stable = tokens.map((line) => line.slice())
      if (this.metrics) {
        this.metrics.tokenizations++
        this.metrics.reusedLines += Math.min(previousStable, tokens.length)
      }
    }
    if (unstableText.length > 0 || !hasTrailingNewline) {
      const { tokens } = this.#highlighter.codeToTokens(unstableText, {
        lang: this.#lang,
        theme: this.#theme,
        ...(this.#transformers ? { transformers: this.#transformers } : {}),
      })
      const tail = tokens[0] ?? []
      this.#unstable = tail.map((token) => ({ ...token, offset: token.offset + baseOffset }))
      if (this.metrics) this.metrics.tokenizations++
    } else {
      this.#unstable = []
    }
  }

  #update(): StreamUpdate {
    const newStable = this.#stable.slice(this.#emittedStable)
    this.#emittedStable = this.#stable.length
    if (this.metrics) this.metrics.stableLines += newStable.length
    return {
      stableLines: newStable,
      unstableTokens: this.#unstable,
      html: this.toHtml(),
      stableLineCount: this.#stable.length,
    }
  }

  toHtml(): string {
    const lines = this.tokens
    const rendered = lines.map((line, index) => {
      const content = line
        .map((token) => {
          const style: string[] = []
          if (token.color) style.push(`color:${token.color}`)
          if (token.fontStyle && token.fontStyle & 1) style.push("font-style:italic")
          if (token.fontStyle && token.fontStyle & 2) style.push("font-weight:bold")
          if (token.fontStyle && token.fontStyle & 4) style.push("text-decoration:underline")
          const html = escapeHtml(token.content)
          return style.length > 0 ? `<span style="${style.join(";")}">${html}</span>` : html
        })
        .join("")
      const isLast = index === lines.length - 1
      const newline = isLast ? "" : "\n"
      const stableClass = isLast ? "line line-unstable" : "line line-stable"
      return `<span class="${stableClass}">${content}${newline}</span>`
    })
    return `<pre class="shiki ${this.#theme}" tabindex="0"><code>${rendered.join("")}</code></pre>`
  }

  /** Final HTML with all lines marked stable. */
  toFinalHtml(): string {
    const html = tokensToHtml(this.tokens, { theme: this.#theme })
    return html
  }
}

export function createStreamHighlighter(options: StreamHighlighterOptions): StreamHighlighter {
  return new StreamHighlighter(options)
}

/** Highlight an async iterable of chunks, yielding an update per chunk. */
export async function* highlightStream(
  source: AsyncIterable<string> | Iterable<string>,
  options: StreamHighlighterOptions,
): AsyncGenerator<StreamUpdate> {
  const stream = new StreamHighlighter(options)
  for await (const chunk of source as AsyncIterable<string>) {
    yield stream.write(chunk)
  }
  yield stream.end()
}

/** Convenience wrapper: highlight a whole string in chunk-sized pieces. */
export function highlightChunked(
  text: string,
  options: StreamHighlighterOptions,
  chunkSize = 16,
): { updates: StreamUpdate[]; html: string; tokens: ThemedToken[][] } {
  const stream = new StreamHighlighter(options)
  const updates: StreamUpdate[] = []
  for (let index = 0; index < text.length; index += chunkSize) {
    updates.push(stream.write(text.slice(index, index + chunkSize)))
  }
  updates.push(stream.end())
  return { updates, html: stream.toFinalHtml(), tokens: stream.tokens }
}

export type { HighlightMetrics, ThemedToken }
