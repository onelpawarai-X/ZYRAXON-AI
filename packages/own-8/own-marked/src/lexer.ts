// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { LinkReference, MarkedOptions, Token, TokenizerExtension, TokensList } from "./types"
import { MarkdownMetrics } from "./types"

const BLANK_LINE = /^(?:[ \t]*\n)+/
const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})[ \t]*([^\n]*)(?:\n|$)/
const ATX_HEADING = /^( {0,3})(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*(?:\n|$)/
const SETEXT_UNDERLINE = /^( {0,3})(=+|-+)[ \t]*(?:\n|$)/
const HR = /^( {0,3})(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})(?:\n|$)/
const BLOCKQUOTE = /^( {0,3})>[ \t]?/
const LIST_MARKER = /^( {0,3})([-+*]|\d{1,9}[.)])([ \t]+|$)/
const LINK_DEF = /^( {0,3})\[([^\]]+)\]:[ \t]*(?:<([^>\n]+)>|(\S+))(?:[ \t]+(?:"([^"]*)"|'([^']*)'|\(([^)]*)\)))?[ \t]*(?:\n|$)/
const TABLE_DELIMITER = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/
const HTML_BLOCK_START =
  /^( {0,3})(?:<!--|<\?|<![A-Z]|<!\[CDATA\[|<(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|section|source|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|>|\/>|$))/i

const ESCAPABLE = /^\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/
const AUTOLINK = /^<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^<>\s]*)>/
const EMAIL_AUTOLINK = /^<([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)>/
const INLINE_HTML = /^(?:<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|<![A-Z][^>]*>)/
const CODE_SPAN = /^(`+)(?!`)([\s\S]*?[^`])\1(?!`)/
const INLINE_LINK =
  /^(!?)\[((?:\[[^\]]*\]|[^[\]])*)\]\(\s*(?:<([^>\n]*)>|((?:[^\s()]|\([^\s()]*\))*))(?:\s+(?:"([^"]*)"|'([^']*)'|\(([^)]*)\)))?\s*\)/
const REFERENCE_LINK = /^(!?)\[((?:\[[^\]]*\]|[^[\]])*)\]\s*(?:\[([^\]]*)\])?/
const STRONG = /^(\*\*|__)(?=\S)([\s\S]*?\S)\1/
const EM = /^(\*|_)(?=\S)([\s\S]*?\S)\1/
const STRIKE = /^~~(?=\S)([\s\S]*?\S)~~/
const BARE_URL = /^(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function splitTableRow(line: string): string[] {
  const cells: string[] = []
  let current = ""
  let escaped = false
  let inCode = false
  for (const char of line.trim()) {
    if (escaped) {
      current += char
      escaped = false
      continue
    }
    if (char === "\\") {
      current += char
      escaped = true
      continue
    }
    if (char === "`") inCode = !inCode
    if (char === "|" && !inCode) {
      cells.push(current.trim())
      current = ""
      continue
    }
    current += char
  }
  cells.push(current.trim())
  if (cells[0] === "") cells.shift()
  if (cells[cells.length - 1] === "") cells.pop()
  return cells
}

function alignmentOf(cell: string): "left" | "center" | "right" | null {
  const trimmed = cell.trim()
  const left = trimmed.startsWith(":")
  const right = trimmed.endsWith(":")
  if (left && right) return "center"
  if (left) return "left"
  if (right) return "right"
  return null
}

function indentOf(line: string): number {
  let count = 0
  for (const char of line) {
    if (char === " ") count++
    else if (char === "\t") count += 4
    else break
  }
  return count
}

function stripIndent(line: string, width: number): string {
  let removed = 0
  let index = 0
  while (index < line.length && removed < width) {
    if (line[index] === " ") {
      removed++
      index++
    } else if (line[index] === "\t") {
      removed += 4
      index++
    } else break
  }
  return line.slice(index)
}

export class Lexer {
  readonly options: MarkedOptions
  readonly tokens: TokensList
  readonly links: Record<string, LinkReference> = {}
  readonly blockExtensions: TokenizerExtension[] = []
  readonly inlineExtensions: TokenizerExtension[] = []
  readonly metrics?: MarkdownMetrics

  constructor(options: MarkedOptions, metrics?: MarkdownMetrics) {
    this.options = options
    this.metrics = metrics
    this.tokens = Object.assign([], { links: this.links }) as TokensList
  }

  /** Tokenize a full document. */
  lex(src: string): TokensList {
    const normalized = src.replace(/\r\n?/g, "\n").replace(/\t/g, "    ")
    this.blockTokens(normalized, this.tokens)
    this.inlineQueue()
    return this.tokens
  }

  /** Tokenize inline content only (used by `parseInline`). */
  lexInline(src: string): Token[] {
    const tokens: Token[] = []
    this.inlineTokens(src, tokens)
    return tokens
  }

  private blockTokens(src: string, tokens: Token[]): void {
    let text = src
    outer: while (text.length > 0) {
      const blank = BLANK_LINE.exec(text)
      if (blank) {
        text = text.slice(blank[0].length)
        continue
      }

      for (const extension of this.blockExtensions) {
        if (extension.start && extension.start(text) !== 0) continue
        const token = extension.tokenizer(text, tokens)
        if (!token) continue
        tokens.push(token)
        if (this.metrics) this.metrics.blocks++
        text = text.slice(token.raw.length)
        continue outer
      }

      const fence = FENCE_OPEN.exec(text)
      if (fence) {
        const marker = fence[2]!
        const indent = fence[1]!.length
        const info = fence[3]!.trim()
        const closePattern = new RegExp(`^ {0,3}${escapeRegExp(marker[0]!)}{${marker.length},}[ \\t]*(?:\\n|$)`, "m")
        const body = text.slice(fence[0].length)
        const close = closePattern.exec(body)
        const code = close ? body.slice(0, close.index) : body
        const raw = fence[0] + (close ? body.slice(0, close.index + close[0].length) : body)
        const lang = info.split(/\s+/)[0] ?? ""
        tokens.push({
          type: "code",
          raw,
          codeBlockStyle: "fenced",
          lang,
          meta: info.slice(lang.length).trim(),
          text: code
            .split("\n")
            .map((line) => stripIndent(line, indent))
            .join("\n")
            .replace(/\n$/, ""),
        })
        if (this.metrics) this.metrics.blocks++
        text = text.slice(raw.length)
        continue
      }

      const atx = ATX_HEADING.exec(text)
      if (atx) {
        tokens.push({
          type: "heading",
          raw: atx[0],
          depth: atx[2]!.length,
          text: atx[3] ?? "",
        })
        if (this.metrics) this.metrics.blocks++
        text = text.slice(atx[0].length)
        continue
      }

      if (HR.test(text)) {
        const match = HR.exec(text)!
        tokens.push({ type: "hr", raw: match[0] })
        if (this.metrics) this.metrics.blocks++
        text = text.slice(match[0].length)
        continue
      }

      if (BLOCKQUOTE.test(text)) {
        const { raw, inner } = this.readBlockquote(text)
        const children: Token[] = []
        this.blockTokens(inner, children)
        tokens.push({ type: "blockquote", raw, tokens: children })
        if (this.metrics) this.metrics.blocks++
        text = text.slice(raw.length)
        continue
      }

      if (LIST_MARKER.test(text)) {
        const list = this.readList(text)
        if (list) {
          tokens.push(list.token)
          if (this.metrics) this.metrics.blocks++
          text = text.slice(list.raw.length)
          continue
        }
      }

      if (HTML_BLOCK_START.test(text)) {
        const raw = this.readHtmlBlock(text)
        tokens.push({ type: "html", raw, text: raw.replace(/\n$/, ""), block: true })
        if (this.metrics) this.metrics.blocks++
        text = text.slice(raw.length)
        continue
      }

      const table = this.readTable(text)
      if (table) {
        tokens.push(table.token)
        if (this.metrics) this.metrics.blocks++
        text = text.slice(table.raw.length)
        continue
      }

      const definition = LINK_DEF.exec(text)
      if (definition) {
        const label = definition[2]!.trim().toLowerCase()
        this.links[label] = {
          href: definition[3] ?? definition[4] ?? "",
          title: definition[5] ?? definition[6] ?? definition[7] ?? null,
        }
        if (this.metrics) this.metrics.links++
        tokens.push({ type: "def", raw: definition[0], tag: label, href: this.links[label]!.href, title: this.links[label]!.title })
        text = text.slice(definition[0].length)
        continue
      }

      if (indentOf(text.split("\n")[0]!) >= 4) {
        const { raw, code } = this.readIndentedCode(text)
        tokens.push({ type: "code", raw, codeBlockStyle: "indented", text: code })
        if (this.metrics) this.metrics.blocks++
        text = text.slice(raw.length)
        continue
      }

      const paragraph = this.readParagraph(text)
      tokens.push(paragraph.token)
      if (this.metrics) this.metrics.blocks++
      text = text.slice(paragraph.raw.length)
    }
  }

  private readBlockquote(src: string): { raw: string; inner: string } {
    const lines = src.split("\n")
    const collected: string[] = []
    let index = 0
    let consumed = 0
    let previousWasQuote = true
    while (index < lines.length) {
      const line = lines[index]!
      if (BLOCKQUOTE.test(line)) {
        collected.push(line.replace(BLOCKQUOTE, ""))
        previousWasQuote = true
        index++
        continue
      }
      if (line.trim() === "") {
        // A blank line ends the quote unless another quote follows.
        const next = lines[index + 1]
        if (next !== undefined && BLOCKQUOTE.test(next)) {
          collected.push("")
          index++
          previousWasQuote = false
          continue
        }
        break
      }
      if (previousWasQuote && !/^ {0,3}(?:#{1,6}\s|>|[-+*]\s|\d+[.)]\s|```|~~~)/.test(line)) {
        collected.push(line)
        index++
        continue
      }
      break
    }
    consumed = index
    const raw = lines.slice(0, consumed).join("\n") + (consumed < lines.length ? "\n" : "")
    return { raw, inner: collected.join("\n") }
  }

  private readHtmlBlock(src: string): string {
    const lines = src.split("\n")
    let index = 0
    while (index < lines.length && lines[index]!.trim() !== "") index++
    const raw = lines.slice(0, index).join("\n")
    return raw + (index < lines.length ? "\n" : "")
  }

  private readIndentedCode(src: string): { raw: string; code: string } {
    const lines = src.split("\n")
    const codeLines: string[] = []
    let index = 0
    while (index < lines.length) {
      const line = lines[index]!
      if (line.trim() === "") {
        codeLines.push("")
        index++
        continue
      }
      if (indentOf(line) < 4) break
      codeLines.push(stripIndent(line, 4))
      index++
    }
    while (codeLines.length > 0 && codeLines[codeLines.length - 1] === "") codeLines.pop()
    const raw = lines.slice(0, index).join("\n") + (index < lines.length ? "\n" : "")
    return { raw, code: codeLines.join("\n") }
  }

  private readParagraph(src: string): { raw: string; token: Token } {
    const lines = src.split("\n")
    const collected: string[] = []
    let index = 0
    while (index < lines.length) {
      const line = lines[index]!
      if (line.trim() === "") break
      if (collected.length > 0) {
        if (SETEXT_UNDERLINE.test(line) && !/^\s*$/.test(collected[collected.length - 1]!)) {
          const underline = SETEXT_UNDERLINE.exec(line)!
          const raw = collected.join("\n") + "\n" + line + (index + 1 < lines.length ? "\n" : "")
          return {
            raw,
            token: {
              type: "heading",
              raw,
              depth: underline[2]!.startsWith("=") ? 1 : 2,
              text: collected.join("\n"),
            },
          }
        }
        if (
          /^ {0,3}(?:#{1,6}\s|>|```|~~~)/.test(line) ||
          HR.test(line) ||
          LIST_MARKER.test(line) ||
          HTML_BLOCK_START.test(line)
        ) {
          break
        }
      }
      collected.push(line)
      index++
    }
    const raw = lines.slice(0, index).join("\n") + (index < lines.length ? "\n" : "")
    return { raw, token: { type: "paragraph", raw, text: collected.join("\n") } }
  }

  private readTable(src: string): { raw: string; token: Token } | null {
    if (!this.options.gfm) return null
    const lines = src.split("\n")
    if (lines.length < 2) return null
    const headerLine = lines[0]!
    if (!headerLine.includes("|") || !TABLE_DELIMITER.test(lines[1]!)) return null
    const header = splitTableRow(headerLine)
    const delimiters = splitTableRow(lines[1]!)
    if (header.length === 0 || header.length !== delimiters.length) return null
    const align = delimiters.map(alignmentOf)
    const rows: Token[][] = []
    let index = 2
    while (index < lines.length && lines[index]!.trim() !== "" && lines[index]!.includes("|")) {
      const cells = splitTableRow(lines[index]!)
      rows.push(cells.map((cell) => ({ type: "tablecell", raw: cell, text: cell })))
      index++
    }
    const raw = lines.slice(0, index).join("\n") + (index < lines.length ? "\n" : "")
    return {
      raw,
      token: {
        type: "table",
        raw,
        header: header.map((cell) => ({ type: "tablecell", raw: cell, text: cell })),
        rows,
        align,
      },
    }
  }

  private readList(src: string): { raw: string; token: Token } | null {
    const lines = src.split("\n")
    const first = LIST_MARKER.exec(lines[0]!)
    if (!first) return null
    const ordered = /\d/.test(first[2]!)
    const start = ordered ? Number.parseInt(first[2]!, 10) : 1
    const bullet = first[2]!
    const items: Token[] = []
    let index = 0
    let loose = false

    while (index < lines.length) {
      const line = lines[index]!
      const marker = LIST_MARKER.exec(line)
      if (!marker) break
      const markerOrdered = /\d/.test(marker[2]!)
      if (markerOrdered !== ordered) break
      if (!ordered && marker[2] !== bullet) break
      const contentIndent = marker[1]!.length + marker[2]!.length + (marker[3]!.length || 1)
      const itemLines: string[] = [line.slice(marker[0].length)]
      index++

      while (index < lines.length) {
        const next = lines[index]!
        if (next.trim() === "") {
          let lookahead = index
          while (lookahead < lines.length && lines[lookahead]!.trim() === "") lookahead++
          const after = lines[lookahead]
          if (after === undefined) {
            index = lookahead
            break
          }
          const afterMarker = LIST_MARKER.exec(after)
          if (afterMarker) {
            const afterOrdered = /\d/.test(afterMarker[2]!)
            if (afterOrdered === ordered && (ordered || afterMarker[2] === bullet)) {
              loose = true
              index = lookahead
              break
            }
            index = lookahead
            break
          }
          if (indentOf(after) >= contentIndent) {
            loose = true
            itemLines.push("")
            index++
            continue
          }
          index = lookahead
          break
        }
        if (indentOf(next) >= contentIndent) {
          itemLines.push(stripIndent(next, contentIndent))
          index++
          continue
        }
        if (!LIST_MARKER.test(next) && !/^ {0,3}(?:#{1,6}\s|>|```|~~~)/.test(next)) {
          itemLines.push(next)
          index++
          continue
        }
        break
      }

      const itemText = itemLines.join("\n")
      let task: boolean | undefined
      let checked: boolean | undefined
      let body = itemText
      const taskMatch = /^\[([ xX])\][ \t]+/.exec(itemText)
      if (taskMatch) {
        task = true
        checked = taskMatch[1]!.toLowerCase() === "x"
        body = itemText.slice(taskMatch[0].length)
      }
      const itemTokens: Token[] = []
      this.blockTokens(body, itemTokens)
      items.push({ type: "list_item", raw: itemText, tokens: itemTokens, task, checked })
      if (index >= lines.length) break
      const nextLine = lines[index]!
      if (nextLine.trim() === "") break
      const nextMarker = LIST_MARKER.exec(nextLine)
      if (!nextMarker) break
      if (/\d/.test(nextMarker[2]!) !== ordered) break
      if (!ordered && nextMarker[2] !== bullet) break
    }

    const consumed = index
    const raw = lines.slice(0, consumed).join("\n") + (consumed < lines.length ? "\n" : "")
    return {
      raw,
      token: { type: "list", raw, ordered, start, loose, items },
    }
  }

  private inlineQueue(): void {
    const walk = (tokens: Token[]): void => {
      for (const token of tokens) {
        if (token.type === "code" || token.type === "html") continue
        if (token.type === "table") {
          token.header = (token.header ?? []).map((cell) => this.inlineToken(cell))
          token.rows = (token.rows ?? []).map((row) => row.map((cell) => this.inlineToken(cell)))
          continue
        }
        if (token.tokens && token.type !== "list") {
          walk(token.tokens)
          continue
        }
        if (token.type === "list") {
          for (const item of token.items ?? []) walk(item.tokens ?? [])
          continue
        }
        if (token.text !== undefined && token.type !== "def") {
          token.tokens = this.lexInline(token.text)
          if (this.metrics) this.metrics.inlines++
        }
      }
    }
    walk(this.tokens)
  }

  private inlineToken(cell: Token): Token {
    return { ...cell, tokens: this.lexInline(cell.text ?? "") }
  }

  private inlineTokens(src: string, tokens: Token[]): void {
    let text = src
    let previous = ""
    while (text.length > 0) {
      for (const extension of this.inlineExtensions) {
        if (extension.start && extension.start(text) !== 0) continue
        const token = extension.tokenizer(text, tokens)
        if (!token) continue
        tokens.push(token)
        text = text.slice(token.raw.length)
        continue
      }

      if (text.startsWith("\\\n")) {
        tokens.push({ type: "br", raw: "\\\n", hard: true })
        text = text.slice(2)
        continue
      }

      const escape = ESCAPABLE.exec(text)
      if (escape) {
        tokens.push({ type: "text", raw: escape[0], text: escape[1]! })
        text = text.slice(escape[0].length)
        continue
      }

      const code = CODE_SPAN.exec(text)
      if (code) {
        tokens.push({ type: "codespan", raw: code[0], text: code[2]!.replace(/\n/g, " ") })
        text = text.slice(code[0].length)
        continue
      }

      const image = INLINE_LINK.exec(text)
      if (image) {
        tokens.push(this.linkToken(image, text))
        text = text.slice(image[0].length)
        continue
      }

      const reference = REFERENCE_LINK.exec(text)
      if (reference && (reference[3] !== undefined || this.links[reference[2]!.trim().toLowerCase()])) {
        const label = (reference[3] ?? reference[2]!).trim().toLowerCase()
        const link = this.links[label]
        if (link) {
          tokens.push({
            type: reference[1] === "!" ? "image" : "link",
            raw: reference[0],
            text: reference[2]!,
            href: link.href,
            title: link.title,
          })
          text = text.slice(reference[0].length)
          continue
        }
      }

      const autolink = AUTOLINK.exec(text)
      if (autolink) {
        tokens.push({ type: "link", raw: autolink[0], text: autolink[1]!, href: autolink[1]!, title: null, autolink: true })
        text = text.slice(autolink[0].length)
        continue
      }

      const email = EMAIL_AUTOLINK.exec(text)
      if (email) {
        tokens.push({
          type: "link",
          raw: email[0],
          text: email[1]!,
          href: `mailto:${email[1]}`,
          title: null,
          autolink: true,
        })
        text = text.slice(email[0].length)
        continue
      }

      const html = INLINE_HTML.exec(text)
      if (html) {
        tokens.push({ type: "html", raw: html[0], text: html[0], block: false })
        text = text.slice(html[0].length)
        continue
      }

      if (text.startsWith("  \n") || (this.options.breaks && text.startsWith("\n"))) {
        const hard = text.startsWith("  \n")
        tokens.push({ type: "br", raw: hard ? "  \n" : "\n", hard })
        text = text.slice(hard ? 3 : 1)
        continue
      }

      if (text.startsWith("\n")) {
        tokens.push({ type: "text", raw: "\n", text: "\n" })
        text = text.slice(1)
        continue
      }

      const strike = this.options.gfm ? STRIKE.exec(text) : null
      if (strike) {
        tokens.push({ type: "del", raw: strike[0], tokens: this.lexInline(strike[1]!) })
        text = text.slice(strike[0].length)
        continue
      }

      const strongEm = /^(\*\*\*|___)(?=\S)([\s\S]*?\S)\1/.exec(text)
      if (strongEm) {
        tokens.push({ type: "emstrong", raw: strongEm[0], tokens: this.lexInline(strongEm[2]!) })
        text = text.slice(strongEm[0].length)
        continue
      }

      const strong = STRONG.exec(text)
      if (strong) {
        tokens.push({ type: "strong", raw: strong[0], tokens: this.lexInline(strong[2]!) })
        text = text.slice(strong[0].length)
        continue
      }

      const em = EM.exec(text)
      if (em && this.canEmphasise(em[1]!, previous, text[em[0].length] ?? "")) {
        tokens.push({ type: "em", raw: em[0], tokens: this.lexInline(em[2]!) })
        text = text.slice(em[0].length)
        continue
      }

      if (this.options.gfm) {
        const url = BARE_URL.exec(text)
        if (url) {
          const href = url[1]!.startsWith("www.") ? `http://${url[1]}` : url[1]!
          tokens.push({ type: "link", raw: url[0], text: url[1]!, href, title: null, autolink: true })
          text = text.slice(url[0].length)
          continue
        }
      }

      const plain = /^(?:(?! {2,}\n|https?:\/\/|www\.)[^\\<!\[`*_~\n])+/.exec(text)
      if (plain) {
        const limit = this.extensionLimit(text)
        const piece = limit < plain[0].length ? plain[0].slice(0, limit) : plain[0]
        tokens.push({ type: "text", raw: piece, text: piece })
        previous = piece.slice(-1)
        text = text.slice(piece.length)
        continue
      }

      tokens.push({ type: "text", raw: text[0]!, text: text[0]! })
      previous = text[0]!
      text = text.slice(1)
    }
  }

  private extensionLimit(text: string): number {
    let limit = Number.POSITIVE_INFINITY
    for (const extension of this.inlineExtensions) {
      if (!extension.start) continue
      const index = extension.start(text)
      if (index !== undefined && index > 0 && index < limit) limit = index
    }
    return limit
  }

  private canEmphasise(delimiter: string, previous: string, next: string): boolean {
    if (delimiter !== "_") return true
    if (previous && /[A-Za-z0-9]/.test(previous)) return false
    if (next && /[A-Za-z0-9]/.test(next)) return false
    return true
  }

  private linkToken(match: RegExpExecArray, text: string): Token {
    const isImage = match[1] === "!"
    const label = match[2]!
    const href = (match[3] ?? match[4] ?? "").trim()
    const title = match[5] ?? match[6] ?? match[7] ?? null
    if (!href) {
      const reference = this.links[label.trim().toLowerCase()]
      if (reference) {
        return { type: isImage ? "image" : "link", raw: text.slice(0, match[0].length), text: label, href: reference.href, title: reference.title }
      }
    }
    return { type: isImage ? "image" : "link", raw: match[0], text: label, href, title }
  }
}
