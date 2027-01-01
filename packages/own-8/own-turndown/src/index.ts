// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * HTML to Markdown conversion.
 *
 * The HTML parser builds a tree, then a rule engine walks it. Block rules wrap
 * their output in blank lines; the final cleanup collapses the result, so rules
 * stay small and composable.
 */

export interface TurndownOptions {
  headingStyle: "setext" | "atx"
  hr: string
  bulletListMarker: "-" | "*" | "+"
  codeBlockStyle: "indented" | "fenced"
  fence: string
  emDelimiter: "*" | "_"
  strongDelimiter: "**" | "__"
  linkStyle: "inlined" | "referenced"
  linkReferenceStyle: "full" | "collapsed" | "shortcut"
  br: string
  preformattedCode: boolean
  keepReplacement: (content: string, node: HtmlElement) => string
}

export interface TurndownMetricsSnapshot {
  elements: number
  rulesApplied: number
  unsupported: number
  textNodes: number
  durationMs: number
}

export class TurndownMetrics {
  elements = 0
  rulesApplied = 0
  unsupported = 0
  textNodes = 0
  durationMs = 0

  snapshot(): TurndownMetricsSnapshot {
    return {
      elements: this.elements,
      rulesApplied: this.rulesApplied,
      unsupported: this.unsupported,
      textNodes: this.textNodes,
      durationMs: this.durationMs,
    }
  }

  reset(): void {
    this.elements = 0
    this.rulesApplied = 0
    this.unsupported = 0
    this.textNodes = 0
    this.durationMs = 0
  }
}

// ---------------------------------------------------------------------------
// Minimal HTML tree
// ---------------------------------------------------------------------------

export interface HtmlElement {
  readonly type: "element"
  readonly tag: string
  readonly attributes: Record<string, string>
  readonly children: HtmlNode[]
  parent?: HtmlElement
}

export interface HtmlText {
  readonly type: "text"
  readonly value: string
}

export interface HtmlComment {
  readonly type: "comment"
  readonly value: string
}

export type HtmlNode = HtmlElement | HtmlText | HtmlComment

const VOID_TAGS = new Set(["br", "hr", "img", "input", "meta", "link", "area", "base", "col", "embed", "source", "track", "wbr"])

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", hellip: "…",
  mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", trade: "™",
}

export function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body: string) => {
    if (body.startsWith("#")) {
      const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1))
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return ENTITIES[body] ?? match
  })
}

function parseAttributes(source: string, start: number): { attributes: Record<string, string>; end: number; selfClosing: boolean } {
  const attributes: Record<string, string> = {}
  let index = start
  while (index < source.length) {
    while (index < source.length && /\s/.test(source[index]!)) index++
    if (source[index] === ">") return { attributes, end: index + 1, selfClosing: false }
    if (source[index] === "/" && source[index + 1] === ">") return { attributes, end: index + 2, selfClosing: true }
    const nameStart = index
    while (index < source.length && !/[\s=>/]/.test(source[index]!)) index++
    const name = source.slice(nameStart, index).toLowerCase()
    if (!name) {
      index++
      continue
    }
    while (index < source.length && /\s/.test(source[index]!)) index++
    if (source[index] !== "=") {
      attributes[name] = ""
      continue
    }
    index++
    while (index < source.length && /\s/.test(source[index]!)) index++
    const quote = source[index]
    if (quote === '"' || quote === "'") {
      index++
      const valueStart = index
      while (index < source.length && source[index] !== quote) index++
      attributes[name] = decodeEntities(source.slice(valueStart, index))
      index++
    } else {
      const valueStart = index
      while (index < source.length && !/[\s>]/.test(source[index]!)) index++
      attributes[name] = decodeEntities(source.slice(valueStart, index))
    }
  }
  return { attributes, end: index, selfClosing: false }
}

