// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * GitHub Flavored Markdown constructs for own-micromark and own-marked.
 *
 * The constructs are declarative (`{ name }`) because the tokenizers live in
 * `@zyraxon-ai/own-micromark`, which already implements tables, strikethrough,
 * task lists and literal autolinks. `tagfilter` is implemented here because it
 * is an output transform, not a tokenizer.
 */

import type { MarkedExtension, Token } from "@zyraxon-ai/own-marked"
import { toHtml as micromarkToHtml, type MicromarkExtension, type MicromarkOptions } from "@zyraxon-ai/own-micromark"

export interface GfmConstruct extends MicromarkExtension {
  readonly name: "table" | "strikethrough" | "taskList" | "autolinkLiteral" | "tagfilter"
}

export interface GfmOptions {
  /** Allow `~single~` strikethrough in addition to `~~double~~`. */
  readonly singleTilde?: boolean
}

export interface GfmHtmlOptions {
  readonly clobberPrefix: string
  readonly tagfilter: boolean
}

export const gfmHtml: GfmHtmlOptions = { clobberPrefix: "user-content-", tagfilter: true }

const TAGFILTER_PATTERN = /<\/?(?:title|textarea|style|xmp|iframe|noembed|noframes|script|plaintext)(?:\s[^>]*)?>/gi

/** Escape the HTML tags that GFM's tagfilter disallows. */
export function filterTags(html: string): string {
  return html.replace(TAGFILTER_PATTERN, (match) => match.replace("<", "&lt;"))
}

export function table(): GfmConstruct {
  return { name: "table" }
}

export function strikethrough(_options: GfmOptions = {}): GfmConstruct {
  return { name: "strikethrough" }
}

export function taskList(): GfmConstruct {
  return { name: "taskList" }
}

export function autolinkLiteral(): GfmConstruct {
  return { name: "autolinkLiteral" }
}

export function tagfilter(): GfmConstruct {
  return { name: "tagfilter" }
}

export interface GfmBundle {
  readonly extensions: readonly GfmConstruct[]
  readonly html: GfmHtmlOptions
}

/** All GFM constructs plus the HTML options GitHub applies. */
export function gfm(options: GfmOptions = {}): GfmBundle {
  return {
    extensions: [table(), strikethrough(options), taskList(), autolinkLiteral(), tagfilter()],
    html: gfmHtml,
  }
}

/** Micromark options that enable the GFM constructs. */
export function gfmOptions(options: GfmOptions = {}): MicromarkOptions {
  return { gfm: true, extensions: gfm(options).extensions }
}

/** Marked extension applying GFM's tagfilter to raw HTML tokens. */
export function gfmMarked(options: GfmOptions = {}): MarkedExtension {
  void options
  return {
    renderer: {
      html: (token: Token) => `${filterTags(token.text ?? token.raw)}\n`,
    },
  }
}

/** Render GFM Markdown to HTML with tagfiltering enabled. */
export function renderGfm(markdown: string, options: GfmOptions = {}): string {
  return micromarkToHtml(markdown, { ...gfmOptions(options), tagfilter: true })
}

/** GFM construct names, in the order GitHub applies them. */
export const gfmConstructNames = ["table", "strikethrough", "taskList", "autolinkLiteral", "tagfilter"] as const
