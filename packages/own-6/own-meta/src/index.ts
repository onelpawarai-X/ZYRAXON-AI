// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  createComputation,
  createContext,
  createSignal,
  getOwner,
  onCleanup,
  provideContext,
  untrack,
  useContext,
  type Accessor,
} from '@zyraxon-ai/own-reactive'

export type HeadTagName = 'title' | 'meta' | 'link' | 'style' | 'script' | 'base' | 'noscript'

export interface HeadTag {
  tag: HeadTagName
  props: Record<string, string | number | boolean | undefined>
  children?: string
  /** Stable identity used for de-duplication (defaults to tag + identity props). */
  key?: string
  /** Lower numbers render first. */
  priority?: number
}

export interface HeadDocumentLike {
  createElement: (tag: string) => any
  head: { appendChild: (element: any) => void; removeChild: (element: any) => void }
}

export interface HeadOptions {
  /** Template applied to titles, e.g. `'%s — ZYRAXON'`. */
  titleTemplate?: string
  /** Document used on the client. Omit for SSR-only managers. */
  document?: HeadDocumentLike | null
  /** Called whenever the head changes (streaming SSR). */
  onChange?: (tags: HeadTag[]) => void
}

export interface HeadManager {
  readonly tags: Accessor<HeadTag[]>
  readonly title: Accessor<string | null>
  add: (tag: HeadTag) => () => void
  setTitle: (title: string) => () => void
  addMeta: (props: Record<string, string | number | boolean | undefined>) => () => void
  addLink: (props: Record<string, string | number | boolean | undefined>) => () => void
  addStyle: (css: string, props?: Record<string, string>) => () => void
  addScript: (props: Record<string, string | number | boolean | undefined>, content?: string) => () => void
  addBase: (props: Record<string, string>) => () => void
  remove: (key: string) => void
  clear: () => void
  /** Serialized `<head>` contents. */
  render: () => string
  /** Full document head including doctype-free `<head>` wrapper. */
  renderHead: () => string
  /** Apply current tags to the client document (no-op without a document). */
  commit: () => void
  dispose: () => void
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** HTML-escape a value for attribute/text contexts. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ESCAPES[char]!)
}

const VOID_TAGS = new Set(['meta', 'link', 'base'])

function identityOf(tag: HeadTag): string {
  if (tag.key) return tag.key
  const props = tag.props
  if (tag.tag === 'title') return 'title'
  if (tag.tag === 'base') return 'base'
  if (tag.tag === 'meta') {
    if (props.charSet) return 'meta:charset'
    if (props.name) return `meta:name:${props.name}`
    if (props.property) return `meta:property:${props.property}`
    if (props.httpEquiv) return `meta:http-equiv:${props.httpEquiv}`
  }
  if (tag.tag === 'link') {
    if (props.rel === 'canonical') return 'link:canonical'
    if (props.href) return `link:${props.rel ?? ''}:${props.href}`
  }
  if (tag.tag === 'style') return `style:${props.id ?? tag.children ?? ''}`
  if (tag.tag === 'script') return `script:${props.src ?? props.id ?? tag.children ?? ''}`
  return `${tag.tag}:${JSON.stringify(props)}`
}

function attributeName(name: string): string {
  if (name === 'charSet') return 'charset'
  if (name === 'httpEquiv') return 'http-equiv'
  if (name === 'className') return 'class'
  if (name === 'acceptCharset') return 'accept-charset'
  return name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)
}

const PRIORITY: Record<HeadTagName, number> = {
  base: 0,
  title: 10,
  meta: 20,
  link: 30,
  style: 40,
  script: 50,
  noscript: 60,
}

/** Serialize one tag to HTML. */
export function serializeTag(tag: HeadTag): string {
  const attributes = Object.entries(tag.props)
    .filter(([, value]) => value !== undefined && value !== false)
    .map(([name, value]) => (value === true ? attributeName(name) : `${attributeName(name)}="${escapeHtml(String(value))}"`))
    .join(' ')
  const open = attributes ? `<${tag.tag} ${attributes}>` : `<${tag.tag}>`
  if (tag.tag === 'title') return `<title>${escapeHtml(tag.children ?? '')}</title>`
  if (VOID_TAGS.has(tag.tag)) return open
  const content = tag.children ? escapeHtml(tag.children) : ''
  return `${open}${content}</${tag.tag}>`
}

/**
 * Document head manager with de-duplication, priority ordering, title
 * templating, SSR serialization and client-side DOM reconciliation.
 */