export function parseHtml(source: string): HtmlElement {
  const root: HtmlElement = { type: "element", tag: "#root", attributes: {}, children: [] }
  const stack: HtmlElement[] = [root]
  let index = 0
  const current = () => stack[stack.length - 1]!
  const attach = (parent: HtmlElement, child: HtmlNode): void => {
    if (child.type === "element") child.parent = parent
    parent.children.push(child)
  }

  while (index < source.length) {
    const next = source.indexOf("<", index)
    if (next === -1) {
      if (index < source.length) attach(current(), { type: "text", value: decodeEntities(source.slice(index)) })
      break
    }
    if (next > index) attach(current(), { type: "text", value: decodeEntities(source.slice(index, next)) })
    if (source.startsWith("<!--", next)) {
      const end = source.indexOf("-->", next + 4)
      attach(current(), { type: "comment", value: source.slice(next + 4, end === -1 ? source.length : end) })
      index = end === -1 ? source.length : end + 3
      continue
    }
    if (source.startsWith("<!", next) || source.startsWith("<?", next)) {
      const end = source.indexOf(">", next)
      index = end === -1 ? source.length : end + 1
      continue
    }
    if (source.startsWith("</", next)) {
      const end = source.indexOf(">", next)
      const tag = source.slice(next + 2, end === -1 ? source.length : end).trim().toLowerCase()
      index = end === -1 ? source.length : end + 1
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i]!.tag === tag) {
          stack.length = i
          break
        }
      }
      continue
    }
    const match = /^<([a-zA-Z][^\s/>]*)/.exec(source.slice(next))
    if (!match) {
      attach(current(), { type: "text", value: "<" })
      index = next + 1
      continue
    }
    const tag = match[1]!.toLowerCase()
    const parsed = parseAttributes(source, next + match[0].length)
    const element: HtmlElement = { type: "element", tag, attributes: parsed.attributes, children: [] }
    attach(current(), element)
    index = parsed.end
    if (tag === "script" || tag === "style") {
      const closing = source.toLowerCase().indexOf(`</${tag}`, index)
      index = closing === -1 ? source.length : source.indexOf(">", closing) + 1
      continue
    }
    if (!parsed.selfClosing && !VOID_TAGS.has(tag)) stack.push(element)
  }
  return root
}

function attr(node: HtmlElement, name: string): string | undefined {
  return node.attributes[name]
}

function textOf(node: HtmlNode): string {
  if (node.type === "text") return node.value
  if (node.type === "comment") return ""
  return node.children.map(textOf).join("")
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

export interface RuleContext {
  readonly options: TurndownOptions
  readonly process: (nodes: readonly HtmlNode[]) => string
  readonly escape: (text: string) => string
}

export interface Rule {
  readonly filter: string | readonly string[] | ((node: HtmlElement) => boolean)
  readonly replacement: (content: string, node: HtmlElement, context: RuleContext) => string
}

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "div", "dl", "fieldset", "figcaption", "figure", "footer",
  "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "nav", "ol", "p", "pre",
  "section", "table", "ul", "details", "summary",
])

