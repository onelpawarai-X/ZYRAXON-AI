// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Micromark-style event tokenizer.
 *
 * `micromark(value)` returns a flat list of enter/exit events over tokens with
 * absolute source positions, `compile(events)` turns them back into HTML.
 */

import { Lexer, type MarkedOptions, type Token } from "@zyraxon-ai/own-marked"

export interface Point {
  readonly line: number
  readonly column: number
  readonly offset: number
}

export interface MicromarkToken {
  readonly type: string
  readonly start: Point
  readonly end: Point
  readonly content?: string
  readonly data?: Readonly<Record<string, unknown>>
}

export type EventKind = "enter" | "exit"

export type MicromarkEvent = [EventKind, MicromarkToken]

export interface MicromarkExtension {
  readonly name: string
}

export interface MicromarkOptions {
  readonly gfm?: boolean
  readonly extensions?: readonly MicromarkExtension[]
  readonly allowDangerousHtml?: boolean
}

export const micromarkVersion = "4.0.0"

class PositionIndex {
  readonly #lineStarts: number[] = [0]

  constructor(source: string) {
    for (let index = 0; index < source.length; index++) {
      if (source[index] === "\n") this.#lineStarts.push(index + 1)
    }
  }

  point(offset: number): Point {
    let low = 0
    let high = this.#lineStarts.length - 1
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (this.#lineStarts[middle]! <= offset) low = middle
      else high = middle - 1
    }
    return { line: low + 1, column: offset - this.#lineStarts[low]! + 1, offset }
  }
}

class EventBuilder {
  readonly events: MicromarkEvent[] = []
  readonly #source: string
  readonly #index: PositionIndex
  #cursor = 0

  constructor(source: string) {
    this.#source = source
    this.#index = new PositionIndex(source)
  }

