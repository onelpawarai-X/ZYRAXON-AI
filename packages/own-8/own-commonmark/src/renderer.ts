// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { CmNode, ListNode } from "./ast"

export interface RenderOptions {
  /** Emit `data-sourcepos` attributes on blocks. */
  readonly sourcepos?: boolean
  /** Replace dangerous URLs with an empty string. */
  readonly safe?: boolean
  readonly softbreak?: string
  readonly hardbreak?: string
}

const TEXT_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }

export function escapeXml(value: string): string {
  return value.replace(/[&<>"]/g, (char) => TEXT_ESCAPES[char]!)
}

export function escapeUrl(value: string): string {
  return escapeXml(
    value
      .replace(/ /g, "%20")
      .replace(/"/g, "%22")
      .replace(/</g, "%3C")
      .replace(/>/g, "%3E"),
  )
}

const DANGEROUS = /^(?:javascript|vbscript|file|data):/i

function safeUrl(value: string, safe: boolean, image: boolean): string {
  if (!safe) return value
  const trimmed = value.trim().toLowerCase()
  if (DANGEROUS.test(trimmed)) {
    if (image && trimmed.startsWith("data:image/")) return value
    return ""
  }
  return value
}

function plainText(node: CmNode): string {
  if (node.type === "text" || node.type === "code" || node.type === "html_inline") return node.literal
  if (node.type === "softbreak" || node.type === "linebreak") return " "
  return node.children.map((child) => plainText(child)).join("")
}

function codeSpan(literal: string): string {
  let content = literal.replace(/\n/g, " ")
  if (/^ .* $/.test(content) && /[^ ]/.test(content)) content = content.slice(1, -1)
  return `<code>${escapeXml(content)}</code>`
}

export function render(root: CmNode, options: RenderOptions = {}): string {
  const softbreak = options.softbreak ?? "\n"
  const hardbreak = options.hardbreak ?? "<br />\n"

  const sourcepos = (node: CmNode): string =>
    options.sourcepos
      ? ` data-sourcepos="${node.sourcepos.start.line}:${node.sourcepos.start.column}-${node.sourcepos.end.line}:${node.sourcepos.end.column}"`
      : ""

  const inline = (node: CmNode): string => {
    switch (node.type) {
      case "text":
        return escapeXml(node.literal)
      case "softbreak":
        return softbreak
      case "linebreak":
        return hardbreak
      case "code":
        return codeSpan(node.literal)
      case "html_inline":
        return node.literal
      case "emph":
        return `<em>${node.children.map(inline).join("")}</em>`
      case "strong":
        return `<strong>${node.children.map(inline).join("")}</strong>`
      case "strikethrough":
        return `<del>${node.children.map(inline).join("")}</del>`
      case "link": {
        const destination = escapeUrl(safeUrl(node.destination, options.safe ?? false, false))
        const title = node.title ? ` title="${escapeXml(node.title)}"` : ""
        return `<a href="${destination}"${title}>${node.children.map(inline).join("")}</a>`
      }
      case "image": {
        const destination = escapeUrl(safeUrl(node.destination, options.safe ?? false, true))
        const title = node.title ? ` title="${escapeXml(node.title)}"` : ""
        return `<img src="${destination}" alt="${escapeXml(plainText(node))}"${title} />`
      }
      default:
        return node.children.map(inline).join("")
    }
  }

  const block = (node: CmNode, tight = false): string => {
    switch (node.type) {
      case "document":
        return node.children.map((child) => block(child)).join("")
      case "paragraph": {
        const content = node.children.map(inline).join("")
        return tight ? content : `<p${sourcepos(node)}>${content}</p>\n`
      }
      case "heading":
        return `<h${node.level}${sourcepos(node)}>${node.children.map(inline).join("")}</h${node.level}>\n`
      case "thematic_break":
        return `<hr${sourcepos(node)} />\n`
      case "block_quote":
        return `<blockquote${sourcepos(node)}>\n${node.children.map((child) => block(child)).join("")}</blockquote>\n`
      case "list": {
        const list = node as ListNode
        const tag = list.listType === "ordered" ? "ol" : "ul"
        const start = list.listType === "ordered" && list.start !== 1 ? ` start="${list.start}"` : ""
        const items = node.children.map((item) => renderItem(item, list.tight)).join("")
        return `<${tag}${start}${sourcepos(node)}>\n${items}</${tag}>\n`
      }
      case "code_block": {
        const info = node.info.split(/\s+/)[0] ?? ""
        const className = info ? ` class="language-${escapeXml(info)}"` : ""
        const literal = node.literal.endsWith("\n") ? node.literal : `${node.literal}\n`
        return `<pre${sourcepos(node)}><code${className}>${escapeXml(literal)}</code></pre>\n`
      }
      case "html_block":
        return node.literal.endsWith("\n") ? node.literal : `${node.literal}\n`
      case "table":
        return renderTable(node, inline, sourcepos)
      default:
        return node.children.map((child) => block(child, tight)).join("")
    }
  }

  const renderItem = (item: CmNode, tight: boolean): string => {
    const task = item.type === "item" && item.task
    const checkbox = task ? `<input type="checkbox" disabled=""${item.checked ? ' checked=""' : ""} /> ` : ""
    let content = ""
    for (const child of item.children) {
      const html = block(child, tight)
      if (child.type !== "paragraph" && content.length > 0 && !content.endsWith("\n")) content += "\n"
      content += html
    }
    if (tight) return `<li${sourcepos(item)}>${checkbox}${content.replace(/\n$/, "")}</li>\n`
    if (content.length === 0) return `<li${sourcepos(item)}>${checkbox}</li>\n`
    return `<li${sourcepos(item)}>\n${checkbox}${content}</li>\n`
  }

  const renderTable = (
    table: CmNode,
    inlineRenderer: (node: CmNode) => string,
    sourceposAttribute: (node: CmNode) => string,
  ): string => {
    const rows = table.children
    const header = rows[0]
    const body = rows.slice(1)
    const renderRow = (row: CmNode, tag: "th" | "td"): string =>
      `<tr${sourceposAttribute(row)}>\n${row.children
        .map((cell) => {
          const align = cell.type === "table_cell" && cell.align ? ` align="${cell.align}"` : ""
          return `<${tag}${align}${sourceposAttribute(cell)}>${cell.children.map(inlineRenderer).join("")}</${tag}>\n`
        })
        .join("")}</tr>\n`
    const head = header ? `<thead>\n${renderRow(header, "th")}</thead>\n` : ""
    const bodyHtml = body.length > 0 ? `<tbody>\n${body.map((row) => renderRow(row, "td")).join("")}</tbody>\n` : ""
    return `<table${sourceposAttribute(table)}>\n${head}${bodyHtml}</table>\n`
  }

  return block(root)
}

export default render
