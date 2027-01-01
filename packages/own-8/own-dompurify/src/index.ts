// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * HTML sanitizer.
 *
 * Input is parsed into a small tree, sanitized against tag/attribute
 * allowlists with per-tag attribute policy, then re-serialized from scratch.
 * Re-serializing (instead of patching the input string) is what makes the
 * classic mXSS vectors fail: attribute values are escaped on output, and
 * foreign-content parsing tricks cannot smuggle a live element past the
 * allowlist.
 */

export interface SanitizerConfig {
  readonly ALLOWED_TAGS?: readonly string[]
  readonly ALLOWED_ATTR?: readonly string[]
  readonly ADD_TAGS?: readonly string[]
  readonly ADD_ATTR?: readonly string[]
  readonly FORBID_TAGS?: readonly string[]
  readonly FORBID_ATTR?: readonly string[]
  readonly ALLOW_DATA_ATTR?: boolean
  readonly ALLOW_ARIA_ATTR?: boolean
  readonly ALLOW_COMMENTS?: boolean
  readonly ALLOW_UNKNOWN_PROTOCOLS?: boolean
  readonly ALLOWED_URI_REGEXP?: RegExp
  readonly KEEP_CONTENT?: boolean
  readonly USE_PROFILES?: { readonly html?: boolean; readonly svg?: boolean; readonly mathMl?: boolean }
  /** Remove template delimiters so sanitized output cannot be re-evaluated. */
  readonly SAFE_FOR_TEMPLATES?: boolean
  readonly metrics?: SanitizerMetrics
}

export interface SanitizerMetricsSnapshot {
  elements: number
  attributes: number
  removedElements: number
  removedAttributes: number
  removedComments: number
  blockedUris: number
  textNodes: number
}

export class SanitizerMetrics {
  elements = 0
  attributes = 0
  removedElements = 0
  removedAttributes = 0
  removedComments = 0
  blockedUris = 0
  textNodes = 0

  snapshot(): SanitizerMetricsSnapshot {
    return {
      elements: this.elements,
      attributes: this.attributes,
      removedElements: this.removedElements,
      removedAttributes: this.removedAttributes,
      removedComments: this.removedComments,
      blockedUris: this.blockedUris,
      textNodes: this.textNodes,
    }
  }

  reset(): void {
    this.elements = 0
    this.attributes = 0
    this.removedElements = 0
    this.removedAttributes = 0
    this.removedComments = 0
    this.blockedUris = 0
    this.textNodes = 0
  }
}

// ---------------------------------------------------------------------------
// Allowlists
// ---------------------------------------------------------------------------

export const HTML_TAGS = [
  "a", "abbr", "address", "article", "aside", "b", "bdi", "bdo", "blockquote", "br", "caption", "cite",
  "code", "col", "colgroup", "dd", "del", "details", "dfn", "div", "dl", "dt", "em", "figcaption",
  "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "i", "img", "ins",
  "kbd", "li", "main", "mark", "nav", "ol", "p", "pre", "q", "rp", "rt", "ruby", "s", "samp", "button",
  "section", "small", "span", "strong", "sub", "summary", "sup", "table", "tbody", "td", "tfoot", "th",
  "thead", "time", "tr", "u", "ul", "var", "wbr",
]

export const SVG_TAGS = [
  "svg", "g", "path", "circle", "rect", "line", "polygon", "polyline", "ellipse", "text", "tspan",
  "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern", "title",
]

export const MATHML_TAGS = [
  "math", "mrow", "mi", "mn", "mo", "ms", "mtext", "mspace", "msup", "msub", "msubsup", "mfrac",
  "msqrt", "mroot", "mover", "munder", "munderover", "mtable", "mtr", "mtd", "mstyle", "mphantom",
  "menclose", "annotation", "semantics",
]

export const GLOBAL_ATTR = [
  "id", "class", "title", "lang", "dir", "role", "tabindex", "hidden", "translate", "slot", "part", "style",
  "aria-label", "aria-labelledby", "aria-describedby", "aria-hidden", "aria-expanded", "aria-live",
  "aria-current", "aria-controls", "aria-haspopup", "aria-pressed", "aria-selected", "aria-valuemax",
  "aria-valuemin", "aria-valuenow", "aria-valuetext", "aria-level", "aria-orientation", "aria-roledescription",
]

