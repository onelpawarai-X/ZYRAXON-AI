// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * DOM morphing with keyed child reconciliation, lifecycle hooks and a small
 * built-in DOM implementation so the same code runs in the browser, in Bun and
 * in tests without jsdom.
 */

export type NodeType = 1 | 3 | 8 | 9 | 11

export class DomNode {
  readonly nodeType: NodeType
  parentNode: DomElement | null = null
  childNodes: DomNode[] = []
  nodeValue: string | null = null

  constructor(nodeType: NodeType) {
    this.nodeType = nodeType
  }

  get firstChild(): DomNode | null {
    return this.childNodes[0] ?? null
  }

  get lastChild(): DomNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null
  }

  get nextSibling(): DomNode | null {
    const parent = this.parentNode
    if (!parent) return null
    const index = parent.childNodes.indexOf(this)
    return parent.childNodes[index + 1] ?? null
  }

  appendChild<T extends DomNode>(child: T): T {
    if (child === (this as unknown as DomNode)) return child
    child.parentNode?.removeChild(child)
    child.parentNode = this as unknown as DomElement
    this.childNodes.push(child)
    return child
  }

  insertBefore<T extends DomNode>(child: T, reference: DomNode | null): T {
    if (child === reference) return child
    if (!reference) return this.appendChild(child)
    child.parentNode?.removeChild(child)
    const index = this.childNodes.indexOf(reference)
    child.parentNode = this as unknown as DomElement
    this.childNodes.splice(index === -1 ? this.childNodes.length : index, 0, child)
    return child
  }

  removeChild<T extends DomNode>(child: T): T {
    const index = this.childNodes.indexOf(child)
    if (index >= 0) this.childNodes.splice(index, 1)
    child.parentNode = null
    return child
  }

  replaceChild<T extends DomNode>(next: DomNode, previous: T): T {
    const index = this.childNodes.indexOf(previous)
    if (index >= 0) {
      this.childNodes[index] = next
      next.parentNode = this as unknown as DomElement
      previous.parentNode = null
    }
    return previous
  }

  get textContent(): string {
    if (this.nodeType === 3 || this.nodeType === 8) return this.nodeValue ?? ""
    return this.childNodes.map((child) => child.textContent).join("")
  }

  set textContent(value: string) {
    this.childNodes = []
    if (this.nodeType === 3 || this.nodeType === 8) this.nodeValue = value
    else if (value) this.appendChild(new DomText(value))
  }
}

export class DomText extends DomNode {
  constructor(value: string) {
    super(3)
    this.nodeValue = value
  }
}

export class DomComment extends DomNode {
  constructor(value: string) {
    super(8)
    this.nodeValue = value
  }
}

export class DomElement extends DomNode {
  tagName: string
  readonly attributes = new Map<string, string>()
  value?: string
  checked?: boolean
  selected?: boolean
  disabled?: boolean

  constructor(tagName: string) {
    super(1)
    this.tagName = tagName.toLowerCase()
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name.toLowerCase()) ?? null
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name.toLowerCase(), value)
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name.toLowerCase())
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name.toLowerCase())
  }

  get id(): string {
    return this.getAttribute("id") ?? ""
  }

  get className(): string {
    return this.getAttribute("class") ?? ""
  }

  get innerHTML(): string {
    return this.childNodes.map(serializeNode).join("")
  }

  set innerHTML(html: string) {
    this.childNodes = []
    for (const node of parseFragment(html)) this.appendChild(node)
  }

  get outerHTML(): string {
    return serializeNode(this)
  }

  querySelectorAll(selector: string): DomElement[] {
    const [tag, className] = selector.startsWith(".") ? [undefined, selector.slice(1)] : [selector, undefined]
    const out: DomElement[] = []
    const walk = (node: DomNode) => {
      for (const child of node.childNodes) {
        if (child instanceof DomElement) {
          if ((!tag || child.tagName === tag.toLowerCase()) && (!className || child.className.split(/\s+/).includes(className))) {
            out.push(child)
          }
          walk(child)
        }
      }
    }
    walk(this)
    return out
  }
}