export function createHead(options?: HeadOptions): HeadManager {
  const [tags, setTags] = createSignal<HeadTag[]>([])
  const [title, setTitleSignal] = createSignal<string | null>(null)
  const mounted = new Map<string, any>()

  const notify = (next: HeadTag[]) => {
    setTags(next)
    options?.onChange?.(next)
  }

  const upsert = (tag: HeadTag): (() => void) => {
    const key = identityOf(tag)
    const priority = tag.priority ?? PRIORITY[tag.tag]
    const withKey: HeadTag = { ...tag, key, priority }
    const next = untrack(tags).filter((existing) => identityOf(existing) !== key)
    next.push(withKey)
    next.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
    notify(next)
    return () => remove(key)
  }

  const remove = (key: string) => {
    notify(untrack(tags).filter((tag) => identityOf(tag) !== key))
  }

  const add: HeadManager['add'] = (tag) => upsert(tag)

  const manager: HeadManager = {
    tags,
    title,
    add,
    setTitle: (value) => {
      setTitleSignal(value)
      const template = options?.titleTemplate
      const rendered = template ? template.replace('%s', value) : value
      return upsert({ tag: 'title', props: {}, children: rendered })
    },
    addMeta: (props) => upsert({ tag: 'meta', props }),
    addLink: (props) => upsert({ tag: 'link', props }),
    addStyle: (css, props) => upsert({ tag: 'style', props: props ?? {}, children: css }),
    addScript: (props, content) => upsert({ tag: 'script', props, children: content }),
    addBase: (props) => upsert({ tag: 'base', props }),
    remove,
    clear: () => {
      notify([])
      setTitleSignal(null)
      if (options?.document) {
        for (const element of mounted.values()) {
          try {
            options.document.head.removeChild(element)
          } catch {
            // element already detached
          }
        }
        mounted.clear()
      }
    },
    render: () => untrack(tags).map(serializeTag).join('\n'),
    renderHead: () => `<head>\n${manager.render()}\n</head>`,
    commit: () => {
      const doc = options?.document
      if (!doc) return
      const current = untrack(tags)
      const keep = new Set<string>()
      for (const tag of current) {
        const key = identityOf(tag)
        keep.add(key)
        const existing = mounted.get(key)
        if (existing) {
          applyAttributes(existing, tag)
          if (tag.children !== undefined) existing.textContent = tag.children
          continue
        }
        const element = doc.createElement(tag.tag)
        applyAttributes(element, tag)
        if (tag.children !== undefined) element.textContent = tag.children
        doc.head.appendChild(element)
        mounted.set(key, element)
      }
      for (const [key, element] of [...mounted]) {
        if (keep.has(key)) continue
        try {
          doc.head.removeChild(element)
        } catch {
          // ignore
        }
        mounted.delete(key)
      }
    },
    dispose: () => {
      manager.clear()
      setTags([])
    },
  }

  if (getOwner()) onCleanup(() => manager.dispose())
  return manager
}

function applyAttributes(element: any, tag: HeadTag): void {
  for (const [name, value] of Object.entries(tag.props)) {
    const attribute = attributeName(name)
    if (value === undefined || value === false) element.removeAttribute?.(attribute)
    else element.setAttribute?.(attribute, value === true ? '' : String(value))
  }
}

const HeadContext = createContext<HeadManager | null>(null, 'head')

/** Provide a head manager to a subtree. */
export function provideHead(head: HeadManager): void {
  provideContext(HeadContext, head)
}

/** Read the nearest head manager (falls back to a detached manager). */
export function useHead(): HeadManager {
  return useContext(HeadContext) ?? fallbackHead
}

let fallbackHead: HeadManager = createHead()

export function setFallbackHead(head: HeadManager): void {
  fallbackHead = head
}

/** Reactive `<title>` registration. */
export function createTitle(value: string | Accessor<string>, head?: HeadManager): () => void {
  const manager = head ?? useHead()
  if (typeof value === 'string') return manager.setTitle(value)
  createComputation(
    () => {
      manager.setTitle(value())
    },
    undefined,
    'computed',
    { name: 'title' },
  )
  return () => manager.remove('title')
}

/** Reactive meta tag registration (props may be accessors). */
export function createMeta(
  props: Record<string, string | number | boolean | undefined | Accessor<any>>,
  head?: HeadManager,
): () => void {
  const manager = head ?? useHead()
  return createComputation(
    () => {
      const resolved: Record<string, any> = {}
      for (const [key, value] of Object.entries(props)) {
        resolved[key] = typeof value === 'function' ? (value as Accessor<any>)() : value
      }
      manager.addMeta(resolved)
    },
    undefined,
    'computed',
    { name: 'meta' },
  ) as unknown as () => void
}

export function createLink(
  props: Record<string, string | number | boolean | undefined | Accessor<any>>,
  head?: HeadManager,
): () => void {
  const manager = head ?? useHead()
  createComputation(
    () => {
      const resolved: Record<string, any> = {}
      for (const [key, value] of Object.entries(props)) {
        resolved[key] = typeof value === 'function' ? (value as Accessor<any>)() : value
      }
      manager.addLink(resolved)
    },
    undefined,
    'computed',
    { name: 'link' },
  )
  return () => manager.clear()
}

export function createStyle(css: string | Accessor<string>, head?: HeadManager): () => void {
  const manager = head ?? useHead()
  if (typeof css === 'string') return manager.addStyle(css)
  createComputation(
    () => {
      manager.addStyle(css())
    },
    undefined,
    'computed',
    { name: 'style' },
  )
  return () => manager.clear()
}

export function createBase(
  props: Record<string, string>,
  head?: HeadManager,
): () => void {
  const manager = head ?? useHead()
  return manager.addBase(props)
}

export { HeadContext }
