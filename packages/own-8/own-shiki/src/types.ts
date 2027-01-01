// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Shared types for the highlighter. */

export interface TokenStyle {
  readonly color?: string
  readonly background?: string
  readonly fontStyle?: number
  readonly bold?: boolean
  readonly italic?: boolean
  readonly underline?: boolean
}

export interface ThemedToken {
  readonly content: string
  readonly offset: number
  readonly color?: string
  readonly fontStyle?: number
  /** Extra CSS classes, used by transformers (word highlight, diffs). */
  readonly className?: string
  readonly scopes: readonly string[]
}

export interface ThemeColorSetting {
  readonly scope?: string | readonly string[]
  readonly settings: TokenStyle
}

export interface ThemeRegistration {
  readonly name: string
  readonly type: "dark" | "light"
  readonly fg?: string
  readonly bg?: string
  readonly colors?: Readonly<Record<string, string>>
  readonly tokenColors?: readonly ThemeColorSetting[]
}

export interface Theme {
  readonly name: string
  readonly type: "dark" | "light"
  readonly fg: string
  readonly bg: string
  readonly colors: Readonly<Record<string, string>>
  readonly rules: ReadonlyArray<{ scopes: readonly string[]; style: TokenStyle }>
}

export interface CaptureRule {
  readonly name?: string
  readonly patterns?: readonly Rule[]
  readonly contentName?: string
}

export interface Rule {
  readonly match?: string
  readonly begin?: string
  readonly end?: string
  readonly while?: string
  readonly name?: string
  readonly contentName?: string
  readonly captures?: Readonly<Record<string, string | CaptureRule>>
  readonly beginCaptures?: Readonly<Record<string, string | CaptureRule>>
  readonly endCaptures?: Readonly<Record<string, string | CaptureRule>>
  readonly patterns?: readonly Rule[]
  readonly include?: string
  readonly applyEndPatternLast?: boolean
  readonly lineSafe?: boolean
}

export interface Grammar {
  readonly name: string
  readonly scopeName: string
  readonly aliases?: readonly string[]
  readonly patterns: readonly Rule[]
  readonly repository?: Readonly<Record<string, Rule | readonly Rule[]>>
  /** True when a line can be tokenized without knowledge of previous lines. */
  readonly lineSafe?: boolean
  readonly embeddedLangs?: readonly string[]
}

export interface TokenizeOptions {
  readonly lang: string
  readonly theme: string
  /** Optional transformers applied to tokens before theme resolution. */
  readonly transformers?: readonly ShikiTransformer[]
}

export interface CodeToTokensResult {
  readonly tokens: ThemedToken[][]
  readonly fg: string
  readonly bg: string
  readonly themeName: string
  readonly lang: string
}

export interface ShikiTransformer {
  readonly name?: string
  pre?(node: { className: string[]; style: Record<string, string>; content: string }, context: TransformerContext): void
  code?(node: { className: string[]; style: Record<string, string>; content: string }, context: TransformerContext): void
  line?(node: { className: string[]; style: Record<string, string>; index: number }, context: TransformerContext): void
  token?(
    token: ThemedToken,
    line: ThemedToken[],
    lineIndex: number,
    context: TransformerContext,
  ): ThemedToken | ThemedToken[] | void
  postprocess?(html: string, context: TransformerContext): string
}

export interface TransformerContext {
  readonly code: string
  readonly lang: string
  readonly theme: string
  readonly options: Record<string, unknown>
  readonly meta: Record<string, string | boolean>
  readonly lines: ThemedToken[][]
}

export interface HighlighterOptions {
  readonly themes: readonly (ThemeRegistration | Theme)[]
  readonly langs: readonly (Grammar | string)[]
  readonly cache?: boolean
  readonly metrics?: HighlightMetrics
}

export interface HighlightMetricsSnapshot {
  tokenizations: number
  cacheHits: number
  cacheMisses: number
  tokens: number
  lines: number
  durationMs: number
}

export class HighlightMetrics {
  tokenizations = 0
  cacheHits = 0
  cacheMisses = 0
  tokens = 0
  lines = 0
  durationMs = 0

  snapshot(): HighlightMetricsSnapshot {
    return {
      tokenizations: this.tokenizations,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      tokens: this.tokens,
      lines: this.lines,
      durationMs: this.durationMs,
    }
  }

  reset(): void {
    this.tokenizations = 0
    this.cacheHits = 0
    this.cacheMisses = 0
    this.tokens = 0
    this.lines = 0
    this.durationMs = 0
  }
}

export interface CodeToHtmlOptions {
  readonly lang: string
  readonly theme: string
  readonly transformers?: readonly ShikiTransformer[]
  readonly meta?: Record<string, string | boolean>
  readonly options?: Record<string, unknown>
}

export interface Highlighter {
  codeToTokens(code: string, options: { lang: string; theme: string; transformers?: readonly ShikiTransformer[] }): CodeToTokensResult
  codeToHtml(code: string, options: CodeToHtmlOptions): string
  loadLanguage(lang: Grammar | string): void
  loadTheme(theme: ThemeRegistration | Theme): void
  getLoadedLanguages(): string[]
  getLoadedThemes(): string[]
  getTheme(name: string): Theme
  getGrammar(name: string): Grammar
  dispose(): void
}