export const TAG_ATTR: Readonly<Record<string, readonly string[]>> = {
  a: ["href", "hreflang", "name", "target", "rel", "download", "type", "referrerpolicy"],
  img: ["src", "alt", "width", "height", "loading", "decoding", "srcset", "sizes", "crossorigin", "referrerpolicy"],
  ol: ["start", "reversed", "type"],
  ul: ["type"],
  li: ["value"],
  td: ["colspan", "rowspan", "headers", "scope"],
  th: ["colspan", "rowspan", "headers", "scope", "abbr"],
  col: ["span", "width"],
  colgroup: ["span", "width"],
  table: ["summary", "width", "border", "cellpadding", "cellspacing"],
  time: ["datetime"],
  blockquote: ["cite"],
  q: ["cite"],
  del: ["cite", "datetime"],
  ins: ["cite", "datetime"],
  details: ["open"],
  button: ["type", "name", "value", "disabled"],
  svg: ["viewBox", "width", "height", "xmlns", "fill", "stroke", "preserveAspectRatio"],
  g: ["transform", "fill", "stroke"],
  path: ["d", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "transform", "opacity"],
  circle: ["cx", "cy", "r", "fill", "stroke", "stroke-width", "transform", "opacity"],
  rect: ["x", "y", "width", "height", "rx", "ry", "fill", "stroke", "stroke-width", "transform", "opacity"],
  line: ["x1", "y1", "x2", "y2", "stroke", "stroke-width", "transform"],
  polygon: ["points", "fill", "stroke", "stroke-width", "transform"],
  polyline: ["points", "fill", "stroke", "stroke-width", "transform"],
  ellipse: ["cx", "cy", "rx", "ry", "fill", "stroke", "stroke-width", "transform"],
  text: ["x", "y", "dx", "dy", "text-anchor", "font-size", "font-family", "fill", "transform"],
  tspan: ["x", "y", "dx", "dy", "text-anchor", "font-size", "fill"],
  linearGradient: ["x1", "y1", "x2", "y2", "gradientUnits", "gradientTransform"],
  radialGradient: ["cx", "cy", "r", "gradientUnits", "gradientTransform"],
  stop: ["offset", "stop-color", "stop-opacity"],
  math: ["display", "xmlns"],
  mstyle: ["mathvariant", "mathcolor", "mathbackground", "displaystyle", "scriptlevel"],
  mfrac: ["linethickness", "bevelled"],
  mspace: ["width", "height", "depth"],
  mover: ["accent"],
  munder: ["accentunder"],
  mtable: ["columnalign", "rowspacing", "columnspacing"],
  mtd: ["columnalign", "rowspan", "columnspan"],
  annotation: ["encoding"],
}

const RAW_TEXT_TAGS = new Set(["script", "style", "xmp", "iframe", "noembed", "noframes", "plaintext"])

// ---------------------------------------------------------------------------
// HTML parsing
// ---------------------------------------------------------------------------

export type HtmlNode = HtmlElement | HtmlText | HtmlComment

export interface HtmlElement {
  readonly type: "element"
  readonly tag: string
  readonly attributes: Array<{ name: string; value: string }>
  readonly children: HtmlNode[]
}

export interface HtmlText {
  readonly type: "text"
  readonly value: string
}

export interface HtmlComment {
  readonly type: "comment"
  readonly value: string
}

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source",
  "track", "wbr", "path", "circle", "rect", "line", "polygon", "polyline", "ellipse", "stop",
])

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  colon: ":",
  tab: "\t",
  newline: "\n",
  sol: "/",
  lpar: "(",
  rpar: ")",
  semi: ";",
  equals: "=",
  copy: "©",
  reg: "®",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
}

export function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);?/g, (match, body: string) => {
    if (body.startsWith("#")) {
      const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1))
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match
      return String.fromCodePoint(code)
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match
  })
}

