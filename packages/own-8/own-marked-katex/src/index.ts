// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * KaTeX extension for own-marked.
 *
 * Supports `$inline$`, `$$display$$`, `\(inline\)` and `\[display\]`. The
 * tokenizers refuse to match when a closing delimiter is missing so that
 * currency amounts such as "$5 and $10" stay as text.
 */

import type { MarkedExtension, Token, TokenizerExtension } from "@zyraxon-ai/own-marked"
import { renderToString, type KatexOptions } from "@zyraxon-ai/own-katex"

export interface MarkedKatexOptions extends KatexOptions {
  /** Wrap inline math in a span (default) or emit bare HTML. */
  readonly inlineWrapper?: string
  readonly blockWrapper?: string
  readonly className?: string
  /** Allow `\(...\)` / `\[...\]` delimiters. */
  readonly enableBracketDelimiters?: boolean
}

function renderMath(tex: string, displayMode: boolean, options: MarkedKatexOptions): string {
  const html = renderToString(tex, {
    ...options,
    displayMode,
    throwOnError: options.throwOnError ?? false,
    strict: options.strict ?? "ignore",
  })
  const className = options.className ?? "math"
  const mode = displayMode ? "math-display" : "math-inline"
  const tag = displayMode ? "div" : "span"
  return `<${tag} class="${className} ${mode}">${html}</${tag}>`
}

const blockMath: TokenizerExtension = {
  name: "katexBlock",
  level: "block",
  start(src) {
    const match = /\$\$|\\\[/.exec(src)
    return match ? match.index : undefined
  },
  tokenizer(src) {
    const dollar = /^\$\$[ \t]*\n?([\s\S]*?)\n?\$\$[ \t]*(?:\n|$)/.exec(src)
    if (dollar) return { type: "katexBlock", raw: dollar[0], text: dollar[1]!.trim(), display: true }
    const bracket = /^\\\[[ \t]*\n?([\s\S]*?)\n?\\\][ \t]*(?:\n|$)/.exec(src)
    if (bracket) return { type: "katexBlock", raw: bracket[0], text: bracket[1]!.trim(), display: true }
    return undefined
  },
}

const inlineMath: TokenizerExtension = {
  name: "katexInline",
  level: "inline",
  start(src) {
    const match = /\$|\\\(/.exec(src)
    return match ? match.index : undefined
  },
  tokenizer(src) {
    const display = /^\$\$([^\n$]+?)\$\$/.exec(src)
    if (display) return { type: "katexInline", raw: display[0], text: display[1]!.trim(), display: true }
    const bracket = /^\\\(([\s\S]*?)\\\)/.exec(src)
    if (bracket) return { type: "katexInline", raw: bracket[0], text: bracket[1]!.trim(), display: false }
    const dollar = /^\$(?![\s$])((?:\\\$|[^$\n])*?[^\s\\])\$(?!\d)/.exec(src)
    if (dollar) return { type: "katexInline", raw: dollar[0], text: dollar[1]!.trim(), display: false }
    return undefined
  },
}

/** Create a marked extension that renders TeX with own-katex. */
export function katexExtension(options: MarkedKatexOptions = {}): MarkedExtension {
  const render = (token: Token): string => renderMath(token.text ?? "", Boolean(token.display), options)
  return {
    extensions: [blockMath, inlineMath],
    renderer: { katexBlock: render, katexInline: render },
  }
}

/** Convenience: render a single TeX string to HTML with the same wrapper. */
export function renderMarkedKatex(tex: string, displayMode = false, options: MarkedKatexOptions = {}): string {
  return renderMath(tex, displayMode, options)
}