const SPECIAL_CHARACTERS = /([\\*_`[\]])/g

export function escapeMarkdown(text: string): string {
  return text
    .replace(SPECIAL_CHARACTERS, "\\$1")
    .replace(/^(\s*)([#>+-])(\s)/gm, "$1\\$2$3")
    .replace(/^(\s*)(\d+)\.(\s)/gm, "$1$2\\.$3")
    .replace(/(!\[)/g, "\\$1")
}

function normalizeWhitespace(value: string): string {
  return value.replace(/[ \t\r\n]+/g, " ")
}

function indentLines(value: string, prefix: string): string {
  return value
    .split("\n")
    .map((line, index) => (index === 0 ? line : line.length > 0 ? `${prefix}${line}` : line))
    .join("\n")
}

function wrap(content: string, delimiter: string): string {
  const trimmed = content.trim()
  if (!trimmed) return ""
  return `${delimiter}${trimmed}${delimiter}`
}

function cellText(node: HtmlElement, context: RuleContext): string {
  const content = context.process(node.children).replace(/\n+/g, " ").trim()
  return content.replace(/\|/g, "\\|")
}

const heading = (level: number): Rule => ({
  filter: `h${level}`,
  replacement: (content, _node, context) => {
    const text = content.trim()
    if (!text) return ""
    if (context.options.headingStyle === "setext" && level <= 2) {
      return `\n\n${text}\n${(level === 1 ? "=" : "-").repeat(Math.max(3, text.length))}\n\n`
    }
    return `\n\n${"#".repeat(level)} ${text}\n\n`
  },
})

export const defaultRules: Record<string, Rule> = {
  paragraph: {
    filter: "p",
    replacement: (content) => (content.trim() ? `\n\n${content.trim()}\n\n` : ""),
  },
  lineBreak: {
    filter: "br",
    replacement: (_content, _node, context) => context.options.br,
  },
  heading1: heading(1),
  heading2: heading(2),
  heading3: heading(3),
  heading4: heading(4),
  heading5: heading(5),
  heading6: heading(6),
  blockquote: {
    filter: "blockquote",
    replacement: (content) =>
      content
        .trim()
        .split("\n")
        .map((line) => `> ${line}`.trimEnd())
        .join("\n"),
  },
  list: {
    filter: ["ul", "ol"],
    replacement: (content, node) => {
      const trimmed = content.replace(/^\n+/, "").replace(/\n+$/, "")
      if (!trimmed) return ""
      if (node.parent?.tag === "li") return `\n${trimmed}`
      return `\n\n${trimmed}\n\n`
    },
  },
  listItem: {
    filter: "li",
    replacement: (content, node, context) => {
      const parent = node.parent
      const isOrdered = parent?.tag === "ol"
      const index = parent ? parent.children.filter((child) => child.type === "element" && child.tag === "li").indexOf(node) + 1 : 1
      const start = parent ? Number(attr(parent, "start") ?? "1") : 1
      const marker = isOrdered ? `${start + index - 1}.` : context.options.bulletListMarker
      const checkbox = node.children.find(
        (child): child is HtmlElement => child.type === "element" && child.tag === "input" && attr(child, "type") === "checkbox",
      )
      const prefix = checkbox ? `- [${attr(checkbox, "checked") !== undefined ? "x" : " "}] ` : `${marker} `
      const body = content.trim()
      const lines = body.split("\n")
      const indentation = " ".repeat(prefix.length)
      const formatted = lines
        .map((line, lineIndex) => {
          if (lineIndex === 0) return `${prefix}${line}`
          return line.length > 0 ? `${indentation}${line}` : ""
        })
        .join("\n")
      return `${formatted}\n`
    },
  },
  indentedCodeBlock: {
    filter: (node) =>
      node.tag === "pre" &&
      node.children.length > 0 &&
      node.children.every((child) => child.type === "element" && child.tag === "code"),
    replacement: (content, node, context) => {
      if (context.options.codeBlockStyle === "fenced") return ""
      const code = textOf(node).replace(/\n+$/, "")
      return `\n\n${code
        .split("\n")
        .map((line) => `    ${line}`)
        .join("\n")}\n\n`
    },
  },
  fencedCodeBlock: {
    filter: (node) =>
      node.tag === "pre" &&
      node.children.length > 0 &&
      node.children.every((child) => child.type === "element" && child.tag === "code"),
    replacement: (_content, node, context) => {
      if (context.options.codeBlockStyle === "indented") return ""
      const codeNode = node.children[0] as HtmlElement
      const className = attr(codeNode, "class") ?? ""
      const language = /language-([\w+-]+)/.exec(className)?.[1] ?? ""
      const code = textOf(codeNode).replace(/\n+$/, "")
      const fence = "`".repeat(Math.max(3, longestBacktickRun(code) + 1))
      return `\n\n${fence}${language}\n${code}\n${fence}\n\n`
    },
  },
  horizontalRule: {
    filter: "hr",
    replacement: (_content, _node, context) => `\n\n${context.options.hr}\n\n`,
  },
  inlineLink: {
    filter: (node) => node.tag === "a" && attr(node, "href") !== undefined,
    replacement: (content, node, context) => {
      const href = attr(node, "href") ?? ""
      const title = attr(node, "title")
      const label = content.trim() || href
      if (context.options.linkStyle === "referenced") {
        const id = label.replace(/[^\w]+/g, "-").toLowerCase() || "link"
        const titlePart = title ? ` "${title}"` : ""
        return `[${label}][${id}]\n\n[${id}]: ${href}${titlePart}\n`
      }
      const titlePart = title ? ` "${title}"` : ""
      return `[${label}](${href}${titlePart})`
    },
  },
  emphasis: {
    filter: ["em", "i"],
    replacement: (content, _node, context) => wrap(content, context.options.emDelimiter),
  },
  strong: {
    filter: ["strong", "b"],
    replacement: (content, _node, context) => wrap(content, context.options.strongDelimiter),
  },
  code: {
    filter: (node) => node.tag === "code" && node.parent?.tag !== "pre",
    replacement: (_content, node) => {
      const trimmed = textOf(node).replace(/\n/g, " ")
      const delimiter = trimmed.includes("`") ? "``" : "`"
      return `${delimiter}${trimmed}${delimiter}`
    },
  },
  image: {
    filter: "img",
    replacement: (_content, node) => {
      const src = attr(node, "src") ?? ""
      const alt = attr(node, "alt") ?? ""
      const title = attr(node, "title")
      return `![${alt}](${src}${title ? ` "${title}"` : ""})`
    },
  },
  strikethrough: {
    filter: ["del", "s", "strike"],
    replacement: (content) => wrap(content, "~~"),
  },
  table: {
    filter: "table",
    replacement: (_content, node, context) => {
      const rows = collectRows(node)
      if (rows.length === 0) return ""
      const header = rows[0]!
      const body = rows.slice(1)
      const alignments = header.map((cell) => {
        const align = attr(cell, "align") ?? /text-align:\s*(\w+)/.exec(attr(cell, "style") ?? "")?.[1]
        return align === "center" ? ":---:" : align === "right" ? "---:" : align === "left" ? ":---" : "---"
      })
      const renderRow = (cells: HtmlElement[]) =>
        `| ${cells.map((cell) => cellText(cell, context)).join(" | ")} |`
      const lines = [renderRow(header), `| ${alignments.join(" | ")} |`, ...body.map(renderRow)]
      return `\n\n${lines.join("\n")}\n\n`
    },
  },
  definitionList: {
    filter: "dl",
    replacement: (content) => `\n\n${content.trim()}\n\n`,
  },
  definitionTerm: {
    filter: "dt",
    replacement: (content) => `**${content.trim()}**\n`,
  },
  definitionDescription: {
    filter: "dd",
    replacement: (content) => `: ${content.trim()}\n`,
  },
  figure: {
    filter: "figure",
    replacement: (content) => `\n\n${content.trim()}\n\n`,
  },
  figcaption: {
    filter: "figcaption",
    replacement: (content) => `\n\n_${content.trim()}_\n\n`,
  },
}