function parseAttributes(source: string, start: number): { attributes: HtmlElement["attributes"]; end: number; selfClosing: boolean } {
  const attributes: HtmlElement["attributes"] = []
  let index = start
  while (index < source.length) {
    while (index < source.length && /\s/.test(source[index]!)) index++
    if (source[index] === ">") return { attributes, end: index + 1, selfClosing: false }
    if (source[index] === "/" && source[index + 1] === ">") return { attributes, end: index + 2, selfClosing: true }
    if (index >= source.length) break
    const nameStart = index
    while (index < source.length && !/[\s=>/]/.test(source[index]!)) index++
    const name = source.slice(nameStart, index)
    if (!name) {
      index++
      continue
    }
    while (index < source.length && /\s/.test(source[index]!)) index++
    if (source[index] !== "=") {
      attributes.push({ name: name.toLowerCase(), value: "" })
      continue
    }
    index++
    while (index < source.length && /\s/.test(source[index]!)) index++
    const quote = source[index]
    if (quote === '"' || quote === "'") {
      index++
      const valueStart = index
      while (index < source.length && source[index] !== quote) index++
      attributes.push({ name: name.toLowerCase(), value: source.slice(valueStart, index) })
      index++
      continue
    }
    const valueStart = index
    while (index < source.length && !/[\s>]/.test(source[index]!)) index++
    attributes.push({ name: name.toLowerCase(), value: source.slice(valueStart, index) })
  }
  return { attributes, end: index, selfClosing: false }
}

/** Parse an HTML fragment into a tree. Tolerant of unclosed and stray tags. */
export function parseHtml(source: string): HtmlNode[] {
  const root: HtmlElement = { type: "element", tag: "#document", attributes: [], children: [] }
  const stack: HtmlElement[] = [root]
  let index = 0

  const current = () => stack[stack.length - 1]!

  while (index < source.length) {
    const nextTag = source.indexOf("<", index)
    if (nextTag === -1) {
      current().children.push({ type: "text", value: decodeEntities(source.slice(index)) })
      break
    }
    if (nextTag > index) {
      current().children.push({ type: "text", value: decodeEntities(source.slice(index, nextTag)) })
    }
    if (source.startsWith("<!--", nextTag)) {
      const end = source.indexOf("-->", nextTag + 4)
      const value = source.slice(nextTag + 4, end === -1 ? source.length : end)
      current().children.push({ type: "comment", value })
      index = end === -1 ? source.length : end + 3
      continue
    }
    if (source.startsWith("<!", nextTag) || source.startsWith("<?", nextTag)) {
      const end = source.indexOf(">", nextTag)
      index = end === -1 ? source.length : end + 1
      continue
    }
    if (source.startsWith("</", nextTag)) {
      const end = source.indexOf(">", nextTag)
      const tag = source.slice(nextTag + 2, end === -1 ? source.length : end).trim().toLowerCase()
      index = end === -1 ? source.length : end + 1
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i]!.tag.toLowerCase() === tag) {
          stack.length = i
          break
        }
      }
      continue
    }
    const nameMatch = /^<([a-zA-Z][^\s/>]*)/.exec(source.slice(nextTag))
    if (!nameMatch) {
      current().children.push({ type: "text", value: "<" })
      index = nextTag + 1
      continue
    }
    const tag = nameMatch[1]!.toLowerCase()
    const parsed = parseAttributes(source, nextTag + nameMatch[0].length)
    const element: HtmlElement = { type: "element", tag, attributes: parsed.attributes, children: [] }
    current().children.push(element)
    index = parsed.end

    if (RAW_TEXT_TAGS.has(tag) && !parsed.selfClosing) {
      const closing = source.toLowerCase().indexOf(`</${tag}`, index)
      const content = source.slice(index, closing === -1 ? source.length : closing)
      element.children.push({ type: "text", value: content })
      if (closing === -1) {
        index = source.length
      } else {
        const closeEnd = source.indexOf(">", closing)
        index = closeEnd === -1 ? source.length : closeEnd + 1
      }
      continue
    }
    if (!parsed.selfClosing && !VOID_TAGS.has(tag)) stack.push(element)
  }
  return root.children
}

