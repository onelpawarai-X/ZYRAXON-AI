// Copyright (c) 2027 onelpawarai. All rights reserved.

import { escapeHtml } from '@zyraxon-ai/own-meta'

export interface RawHtml {
  __raw: string
}

export interface HtmlElement {
  tag: string
  props: Record<string, unknown>
  children: HtmlNode[]
}

export type HtmlNode =
  | string
  | number
  | bigint
  | boolean
  | null
  | undefined
  | RawHtml
  | HtmlElement
  | PromiseLike<HtmlNode>
  | (() => HtmlNode)
  | HtmlNode[]

const VOID_ELEMENTS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
])

const RAW_TEXT_ELEMENTS = new Set(['script', 'style'])

/** Mark a string as trusted HTML (never escaped). */
export function raw(html: string): RawHtml {
  return { __raw: html }
}

export function isRaw(node: unknown): node is RawHtml {
  return typeof node === 'object' && node !== null && '__raw' in (node as object)
}

export function isElement(node: unknown): node is HtmlElement {
  return typeof node === 'object' && node !== null && 'tag' in (node as object) && 'props' in (node as object)
}

export function Fragment(props: { children?: HtmlNode }): HtmlNode {
  return props.children ?? null
}

/** Hyperscript helper: `h('div', { class: 'a' }, 'text', child)`. */
export function h(
  tag: string | ((props: any) => HtmlNode),
  props?: Record<string, unknown> | null,
  ...children: HtmlNode[]
): HtmlNode {
  if (typeof tag === 'function') return tag({ ...(props ?? {}), children: children.length > 1 ? children : children[0] })
  return { tag, props: props ?? {}, children }
}

function styleToString(style: Record<string, unknown>): string {
  return Object.entries(style)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([key, value]) => {
      const property = key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)
      return `${property}:${String(value)}`
    })
    .join(';')
}

function classToString(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.filter(Boolean).join(' ')
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value)
      .filter(([, enabled]) => Boolean(enabled))
      .map(([name]) => name)
      .join(' ')
  }
  return ''
}

function renderAttributes(props: Record<string, unknown>): string {
  let out = ''
  for (const [key, value] of Object.entries(props)) {
    if (key === 'children' || key === 'innerHTML' || key === 'ref') continue
    if (key.startsWith('on') && typeof value === 'function') continue
    if (value === undefined || value === null || value === false) continue
    if (key === 'style') {
      const style = typeof value === 'string' ? value : styleToString(value as Record<string, unknown>)
      if (style) out += ` style="${escapeHtml(style)}"`
      continue
    }
    if (key === 'class' || key === 'className') {
      const classes = classToString(value)
      if (classes) out += ` class="${escapeHtml(classes)}"`
      continue
    }
    if (value === true) {
      out += ` ${key}`
      continue
    }
    if (typeof value === 'function' || typeof value === 'symbol') continue
    out += ` ${key}="${escapeHtml(String(value))}"`
  }
  return out
}

function renderSync(node: HtmlNode): string {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string') return escapeHtml(node)
  if (typeof node === 'number' || typeof node === 'bigint') return String(node)
  if (typeof node === 'function') return renderSync((node as () => HtmlNode)())
  if (Array.isArray(node)) return node.map(renderSync).join('')
  if (isRaw(node)) return node.__raw
  if (typeof (node as PromiseLike<HtmlNode>).then === 'function') {
    throw new Error('[own-start] async node passed to renderToString; use renderToStream instead')
  }
  const element = node as HtmlElement
  const attributes = renderAttributes(element.props)
  const open = `<${element.tag}${attributes}>`
  if (VOID_ELEMENTS.has(element.tag)) return open
  if (element.tag === 'script' || element.tag === 'style') {
    const inner = element.children
      .map((child) => (isRaw(child) ? child.__raw : typeof child === 'string' ? child : renderSync(child)))
      .join('')
    return `${open}${inner}</${element.tag}>`
  }
  const innerHTML = element.props.innerHTML
  const children = innerHTML !== undefined ? (typeof innerHTML === 'string' ? raw(innerHTML) : (innerHTML as HtmlNode)) : element.children
  const content = Array.isArray(children) ? children.map(renderSync).join('') : renderSync(children as HtmlNode)
  return `${open}${content}</${element.tag}>`
}

/** Render a node tree to a string. Throws on unresolved async nodes. */
export function renderToString(node: HtmlNode): string {
  return renderSync(node)
}

export function isVoidElement(tag: string): boolean {
  return VOID_ELEMENTS.has(tag)
}

export function isRawTextElement(tag: string): boolean {
  return RAW_TEXT_ELEMENTS.has(tag)
}

const encoder = new TextEncoder()

/**
 * Stream a node tree: synchronous parts are flushed immediately, async nodes
 * are awaited in document order so the browser can paint progressively.
 */
export function renderToStream(node: HtmlNode): ReadableStream<Uint8Array> {
  let cancelled = false
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const push = (text: string) => {
        if (!cancelled && text) controller.enqueue(encoder.encode(text))
      }
      const walk = async (current: HtmlNode): Promise<void> => {
        if (cancelled) return
        if (current === null || current === undefined || current === false || current === true) return
        if (typeof current === 'string') return push(escapeHtml(current))
        if (typeof current === 'number' || typeof current === 'bigint') return push(String(current))
        if (typeof current === 'function') return walk((current as () => HtmlNode)())
        if (Array.isArray(current)) {
          for (const child of current) await walk(child)
          return
        }
        if (isRaw(current)) return push(current.__raw)
        if (typeof (current as PromiseLike<HtmlNode>).then === 'function') {
          push('<!--suspense-->')
          const resolved = await (current as PromiseLike<HtmlNode>)
          return walk(resolved)
        }
        const element = current as HtmlElement
        const attributes = renderAttributes(element.props)
        const open = `<${element.tag}${attributes}>`
        push(open)
        if (VOID_ELEMENTS.has(element.tag)) return
        for (const child of element.children) await walk(child)
        push(`</${element.tag}>`)
      }
      try {
        await walk(node)
        if (!cancelled) controller.close()
      } catch (error) {
        controller.error(error)
      }
    },
    cancel() {
      cancelled = true
    },
  })
}

/** Collect a stream into a string (tests, non-streaming responses). */
export async function streamToString(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder()
  let out = ''
  const reader = stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    out += decoder.decode(value, { stream: true })
  }
  out += decoder.decode()
  return out
}
