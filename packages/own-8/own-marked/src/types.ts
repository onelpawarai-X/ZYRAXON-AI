// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Token and option types shared by the lexer, parser and extensions. */

export interface Token {
  type: string
  raw: string
  text?: string
  tokens?: Token[]
  depth?: number
  lang?: string
  meta?: string
  codeBlockStyle?: "indented" | "fenced"
  ordered?: boolean
  start?: number
  loose?: boolean
  task?: boolean
  checked?: boolean
  items?: Token[]
  header?: Token[]
  rows?: Token[][]
  align?: Array<"left" | "center" | "right" | null>
  href?: string
  title?: string | null
  headerIds?: string
  block?: boolean
  [key: string]: unknown
}

export interface TokensList extends Array<Token> {
  links: Record<string, LinkReference>
}

export interface LinkReference {
  href: string
  title: string | null
}

export interface MarkedOptions {
  gfm: boolean
  breaks: boolean
  headerIds: boolean
  headerPrefix: string
  mangle: boolean
  smartypants: boolean
  xhtml: boolean
  baseUrl?: string
  silent: boolean
  sanitize?: (html: string) => string
  highlight?: (code: string, lang: string) => string | null
}

export interface TokenizerExtension {
  readonly name: string
  readonly level: "block" | "inline"
  readonly start?: (src: string) => number | undefined
  readonly tokenizer: (src: string, tokens: Token[]) => Token | undefined
  readonly renderer?: (token: Token) => string
  readonly childTokens?: string[]
}

export interface MarkdownMetricsSnapshot {
  blocks: number
  inlines: number
  tokens: number
  links: number
  durationMs: number
  streamWrites: number
}

export class MarkdownMetrics {
  blocks = 0
  inlines = 0
  tokens = 0
  links = 0
  durationMs = 0
  streamWrites = 0

  snapshot(): MarkdownMetricsSnapshot {
    return {
      blocks: this.blocks,
      inlines: this.inlines,
      tokens: this.tokens,
      links: this.links,
      durationMs: this.durationMs,
      streamWrites: this.streamWrites,
    }
  }

  reset(): void {
    this.blocks = 0
    this.inlines = 0
    this.tokens = 0
    this.links = 0
    this.durationMs = 0
    this.streamWrites = 0
  }
}

export const defaultOptions: MarkedOptions = {
  gfm: true,
  breaks: false,
  headerIds: true,
  headerPrefix: "",
  mangle: true,
  smartypants: false,
  xhtml: false,
  silent: false,
}