// ---------------------------------------------------------------------------
// Sanitizer
// ---------------------------------------------------------------------------

const SAFE_SCHEMES = new Set(["http", "https", "mailto", "tel", "ftp", "ftps", "callto", "sms", "cid", "xmpp"])

const DEFAULT_URI_REGEXP = /^(?:(?:https?|mailto|tel|ftp|ftps|cid|xmpp|sms|callto):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i

const UNSAFE_CSS_PROPERTIES = new Set([
  "behavior", "-moz-binding", "position", "top", "left", "right", "bottom", "z-index", "content",
  "expression", "filter", "background-image", "list-style-image", "border-image-source", "cursor",
])

const UNSAFE_CSS_VALUE = /(?:expression\s*\(|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|@import|behavior\s*:|-moz-binding)/i

export function sanitizeStyle(value: string): string {
  const declarations: string[] = []
  for (const part of value.split(";")) {
    const colon = part.indexOf(":")
    if (colon === -1) continue
    const property = part.slice(0, colon).trim().toLowerCase()
    const rawValue = part.slice(colon + 1).trim()
    if (!/^[a-z-]+$/.test(property)) continue
    if (UNSAFE_CSS_PROPERTIES.has(property)) continue
    if (UNSAFE_CSS_VALUE.test(rawValue)) continue
    if (/url\s*\(/i.test(rawValue) && !/url\s*\(\s*['"]?(?:https?:|\/|\.|#)/i.test(rawValue)) continue
    declarations.push(`${property}:${rawValue}`)
  }
  return declarations.join(";")
}

function isSafeUri(value: string, config: SanitizerConfig): boolean {
  const decoded = decodeEntities(value).replace(/[\u0000-\u0020\u007f-\u009f]/g, "")
  if (decoded === "") return true
  if (config.ALLOW_UNKNOWN_PROTOCOLS) return true
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.\-]*):/.exec(decoded)
  if (!schemeMatch) return true
  const scheme = schemeMatch[1]!.toLowerCase()
  if (config.ALLOWED_URI_REGEXP) return config.ALLOWED_URI_REGEXP.test(decoded)
  if (scheme === "data") return /^data:image\/(?:png|gif|jpeg|jpg|webp|avif);base64,[a-z0-9+/=]+$/i.test(decoded)
  return SAFE_SCHEMES.has(scheme) || DEFAULT_URI_REGEXP.test(decoded)
}

export type HookName =
  | "uponSanitizeElement"
  | "uponSanitizeAttribute"
  | "beforeSanitizeElements"
  | "afterSanitizeElements"
  | "afterSanitizeAttributes"

export interface HookContext {
  readonly tagName: string
  readonly attributeName?: string
  readonly allowedTags: Set<string>
  readonly allowedAttributes: Set<string>
  attrValue?: string
  keepAttr?: boolean
  keepElement?: boolean
}

export type Hook = (node: HtmlNode, context: HookContext) => void

const DEFAULT_ALLOWED_ATTR = new Set(GLOBAL_ATTR)
for (const attrs of Object.values(TAG_ATTR)) for (const attr of attrs) DEFAULT_ALLOWED_ATTR.add(attr)

export class Sanitizer {
  #config: SanitizerConfig = {}
  readonly #hooks = new Map<HookName, Hook[]>()
  readonly metrics = new SanitizerMetrics()

  constructor(config: SanitizerConfig = {}) {
    this.#config = config
  }

  setConfig(config: SanitizerConfig): void {
    this.#config = { ...this.#config, ...config }
  }

  addHook(name: HookName, hook: Hook): void {
    const list = this.#hooks.get(name) ?? []
    list.push(hook)
    this.#hooks.set(name, list)
  }

  removeHook(name: HookName): void {
    this.#hooks.delete(name)
  }

  #runHooks(name: HookName, node: HtmlNode, context: HookContext): void {
    for (const hook of this.#hooks.get(name) ?? []) hook(node, context)
  }

  #allowedTags(): Set<string> {
    const config = this.#config
    let base: string[]
    if (config.ALLOWED_TAGS) base = [...config.ALLOWED_TAGS]
    else {
      const profiles = config.USE_PROFILES
      base = profiles
        ? [
            ...(profiles.html === false ? [] : HTML_TAGS),
            ...(profiles.svg ? SVG_TAGS : []),
            ...(profiles.mathMl ? MATHML_TAGS : []),
          ]
        : [...HTML_TAGS]
    }
    const tags = new Set(base.map((tag) => tag.toLowerCase()))
    for (const tag of config.ADD_TAGS ?? []) tags.add(tag.toLowerCase())
    for (const tag of config.FORBID_TAGS ?? []) tags.delete(tag.toLowerCase())
    return tags
  }

  #allowedAttributes(tag: string): Set<string> {
    const config = this.#config
    const allowed = new Set<string>(config.ALLOWED_ATTR ?? [...DEFAULT_ALLOWED_ATTR])
    for (const attr of TAG_ATTR[tag] ?? []) allowed.add(attr.toLowerCase())
    for (const attr of config.ADD_ATTR ?? []) allowed.add(attr.toLowerCase())
    for (const attr of config.FORBID_ATTR ?? []) allowed.delete(attr.toLowerCase())
    return allowed
  }

  sanitize(dirty: string): string {
    const tree = parseHtml(dirty)
    const allowedTags = this.#allowedTags()
    const clean = this.#cleanNodes(tree, allowedTags)
    const html = serialize(clean)
    return this.#config.SAFE_FOR_TEMPLATES ? html.replace(/\{\{|\}\}|\{%|%\}|\$\{/g, "") : html
  }

  #cleanNodes(nodes: readonly HtmlNode[], allowedTags: Set<string>): HtmlNode[] {
    const out: HtmlNode[] = []
    for (const node of nodes) {
      if (node.type === "text") {
        this.metrics.textNodes++
        out.push({ type: "text", value: node.value })
        continue
      }
      if (node.type === "comment") {
        if (this.#config.ALLOW_COMMENTS) out.push(node)
        else this.metrics.removedComments++
        continue
      }
      this.metrics.elements++
      const tag = node.tag
      const context: HookContext = { tagName: tag, allowedTags, allowedAttributes: this.#allowedAttributes(tag) }
      this.#runHooks("beforeSanitizeElements", node, context)
      this.#runHooks("uponSanitizeElement", node, context)

      const keepElement = context.keepElement !== false && allowedTags.has(tag)
      const children = RAW_TEXT_TAGS.has(tag) ? [] : this.#cleanNodes(node.children, allowedTags)
      if (!keepElement) {
        this.metrics.removedElements++
        if (this.#config.KEEP_CONTENT !== false && !RAW_TEXT_TAGS.has(tag)) out.push(...children)
        continue
      }
      const attributes = this.#cleanAttributes(node, context)
      const element: HtmlElement = { type: "element", tag, attributes, children }
      this.#runHooks("afterSanitizeAttributes", element, context)
      this.#runHooks("afterSanitizeElements", element, context)
      out.push(element)
    }
    return out
  }

  #cleanAttributes(node: HtmlElement, context: HookContext): HtmlElement["attributes"] {
    const tag = node.tag
    const allowed = context.allowedAttributes
    const out: HtmlElement["attributes"] = []
    for (const attribute of node.attributes) {
      this.metrics.attributes++
      const name = attribute.name.toLowerCase()
      let value = attribute.value
      const hookContext: HookContext = {
        tagName: tag,
        attributeName: name,
        allowedTags: context.allowedTags,
        allowedAttributes: allowed,
        attrValue: value,
        keepAttr: true,
      }
      this.#runHooks("uponSanitizeAttribute", node, hookContext)
      if (hookContext.keepAttr === false) {
        this.metrics.removedAttributes++
        continue
      }
      value = hookContext.attrValue ?? value
      const explicitlyForbidden = this.#config.FORBID_ATTR?.some((attr) => attr.toLowerCase() === name) ?? false
      const permitted =
        !explicitlyForbidden &&
        (allowed.has(name) ||
        (this.#config.ALLOW_DATA_ATTR !== false && name.startsWith("data-")) ||
        (this.#config.ALLOW_ARIA_ATTR !== false && name.startsWith("aria-")))
      if (!permitted || name.startsWith("on") || name === "srcdoc" || name === "formaction") {
        this.metrics.removedAttributes++
        continue
      }
      if (name === "style") {
        const sanitized = sanitizeStyle(value)
        if (!sanitized) {
          this.metrics.removedAttributes++
          continue
        }
        out.push({ name, value: sanitized })
        continue
      }
      if (name === "srcset") {
        const safe = value
          .split(",")
          .map((candidate) => candidate.trim())
          .filter((candidate) => {
            const url = candidate.split(/\s+/)[0] ?? ""
            return isSafeUri(url, this.#config)
          })
        if (safe.length === 0) {
          this.metrics.removedAttributes++
          continue
        }
        out.push({ name, value: safe.join(", ") })
        continue
      }
      const uriAttribute = name === "href" || name === "src" || name === "cite" || name === "xlink:href" || name === "action" || name === "poster"
      if (uriAttribute && !isSafeUri(value, this.#config)) {
        this.metrics.blockedUris++
        this.metrics.removedAttributes++
        continue
      }
      if (name === "target" && value === "_blank") {
        out.push({ name, value })
        continue
      }
      out.push({ name, value })
    }
    if (tag === "a" && out.some((attribute) => attribute.name === "target" && attribute.value === "_blank")) {
      if (!out.some((attribute) => attribute.name === "rel")) out.push({ name: "rel", value: "noopener noreferrer" })
    }
    return out
  }
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

const BOOLEAN_ATTRIBUTES = new Set([
  "checked", "disabled", "selected", "readonly", "multiple", "required", "hidden", "open", "reversed",
  "async", "defer", "autofocus", "novalidate", "formnovalidate",
])

export function serialize(nodes: readonly HtmlNode[]): string {
  let out = ""
  for (const node of nodes) {
    if (node.type === "text") {
      out += escapeText(node.value)
      continue
    }
    if (node.type === "comment") continue
    const attributes = node.attributes
      .map((attribute) =>
        BOOLEAN_ATTRIBUTES.has(attribute.name) && attribute.value === ""
          ? ` ${attribute.name}`
          : ` ${attribute.name}="${escapeAttribute(attribute.value)}"`,
      )
      .join("")
    if (VOID_TAGS.has(node.tag)) {
      out += `<${node.tag}${attributes}>`
      continue
    }
    out += `<${node.tag}${attributes}>${serialize(node.children)}</${node.tag}>`
  }
  return out
}

const defaultSanitizer = new Sanitizer()

/** Sanitize an HTML fragment with the default policy. */
export function sanitize(dirty: string, config?: SanitizerConfig): string {
  if (!config) return defaultSanitizer.sanitize(dirty)
  return new Sanitizer(config).sanitize(dirty)
}

export function addHook(name: HookName, hook: Hook): void {
  defaultSanitizer.addHook(name, hook)
}

export function removeHook(name: HookName): void {
  defaultSanitizer.removeHook(name)
}

export function setConfig(config: SanitizerConfig): void {
  defaultSanitizer.setConfig(config)
}

export const metrics = defaultSanitizer.metrics

/** Tagged template that escapes interpolations before sanitizing. */
export function safeHtml(strings: TemplateStringsArray, ...values: unknown[]): string {
  let raw = strings[0] ?? ""
  for (let i = 0; i < values.length; i++) raw += escapeText(String(values[i])) + (strings[i + 1] ?? "")
  return sanitize(raw)
}

/** True when a URI would be accepted by the sanitizer. */
export function isSafeUriValue(value: string, config: SanitizerConfig = {}): boolean {
  return isSafeUri(value, config)
}

/** Drop everything except text content (useful for previews). */
export function sanitizeToText(dirty: string): string {
  const walk = (nodes: readonly HtmlNode[]): string =>
    nodes
      .map((node) => (node.type === "text" ? node.value : node.type === "element" ? walk(node.children) : ""))
      .join(" ")
  return walk(parseHtml(dirty)).replace(/\s+/g, " ").trim()
}

export default sanitize