function collectRows(table: HtmlElement): HtmlElement[][] {
  const rows: HtmlElement[][] = []
  const walk = (node: HtmlElement) => {
    for (const child of node.children) {
      if (child.type !== "element") continue
      if (child.tag === "tr") {
        rows.push(child.children.filter((cell): cell is HtmlElement => cell.type === "element" && (cell.tag === "td" || cell.tag === "th")))
      } else {
        walk(child)
      }
    }
  }
  walk(table)
  return rows
}

function longestBacktickRun(value: string): number {
  let longest = 0
  for (const match of value.matchAll(/`+/g)) longest = Math.max(longest, match[0].length)
  return longest
}

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------

export class TurndownService {
  options: TurndownOptions
  readonly metrics = new TurndownMetrics()
  readonly #rules: Array<[string, Rule]> = []
  readonly #keep = new Set<string>()
  readonly #remove = new Set<string>()
  readonly #plugins: Array<(service: TurndownService) => void> = []

  constructor(options: Partial<TurndownOptions> = {}) {
    this.options = {
      headingStyle: "atx",
      hr: "* * *",
      bulletListMarker: "-",
      codeBlockStyle: "fenced",
      fence: "```",
      emDelimiter: "*",
      strongDelimiter: "**",
      linkStyle: "inlined",
      linkReferenceStyle: "full",
      br: "  \n",
      preformattedCode: false,
      keepReplacement: (_content: string, node: HtmlElement) => `\n\n${serialize(node)}\n\n`,
      ...options,
    }
    for (const [key, rule] of Object.entries(defaultRules)) this.#rules.push([key, rule])
  }

  addRule(key: string, rule: Rule): this {
    this.#rules.unshift([key, rule])
    return this
  }

  keep(filter: string | readonly string[]): this {
    for (const tag of typeof filter === "string" ? [filter] : filter) this.#keep.add(tag.toLowerCase())
    return this
  }

  remove(filter: string | readonly string[]): this {
    for (const tag of typeof filter === "string" ? [filter] : filter) this.#remove.add(tag.toLowerCase())
    return this
  }

  use(plugin: (service: TurndownService) => void): this {
    this.#plugins.push(plugin)
    plugin(this)
    return this
  }

  turndown(html: string): string {
    const started = performance.now()
    const root = parseHtml(html)
    const output = this.#processNodes(root.children)
    this.metrics.durationMs += performance.now() - started
    return cleanup(output)
  }

  #context(): RuleContext {
    return {
      options: this.options,
      process: (nodes) => this.#processNodes(nodes),
      escape: (text) => escapeMarkdown(text),
    }
  }

  #processNodes(nodes: readonly HtmlNode[]): string {
    let output = ""
    for (const node of nodes) output += this.#processNode(node)
    return output
  }

  #processNode(node: HtmlNode): string {
    if (node.type === "text") {
      this.metrics.textNodes++
      return escapeMarkdown(normalizeWhitespace(node.value))
    }
    if (node.type === "comment") return ""
    this.metrics.elements++
    const tag = node.tag
    if (this.#remove.has(tag)) return ""
    if (this.#keep.has(tag)) return this.options.keepReplacement("", node)
    for (const [key, rule] of this.#rules) {
      if (!matches(rule, node)) continue
      if (key === "indentedCodeBlock" && this.options.codeBlockStyle !== "indented") continue
      if (key === "fencedCodeBlock" && this.options.codeBlockStyle !== "fenced") continue
      const content = this.#processNodes(node.children)
      this.metrics.rulesApplied++
      return rule.replacement(content, node, this.#context())
    }
    this.metrics.unsupported++
    return this.#processNodes(node.children)
  }
}

function matches(rule: Rule, node: HtmlElement): boolean {
  if (typeof rule.filter === "function") return rule.filter(node)
  if (typeof rule.filter === "string") return rule.filter === node.tag
  return rule.filter.includes(node.tag)
}

function serialize(node: HtmlElement): string {
  if (VOID_TAGS.has(node.tag)) return `<${node.tag}>`
  const attributes = Object.entries(node.attributes)
    .map(([name, value]) => ` ${name}="${value.replace(/"/g, "&quot;")}"`)
    .join("")
  return `<${node.tag}${attributes}>${node.children
    .map((child) => (child.type === "text" ? child.value : child.type === "element" ? serialize(child) : ""))
    .join("")}</${node.tag}>`
}

const HARD_BREAK = "\u0000HARD_BREAK\u0000"

export function cleanup(markdown: string): string {
  return markdown
    .replace(/ {2,}\n/g, HARD_BREAK)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "")
    .split(HARD_BREAK)
    .join("  \n")
}

const defaultService = new TurndownService()

/** Convert HTML to Markdown with the default options. */
export function turndown(html: string, options?: Partial<TurndownOptions>): string {
  if (!options) return defaultService.turndown(html)
  return new TurndownService(options).turndown(html)
}

export default turndown
