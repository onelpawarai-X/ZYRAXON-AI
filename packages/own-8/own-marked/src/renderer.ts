// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { MarkedOptions, Token, TokenizerExtension } from "./types"

const ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPE_MAP[char]!)
}

export function escapeAttribute(value: string): string {
  return value.replace(/[&<>"]/g, (char) => ESCAPE_MAP[char]!)
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/<[^>]*>/g, "")
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
}

export function smartypants(value: string): string {
  return value
    .replace(/---/g, "—")
    .replace(/--/g, "–")
    .replace(/\.\.\./g, "…")
    .replace(/(^|[\s([{])"/g, "$1“")
    .replace(/"/g, "”")
    .replace(/(^|[\s([{])'/g, "$1‘")
    .replace(/'/g, "’")
}

export class Renderer {
  readonly options: MarkedOptions
  readonly extensions = new Map<string, (token: Token) => string>()
  readonly #slugs = new Map<string, number>()

  constructor(options: MarkedOptions) {
    this.options = options
  }

  addExtension(name: string, renderer: (token: Token) => string): void {
    this.extensions.set(name, renderer)
  }

  render(tokens: readonly Token[]): string {
    return tokens.map((token) => this.renderToken(token)).join("")
  }

  renderToken(token: Token): string {
    const extension = this.extensions.get(token.type)
    if (extension) return extension(token)

    switch (token.type) {
      case "space":
      case "def":
        return ""
      case "hr":
        return this.options.xhtml ? "<hr/>\n" : "<hr>\n"
      case "heading": {
        const depth = token.depth ?? 1
        const inner = this.render(token.tokens ?? [])
        const id = this.options.headerIds ? ` id="${escapeAttribute(this.#uniqueSlug(this.#slugSource(token, inner)))}"` : ""
        return `<h${depth}${id}>${inner}</h${depth}>\n`
      }
      case "code": {
        const code = token.text ?? ""
        const lang = token.lang ?? ""
        if (this.options.highlight) {
          const highlighted = this.options.highlight(code, lang)
          if (highlighted !== null && highlighted !== undefined) {
            return `<pre><code${lang ? ` class="language-${escapeAttribute(lang)}"` : ""}>${highlighted}</code></pre>\n`
          }
        }
        const className = lang ? ` class="language-${escapeAttribute(lang)}"` : ""
        return `<pre><code${className}>${escapeHtml(code)}\n</code></pre>\n`
      }
      case "blockquote":
        return `<blockquote>\n${this.render(token.tokens ?? [])}</blockquote>\n`
      case "list":
        return this.#renderList(token)
      case "list_item":
        return this.#renderListItem(token)
      case "paragraph":
        return `<p>${this.render(token.tokens ?? [])}</p>\n`
      case "html": {
        const raw = token.text ?? token.raw
        const sanitized = this.options.sanitize ? this.options.sanitize(raw) : raw
        if (!token.block) return sanitized
        return sanitized.endsWith("\n") ? sanitized : `${sanitized}\n`
      }
      case "table":
        return this.#renderTable(token)
      case "tablecell":
        return this.render(token.tokens ?? [])
      case "text":
        return escapeHtml(this.options.smartypants ? smartypants(token.text ?? "") : (token.text ?? ""))
      case "escape":
        return escapeHtml(token.text ?? "")
      case "strong":
        return `<strong>${this.render(token.tokens ?? [])}</strong>`
      case "em":
        return `<em>${this.render(token.tokens ?? [])}</em>`
      case "emstrong":
        return `<em><strong>${this.render(token.tokens ?? [])}</strong></em>`
      case "del":
        return `<del>${this.render(token.tokens ?? [])}</del>`
      case "codespan":
        return `<code>${escapeHtml(token.text ?? "")}</code>`
      case "br":
        return this.options.xhtml ? "<br/>\n" : "<br>\n"
      case "link": {
        const href = this.#resolveUrl(token.href ?? "")
        const title = token.title ? ` title="${escapeAttribute(token.title)}"` : ""
        return `<a href="${escapeAttribute(href)}"${title}>${this.render(token.tokens ?? [{ type: "text", raw: token.text ?? "", text: token.text ?? "" }])}</a>`
      }
      case "image": {
        const src = this.#resolveUrl(token.href ?? "")
        const title = token.title ? ` title="${escapeAttribute(token.title)}"` : ""
        return `<img src="${escapeAttribute(src)}" alt="${escapeAttribute(token.text ?? "")}"${title}>`
      }
      default:
        return this.render(token.tokens ?? [])
    }
  }

  #slugSource(token: Token, rendered: string): string {
    const raw = (token.text ?? "").trim()
    return raw.length > 0 ? raw : rendered.replace(/<[^>]*>/g, "")
  }

  #uniqueSlug(value: string): string {
    const base = `${this.options.headerPrefix}${slugify(value)}`
    const count = this.#slugs.get(base) ?? 0
    this.#slugs.set(base, count + 1)
    return count === 0 ? base : `${base}-${count}`
  }

  #resolveUrl(href: string): string {
    if (!this.options.baseUrl) return href
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href) || href.startsWith("#") || href.startsWith("/")) return href
    return `${this.options.baseUrl.replace(/\/$/, "")}/${href}`
  }

  #renderList(token: Token): string {
    const tag = token.ordered ? "ol" : "ul"
    const start = token.ordered && (token.start ?? 1) !== 1 ? ` start="${token.start}"` : ""
    const items = (token.items ?? []).map((item) => this.#renderListItem(item, token)).join("")
    return `<${tag}${start}>\n${items}</${tag}>\n`
  }

  #renderListItem(token: Token, list?: Token): string {
    const loose = list?.loose ?? false
    const children = token.tokens ?? []
    let inner = ""
    for (const child of children) {
      if (!loose && child.type === "paragraph") inner += this.render(child.tokens ?? [])
      else if (!loose && child.type === "text") inner += this.render([child])
      else inner += this.renderToken(child)
    }
    const checkbox = token.task
      ? `<input ${token.checked ? "checked " : ""}disabled type="checkbox"> `
      : ""
    if (loose) return `<li>${checkbox}${inner}</li>\n`
    return `<li>${checkbox}${inner.replace(/\n$/, "")}</li>\n`
  }

  #renderTable(token: Token): string {
    const header = token.header ?? []
    const align = token.align ?? []
    const cell = (cellToken: Token, index: number, tag: "th" | "td"): string => {
      const alignment = align[index]
      const attribute = alignment ? ` align="${alignment}"` : ""
      return `<${tag}${attribute}>${this.render(cellToken.tokens ?? [])}</${tag}>`
    }
    const head = `<thead>\n<tr>\n${header.map((cellToken, index) => cell(cellToken, index, "th")).join("\n")}\n</tr>\n</thead>\n`
    const body = (token.rows ?? [])
      .map((row) => `<tr>\n${row.map((cellToken, index) => cell(cellToken, index, "td")).join("\n")}\n</tr>\n`)
      .join("")
    return `<table>\n${head}${body ? `<tbody>\n${body}</tbody>\n` : ""}</table>\n`
  }
}
