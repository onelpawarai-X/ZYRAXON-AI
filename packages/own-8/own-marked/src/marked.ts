// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Lexer } from "./lexer"
import { Renderer } from "./renderer"
import { defaultOptions, MarkdownMetrics, type MarkedOptions, type Token, type TokenizerExtension, type TokensList } from "./types"

export interface MarkedExtension {
  readonly extensions?: readonly TokenizerExtension[]
  readonly renderer?: Readonly<Record<string, (token: Token) => string>>
  readonly name?: string
  readonly level?: "block" | "inline"
  readonly tokenizer?: (src: string, tokens: Token[]) => Token | undefined
  readonly renderer_?: (token: Token) => string
}

export interface StreamChunk {
  /** HTML for everything that is final. */
  readonly stableHtml: string
  /** HTML for the tail that may still change. */
  readonly unstableHtml: string
  /** Stable plus unstable HTML. */
  readonly html: string
  readonly stableLength: number
  readonly pending: boolean
}

function fenceStateAt(text: string): { boundary: number; inFence: boolean } {
  const lines = text.split("\n")
  let inFence = false
  let fenceMarker = ""
  let boundary = 0
  let offset = 0
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!
    const trimmed = line.trimStart()
    const match = /^(`{3,}|~{3,})/.exec(trimmed)
    if (match) {
      const marker = match[1]!
      if (!inFence) {
        inFence = true
        fenceMarker = marker
      } else if (marker[0] === fenceMarker[0] && marker.length >= fenceMarker.length) {
        inFence = false
        fenceMarker = ""
      }
    }
    offset += line.length + 1
    if (!inFence && line.trim() === "") boundary = Math.min(offset, text.length)
  }
  return { boundary, inFence }
}

export class Marked {
  defaults: MarkedOptions
  readonly metrics?: MarkdownMetrics
  readonly #blockExtensions: TokenizerExtension[] = []
  readonly #inlineExtensions: TokenizerExtension[] = []
  readonly #renderers = new Map<string, (token: Token) => string>()

  constructor(defaults: Partial<MarkedOptions> = {}, metrics?: MarkdownMetrics) {
    this.defaults = { ...defaultOptions, ...defaults }
    this.metrics = metrics
  }

  setOptions(options: Partial<MarkedOptions>): this {
    this.defaults = { ...this.defaults, ...options }
    return this
  }

  /** Register an extension, either marked-style or a bare tokenizer. */
  use(extension: MarkedExtension | TokenizerExtension): this {
    const candidate = extension as MarkedExtension & Partial<TokenizerExtension>
    if (candidate.extensions) {
      for (const item of candidate.extensions) this.#addTokenizer(item)
    }
    if (candidate.renderer && typeof candidate.renderer === "object") {
      for (const [type, renderer] of Object.entries(candidate.renderer)) {
        if (typeof renderer === "function") this.#renderers.set(type, renderer as (token: Token) => string)
      }
    }
    const renderer: ((token: Token) => string) | undefined =
      typeof candidate.renderer === "function" ? (candidate.renderer as (token: Token) => string) : candidate.renderer_
    if (candidate.name && candidate.level && candidate.tokenizer) {
      this.#addTokenizer({
        name: candidate.name,
        level: candidate.level,
        tokenizer: candidate.tokenizer,
        ...(candidate.start ? { start: candidate.start } : {}),
        ...(renderer ? { renderer } : {}),
      })
    } else if (candidate.name && renderer) {
      this.#renderers.set(candidate.name, renderer)
    }
    return this
  }

  #addTokenizer(extension: TokenizerExtension): void {
    const list = extension.level === "block" ? this.#blockExtensions : this.#inlineExtensions
    if (!list.some((item) => item.name === extension.name)) list.push(extension)
    if (extension.renderer) this.#renderers.set(extension.name, extension.renderer)
  }

  lexer(src: string, options: Partial<MarkedOptions> = {}): TokensList {
    const lexer = new Lexer({ ...this.defaults, ...options }, this.metrics)
    lexer.blockExtensions.push(...this.#blockExtensions)
    lexer.inlineExtensions.push(...this.#inlineExtensions)
    return lexer.lex(src)
  }

  parser(tokens: readonly Token[], options: Partial<MarkedOptions> = {}): string {
    const renderer = new Renderer({ ...this.defaults, ...options })
    for (const [type, render] of this.#renderers) renderer.addExtension(type, render)
    return renderer.render(tokens)
  }

  parse(src: string, options: Partial<MarkedOptions> = {}): string {
    const started = performance.now()
    const tokens = this.lexer(src, options)
    const html = this.parser(tokens, options)
    if (this.metrics) this.metrics.durationMs += performance.now() - started
    return html
  }

  /** API parity with marked; parsing itself is synchronous. */
  async parseAsync(src: string, options: Partial<MarkedOptions> = {}): Promise<string> {
    return this.parse(src, options)
  }

  parseInline(src: string, options: Partial<MarkedOptions> = {}): string {
    const lexer = new Lexer({ ...this.defaults, ...options }, this.metrics)
    lexer.inlineExtensions.push(...this.#inlineExtensions)
    const tokens = lexer.lexInline(src)
    const renderer = new Renderer({ ...this.defaults, ...options })
    for (const [type, render] of this.#renderers) renderer.addExtension(type, render)
    return renderer.render(tokens)
  }

  /** Walk every token (depth first) with the lexer's resolved references. */
  walkTokens(src: string, callback: (token: Token) => void): TokensList {
    const tokens = this.lexer(src)
    const walk = (list: readonly Token[]): void => {
      for (const token of list) {
        callback(token)
        if (token.items) walk(token.items)
        if (token.header) walk(token.header)
        if (token.rows) for (const row of token.rows) walk(row)
        if (token.tokens) walk(token.tokens)
      }
    }
    walk(tokens)
    return tokens
  }
}

/** Incremental Markdown renderer for token streams. */
export class MarkdownStream {
  readonly #marked: Marked
  readonly #options: Partial<MarkedOptions>
  #buffer = ""
  #stable = ""
  #html = ""

  constructor(marked: Marked, options: Partial<MarkedOptions> = {}) {
    this.#marked = marked
    this.#options = options
  }

  get text(): string {
    return this.#buffer
  }

  get html(): string {
    return this.#html
  }

  get stableHtml(): string {
    return this.#stable
  }

  write(chunk: string): StreamChunk {
    this.#buffer += chunk
    if (this.#marked.metrics) this.#marked.metrics.streamWrites++
    const { boundary } = fenceStateAt(this.#buffer)
    const stableText = this.#buffer.slice(0, boundary)
    const pendingText = this.#buffer.slice(boundary)
    if (stableText.length > 0) this.#stable = this.#marked.parse(stableText, this.#options)
    const unstable = pendingText.trim().length > 0 ? this.#marked.parse(pendingText, this.#options) : ""
    this.#html = this.#stable + unstable
    return {
      stableHtml: this.#stable,
      unstableHtml: unstable,
      html: this.#html,
      stableLength: boundary,
      pending: pendingText.trim().length > 0,
    }
  }

  /** Flush everything, including the pending tail. */
  end(): StreamChunk {
    const boundary = this.#buffer.length
    this.#stable = this.#marked.parse(this.#buffer, this.#options)
    this.#html = this.#stable
    return { stableHtml: this.#stable, unstableHtml: "", html: this.#html, stableLength: boundary, pending: false }
  }
}

export const marked = new Marked()

export function parse(src: string, options?: Partial<MarkedOptions>): string {
  return marked.parse(src, options)
}

export function parseInline(src: string, options?: Partial<MarkedOptions>): string {
  return marked.parseInline(src, options)
}

export function use(extension: MarkedExtension | TokenizerExtension): Marked {
  return marked.use(extension)
}

export { MarkdownMetrics, defaultOptions }
export type { MarkedOptions, Token, TokenizerExtension, TokensList }