export class DomFragment extends DomNode {
  constructor() {
    super(11)
  }
}

export class DomDocument extends DomNode {
  constructor() {
    super(9)
  }

  createElement(tagName: string): DomElement {
    return new DomElement(tagName)
  }

  createTextNode(value: string): DomText {
    return new DomText(value)
  }

  createComment(value: string): DomComment {
    return new DomComment(value)
  }

  createDocumentFragment(): DomFragment {
    return new DomFragment()
  }

  get body(): DomElement {
    let body = this.childNodes.find((child): child is DomElement => child instanceof DomElement && child.tagName === "body")
    if (!body) {
      body = new DomElement("body")
      this.appendChild(body)
    }
    return body
  }
}

export function createDocument(): DomDocument {
  return new DomDocument()
}

const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])

export function serializeNode(node: DomNode): string {
  if (node instanceof DomText) return escapeText(node.nodeValue ?? "")
  if (node instanceof DomComment) return `<!--${node.nodeValue ?? ""}-->`
  if (node instanceof DomElement) {
    const attributes = [...node.attributes]
      .map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`)
      .join("")
    if (VOID_TAGS.has(node.tagName)) return `<${node.tagName}${attributes}>`
    return `<${node.tagName}${attributes}>${node.childNodes.map(serializeNode).join("")}</${node.tagName}>`
  }
  return node.childNodes.map(serializeNode).join("")
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" }

function decode(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body.startsWith("#")) {
      const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number(body.slice(1))
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return ENTITIES[body] ?? match
  })
}

/** Parse an HTML fragment into nodes. */
export function parseFragment(html: string): DomNode[] {
  const root = new DomFragment()
  const stack: DomNode[] = [root]
  let index = 0
  const current = () => stack[stack.length - 1]!
  while (index < html.length) {
    const next = html.indexOf("<", index)
    if (next === -1) {
      current().appendChild(new DomText(decode(html.slice(index))))
      break
    }
    if (next > index) current().appendChild(new DomText(decode(html.slice(index, next))))
    if (html.startsWith("<!--", next)) {
      const end = html.indexOf("-->", next + 4)
      current().appendChild(new DomComment(html.slice(next + 4, end === -1 ? html.length : end)))
      index = end === -1 ? html.length : end + 3
      continue
    }
    if (html.startsWith("</", next)) {
      const end = html.indexOf(">", next)
      const tag = html.slice(next + 2, end === -1 ? html.length : end).trim().toLowerCase()
      index = end === -1 ? html.length : end + 1
      for (let i = stack.length - 1; i > 0; i--) {
        const candidate = stack[i]
        if (candidate instanceof DomElement && candidate.tagName === tag) {
          stack.length = i
          break
        }
      }
      continue
    }
    const match = /^<([a-zA-Z][^\s/>]*)/.exec(html.slice(next))
    if (!match) {
      current().appendChild(new DomText("<"))
      index = next + 1
      continue
    }
    const element = new DomElement(match[1]!)
    let cursor = next + match[0].length
    let selfClosing = false
    while (cursor < html.length) {
      while (cursor < html.length && /\s/.test(html[cursor]!)) cursor++
      if (html[cursor] === ">") {
        cursor++
        break
      }
      if (html[cursor] === "/" && html[cursor + 1] === ">") {
        cursor += 2
        selfClosing = true
        break
      }
      const nameStart = cursor
      while (cursor < html.length && !/[\s=>/]/.test(html[cursor]!)) cursor++
      const name = html.slice(nameStart, cursor)
      while (cursor < html.length && /\s/.test(html[cursor]!)) cursor++
      let value = ""
      if (html[cursor] === "=") {
        cursor++
        while (cursor < html.length && /\s/.test(html[cursor]!)) cursor++
        const quote = html[cursor]
        if (quote === '"' || quote === "'") {
          cursor++
          const valueStart = cursor
          while (cursor < html.length && html[cursor] !== quote) cursor++
          value = html.slice(valueStart, cursor)
          cursor++
        } else {
          const valueStart = cursor
          while (cursor < html.length && !/[\s>]/.test(html[cursor]!)) cursor++
          value = html.slice(valueStart, cursor)
        }
      }
      if (name) element.setAttribute(name, decode(value))
    }
    current().appendChild(element)
    index = cursor
    if (!selfClosing && !VOID_TAGS.has(element.tagName)) stack.push(element)
  }
  return root.childNodes
}

export interface MorphOptions {
  readonly childrenOnly?: boolean
  readonly getNodeKey?: (node: DomNode) => string | number | undefined
  readonly onBeforeElUpdated?: (from: DomElement, to: DomElement) => boolean | void
  readonly onBeforeNodeAdded?: (node: DomNode) => boolean | void
  readonly onBeforeNodeDiscarded?: (node: DomNode) => boolean | void
  readonly onNodeAdded?: (node: DomNode) => void
  readonly onNodeDiscarded?: (node: DomNode) => void
  readonly onElUpdated?: (element: DomElement) => void
  readonly metrics?: MorphMetrics
}

export interface MorphMetricsSnapshot {
  added: number
  removed: number
  updated: number
  attributes: number
  skipped: number
}

export class MorphMetrics {
  added = 0
  removed = 0
  updated = 0
  attributes = 0
  skipped = 0

  snapshot(): MorphMetricsSnapshot {
    return { added: this.added, removed: this.removed, updated: this.updated, attributes: this.attributes, skipped: this.skipped }
  }

  reset(): void {
    this.added = 0
    this.removed = 0
    this.updated = 0
    this.attributes = 0
    this.skipped = 0
  }
}

const SKIP_PROPERTIES = new Set(["value", "checked", "selected", "disabled", "muted", "indeterminate"])

function keyOf(node: DomNode, options: MorphOptions): string | number | undefined {
  if (options.getNodeKey) return options.getNodeKey(node)
  if (node instanceof DomElement) {
    const id = node.getAttribute("id")
    if (id !== null) return `id:${id}`
    const key = node.getAttribute("data-key")
    if (key !== null) return `key:${key}`
  }
  return undefined
}

function sameKind(from: DomNode, to: DomNode): boolean {
  if (from.nodeType !== to.nodeType) return false
  if (from instanceof DomElement && to instanceof DomElement) return from.tagName === to.tagName
  return true
}

function syncAttributes(from: DomElement, to: DomElement, options: MorphOptions): void {
  for (const [name, value] of [...from.attributes]) {
    if (!to.hasAttribute(name)) {
      from.removeAttribute(name)
      if (options.metrics) options.metrics.attributes++
    } else if (to.getAttribute(name) !== value) {
      from.setAttribute(name, to.getAttribute(name)!)
      if (options.metrics) options.metrics.attributes++
    }
  }
  for (const [name, value] of to.attributes) {
    if (from.getAttribute(name) !== value) {
      from.setAttribute(name, value)
      if (options.metrics) options.metrics.attributes++
    }
  }
  if (from.tagName === "input" || from.tagName === "textarea" || from.tagName === "select") {
    const targetValue = to.value ?? to.getAttribute("value")
    if (targetValue !== null && targetValue !== undefined && from.value !== targetValue) {
      from.value = targetValue
      if (options.metrics) options.metrics.attributes++
    }
  }
  for (const attribute of ["checked", "selected", "disabled", "multiple", "readonly"] as const) {
    if (to.hasAttribute(attribute) !== from.hasAttribute(attribute)) {
      if (to.hasAttribute(attribute)) from.setAttribute(attribute, "")
      else from.removeAttribute(attribute)
      if (options.metrics) options.metrics.attributes++
    }
  }
  for (const property of SKIP_PROPERTIES) {
    const target = to as unknown as Record<string, unknown>
    const source = from as unknown as Record<string, unknown>
    if (target[property] !== undefined && target[property] !== source[property]) {
      source[property] = target[property]
      if (options.metrics) options.metrics.attributes++
    }
  }
}

function addNode(node: DomNode, parent: DomNode, reference: DomNode | null, options: MorphOptions): void {
  if (options.onBeforeNodeAdded && options.onBeforeNodeAdded(node) === false) return
  parent.insertBefore(node, reference)
  if (options.metrics) options.metrics.added++
  options.onNodeAdded?.(node)
}

function discardNode(node: DomNode, options: MorphOptions): void {
  if (options.onBeforeNodeDiscarded && options.onBeforeNodeDiscarded(node) === false) return
  node.parentNode?.removeChild(node)
  if (options.metrics) options.metrics.removed++
  options.onNodeDiscarded?.(node)
}

function morphChildren(from: DomElement | DomFragment, to: DomElement | DomFragment, options: MorphOptions): void {
  const fromChildren = [...from.childNodes]
  const toChildren = [...to.childNodes]
  const keyed = new Map<string | number, DomNode>()
  for (const child of fromChildren) {
    const key = keyOf(child, options)
    if (key !== undefined) keyed.set(key, child)
  }

  const used = new Set<DomNode>()
  let reference: DomNode | null = fromChildren[0] ?? null

  for (const target of toChildren) {
    const targetKey = keyOf(target, options)
    let match: DomNode | undefined
    if (targetKey !== undefined) match = keyed.get(targetKey)
    if (!match) {
      // Fall back to the same positional node when the tag matches.
      const candidate = fromChildren[toChildren.indexOf(target)]
      if (candidate && !used.has(candidate) && sameKind(candidate, target) && keyOf(candidate, options) === undefined) {
        match = candidate
      }
    }
    if (match && used.has(match)) match = undefined

    if (!match) {
      addNode(target, from, reference, options)
      continue
    }
    used.add(match)
    morphNode(match, target, options)
    if (match === reference) reference = match.nextSibling
    else from.insertBefore(match, reference)
  }

  for (const child of fromChildren) {
    if (!used.has(child)) discardNode(child, options)
  }
}

function morphNode(from: DomNode, to: DomNode, options: MorphOptions): void {
  if (!sameKind(from, to)) {
    if (!from.parentNode) return
    const parent = from.parentNode
    if (options.onBeforeNodeAdded && options.onBeforeNodeAdded(to) === false) return
    parent.replaceChild(to, from)
    if (options.metrics) {
      options.metrics.added++
      options.metrics.removed++
    }
    options.onNodeAdded?.(to)
    options.onNodeDiscarded?.(from)
    return
  }

  if (from instanceof DomElement && to instanceof DomElement) {
    if (options.onBeforeElUpdated && options.onBeforeElUpdated(from, to) === false) {
      if (options.metrics) options.metrics.skipped++
      return
    }
    syncAttributes(from, to, options)
    morphChildren(from, to, options)
    if (options.metrics) options.metrics.updated++
    options.onElUpdated?.(from)
    return
  }

  if ((from instanceof DomText || from instanceof DomComment) && from.nodeValue !== to.nodeValue) {
    from.nodeValue = to.nodeValue
    if (options.metrics) options.metrics.updated++
  }
}

/**
 * Morph `fromNode` in place to match `toNode` (a node, a fragment or an HTML
 * string). Returns the node that now represents the result.
 */
export function morph(fromNode: DomNode | string, toNode: DomNode | string, options: MorphOptions = {}): DomNode {
  const from = typeof fromNode === "string" ? parseSingle(fromNode) : fromNode
  const to = typeof toNode === "string" ? parseSingle(toNode) : toNode
  if (!from) throw new Error("morph: fromNode produced no nodes")
  if (!to) throw new Error("morph: toNode produced no nodes")

  if (options.childrenOnly) {
    morphChildren(from as DomElement, to as DomElement, options)
    return from
  }
  morphNode(from, to, options)
  return from.parentNode ? from : to
}

function parseSingle(html: string): DomNode | null {
  const nodes = parseFragment(html)
  const element = nodes.find((node) => node instanceof DomElement)
  return element ?? nodes[0] ?? null
}

/** Morph two HTML strings and return the resulting HTML. */
export function morphHtml(fromHtml: string, toHtml: string, options: MorphOptions = {}): string {
  const from = parseSingle(fromHtml)
  const to = parseSingle(toHtml)
  if (!from || !to) return toHtml
  morph(from, to, options)
  return serializeNode(from.parentNode ?? from)
}

export const morphdom = morph
export default morph