  range(raw: string): { start: Point; end: Point } {
    let startOffset = raw.length > 0 ? this.#source.indexOf(raw, this.#cursor) : this.#cursor
    if (startOffset === -1) startOffset = this.#cursor
    const endOffset = startOffset + raw.length
    this.#cursor = Math.max(this.#cursor, endOffset)
    return { start: this.#index.point(startOffset), end: this.#index.point(endOffset) }
  }

  open(type: string, range: { start: Point; end: Point }, extra: { content?: string; data?: Record<string, unknown> } = {}): MicromarkToken {
    const token: MicromarkToken = {
      type,
      start: range.start,
      end: range.end,
      ...(extra.content !== undefined ? { content: extra.content } : {}),
      ...(extra.data ? { data: extra.data } : {}),
    }
    this.events.push(["enter", token])
    return token
  }

  close(token: MicromarkToken): void {
    this.events.push(["exit", token])
  }
}

const INLINE_EVENT_TYPES: Record<string, string> = {
  text: "data",
  escape: "characterEscape",
  strong: "strong",
  em: "emphasis",
  emstrong: "strong",
  del: "strikethrough",
  codespan: "codeText",
  br: "hardBreakTrailing",
  link: "link",
  image: "image",
  html: "htmlText",
}

function inlineEvents(builder: EventBuilder, tokens: readonly Token[], prefix = ""): void {
  for (const token of tokens) {
    if (token.type === "text" && token.text === "\n") {
      const range = builder.range("\n")
      const lineEnding = builder.open("lineEnding", range)
      builder.close(lineEnding)
      continue
    }
    const type = INLINE_EVENT_TYPES[token.type] ?? "data"
    const range = builder.range(token.raw)
    if (token.type === "codespan") {
      const codeText = builder.open("codeText", range)
      const codeTextData = builder.open("codeTextData", range, { content: token.text ?? "" })
      builder.close(codeTextData)
      builder.close(codeText)
      continue
    }
    if (token.type === "link" || token.type === "image") {
      const data: Record<string, unknown> = {
        href: token.href ?? "",
        title: token.title ?? null,
        ...(token.autolink ? { autolink: true } : {}),
      }
      const container = builder.open(type, range, { data })
      if (token.tokens) inlineEvents(builder, token.tokens, prefix)
      else {
        const text = builder.open("data", range, { content: token.text ?? "" })
        builder.close(text)
      }
      builder.close(container)
      continue
    }
    if (token.type === "emstrong") {
      const emphasis = builder.open("emphasis", range)
      const strong = builder.open("strong", range)
      inlineEvents(builder, token.tokens ?? [], prefix)
      builder.close(strong)
      builder.close(emphasis)
      continue
    }
    if (token.type === "html") {
      const htmlToken = builder.open("htmlText", range, { content: token.text ?? token.raw })
      builder.close(htmlToken)
      continue
    }
    if (token.type === "text" || token.type === "escape") {
      const leaf = builder.open(type, range, { content: token.text ?? "" })
      builder.close(leaf)
      continue
    }
    const container = builder.open(type, range)
    if (token.tokens) inlineEvents(builder, token.tokens, prefix)
    builder.close(container)
  }
}

function blockEvents(builder: EventBuilder, tokens: readonly Token[], depth = 0): void {
  for (const token of tokens) {
    const range = builder.range(token.raw)
    switch (token.type) {
      case "heading": {
        const heading = builder.open("atxHeading", range, { data: { depth: token.depth ?? 1 } })
        const text = builder.open("atxHeadingText", range)
        inlineEvents(builder, token.tokens ?? [])
        builder.close(text)
        builder.close(heading)
        break
      }
      case "paragraph": {
        const paragraph = builder.open("paragraph", range)
        inlineEvents(builder, token.tokens ?? [])
        builder.close(paragraph)
        break
      }
      case "blockquote": {
        const quote = builder.open("blockQuote", range)
        blockEvents(builder, token.tokens ?? [], depth + 1)
        builder.close(quote)
        break
      }
      case "list": {
        const list = builder.open("list", range, {
          data: { ordered: Boolean(token.ordered), start: token.start ?? 1, tight: !token.loose },
        })
        for (const item of token.items ?? []) {
          const itemRange = builder.range(item.raw)
          const listItem = builder.open("listItem", itemRange, {
            ...(item.task ? { data: { task: true, checked: Boolean(item.checked) } } : {}),
          })
          blockEvents(builder, item.tokens ?? [], depth + 1)
          builder.close(listItem)
        }
        builder.close(list)
        break
      }
      case "code": {
        const fenced = token.codeBlockStyle === "fenced"
        const type = fenced ? "codeFenced" : "codeIndented"
        const code = builder.open(type, range, { data: { lang: token.lang ?? "", meta: token.meta ?? "" } })
        if (fenced) {
          const fence = builder.open("codeFencedFence", range)
          builder.close(fence)
        }
        const value = builder.open("codeFlowValue", range, { content: token.text ?? "" })
        builder.close(value)
        builder.close(code)
        break
      }
      case "html": {
        const flow = builder.open("htmlFlow", range, { content: token.text ?? token.raw })
        builder.close(flow)
        break
      }
      case "hr": {
        const breakToken = builder.open("thematicBreak", range)
        builder.close(breakToken)
        break
      }
      case "table": {
        const table = builder.open("table", range, { data: { align: token.align ?? [] } })
        const rows: Token[][] = [token.header ?? [], ...(token.rows ?? [])]
        rows.forEach((row, rowIndex) => {
          const rowToken = builder.open("tableRow", range, { data: { header: rowIndex === 0 } })
          row.forEach((cell, cellIndex) => {
            const cellToken = builder.open("tableCell", range, {
              data: { header: rowIndex === 0, align: token.align?.[cellIndex] ?? null },
            })
            inlineEvents(builder, cell.tokens ?? [])
            builder.close(cellToken)
          })
          builder.close(rowToken)
        })
        builder.close(table)
        break
      }
      case "def":
        break
      default:
        if (token.tokens) blockEvents(builder, token.tokens, depth + 1)
    }
  }
}

function optionsToMarked(options: MicromarkOptions): MarkedOptions {
  const names = new Set((options.extensions ?? []).map((extension) => extension.name))
  const gfm = options.gfm ?? (names.size > 0 || true)
  return {
    gfm,
    breaks: false,
    headerIds: false,
    headerPrefix: "",
    mangle: false,
    smartypants: false,
    xhtml: true,
    silent: true,
  }
}

/** Tokenize Markdown into micromark-style events. */
export function micromark(value: string, options: MicromarkOptions = {}): MicromarkEvent[] {
  const lexer = new Lexer(optionsToMarked(options))
  const tokens = lexer.lex(value.replace(/\r\n?/g, "\n"))
  const builder = new EventBuilder(value.replace(/\r\n?/g, "\n"))
  const documentRange = builder.range("")
  const document = builder.open("document", documentRange)
  blockEvents(builder, tokens)
  builder.close(document)
  return builder.events
}

/** Hook for event-level extensions; returns the (possibly rewritten) events. */
export function postprocess(events: readonly MicromarkEvent[]): MicromarkEvent[] {
  return [...events]
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!)
}

const TAG_FILTER = /<\/?(?:title|textarea|style|xmp|iframe|noembed|noframes|script|plaintext)(?:\s[^>]*)?>/gi

export function tagfilter(html: string): string {
  return html.replace(TAG_FILTER, (match) => match.replace("<", "&lt;"))
}

interface CompileOptions {
  readonly allowDangerousHtml?: boolean
  readonly tagfilter?: boolean
}

/** Compile events to HTML. */
export function compile(events: readonly MicromarkEvent[], options: CompileOptions = {}): string {
  const stack: MicromarkToken[] = []
  const out: string[] = []
  const tagFilter = options.tagfilter ?? false
  const html = (value: string): string => (tagFilter ? tagfilter(value) : value)
  const tableState = new Map<MicromarkToken, boolean>()

  const push = (value: string): void => {
    if (value.length > 0) out.push(value)
  }
  const ensureNewline = (): void => {
    const last = out[out.length - 1]
    if (last !== undefined && !last.endsWith("\n")) push("\n")
  }
  const ancestor = (type: string): MicromarkToken | undefined => {
    for (let index = stack.length - 1; index >= 0; index--) if (stack[index]!.type === type) return stack[index]
    return undefined
  }
  const inTightList = (): boolean => Boolean(ancestor("list")?.data?.["tight"])

  const enter = (token: MicromarkToken): void => {
    switch (token.type) {
      case "document":
      case "atxHeadingText":
      case "codeFencedFence":
        break
      case "tableRow":
        push("<tr>\n")
        break
      case "paragraph":
        if (!inTightList()) push("<p>")
        break
      case "atxHeading":
        ensureNewline()
        push(`<h${token.data?.["depth"] ?? 1}>`)
        break
      case "blockQuote":
        ensureNewline()
        push("<blockquote>\n")
        break
      case "list": {
        ensureNewline()
        const ordered = Boolean(token.data?.["ordered"])
        const start = Number(token.data?.["start"] ?? 1)
        push(ordered ? `<ol${start !== 1 ? ` start="${start}"` : ""}>\n` : "<ul>\n")
        break
      }
      case "listItem": {
        const task = token.data?.["task"]
        const checked = token.data?.["checked"]
        push(`<li>${task ? `<input type="checkbox" disabled=""${checked ? ' checked=""' : ""} /> ` : ""}`)
        break
      }
      case "codeFenced":
      case "codeIndented": {
        ensureNewline()
        const lang = String(token.data?.["lang"] ?? "")
        push(`<pre><code${lang ? ` class="language-${escapeHtml(lang)}"` : ""}>`)
        break
      }
      case "codeFlowValue": {
        const content = token.content ?? ""
        push(escapeHtml(content.endsWith("\n") || content === "" ? content : `${content}\n`))
        break
      }
      case "htmlFlow": {
        ensureNewline()
        const raw = html(token.content ?? "")
        const rendered = options.allowDangerousHtml === false ? escapeHtml(raw) : raw
        push(rendered.endsWith("\n") ? rendered : `${rendered}\n`)
        break
      }
      case "thematicBreak":
        ensureNewline()
        push("<hr />\n")
        break
      case "table":
        ensureNewline()
        tableState.set(token, false)
        push("<table>\n<thead>\n")
        break
      case "tableCell": {
        const tag = token.data?.["header"] ? "th" : "td"
        const align = token.data?.["align"]
        push(`<${tag}${align ? ` align="${align}"` : ""}>`)
        break
      }
      case "emphasis":
        push("<em>")
        break
      case "strong":
        push("<strong>")
        break
      case "strikethrough":
        push("<del>")
        break
      case "codeText":
        push("<code>")
        break
      case "codeTextData":
      case "data":
      case "characterEscape":
        push(escapeHtml(token.content ?? ""))
        break
      case "lineEnding":
        push("\n")
        break
      case "hardBreakTrailing":
      case "hardBreakEscape":
        push("<br />\n")
        break
      case "htmlText":
        push(options.allowDangerousHtml === false ? escapeHtml(html(token.content ?? "")) : html(token.content ?? ""))
        break
      case "link": {
        const href = escapeHtml(String(token.data?.["href"] ?? ""))
        const title = token.data?.["title"]
        push(`<a href="${href}"${title ? ` title="${escapeHtml(String(title))}"` : ""}>`)
        break
      }
      case "image": {
        const src = escapeHtml(String(token.data?.["href"] ?? ""))
        push(`<img src="${src}" alt="`)
        break
      }
      default:
        break
    }
  }

  const exit = (token: MicromarkToken): void => {
    switch (token.type) {
      case "paragraph":
        if (!inTightList()) push("</p>\n")
        break
      case "atxHeading":
        push(`</h${token.data?.["depth"] ?? 1}>\n`)
        break
      case "blockQuote":
        push("</blockquote>\n")
        break
      case "list": {
        const ordered = Boolean(token.data?.["ordered"])
        push(ordered ? "</ol>\n" : "</ul>\n")
        break
      }
      case "listItem":
        push("</li>\n")
        break
      case "codeFenced":
      case "codeIndented":
        push("</code></pre>\n")
        break
      case "table":
        if (tableState.get(token)) push("</tbody>\n</table>\n")
        else push("</thead>\n</table>\n")
        break
      case "tableCell":
        push(token.data?.["header"] ? "</th>\n" : "</td>\n")
        break
      case "tableRow":
        if (token.data?.["header"]) push("</tr>\n</thead>\n<tbody>\n")
        else push("</tr>\n")
        break
      case "emphasis":
        push("</em>")
        break
      case "strong":
        push("</strong>")
        break
      case "strikethrough":
        push("</del>")
        break
      case "codeText":
        push("</code>")
        break
      case "link":
        push("</a>")
        break
      case "image": {
        const title = token.data?.["title"]
        push(`"${title ? ` title="${escapeHtml(String(title))}"` : ""} />`)
        break
      }
      default:
        break
    }
  }

  for (const [kind, token] of events) {
    if (kind === "enter") {
      enter(token)
      stack.push(token)
      if (token.type === "tableRow" && token.data?.["header"]) {
        const table = ancestor("table")
        if (table) tableState.set(table, true)
      }
      continue
    }
    const index = stack.lastIndexOf(token)
    const open = index >= 0 ? stack[index]! : token
    if (index >= 0) stack.splice(index, 1)
    exit(open)
  }
  return out.join("")
}

/** Convenience: tokenize and compile in one call. */
export function toHtml(value: string, options: MicromarkOptions & CompileOptions = {}): string {
  return compile(micromark(value, options), options)
}
