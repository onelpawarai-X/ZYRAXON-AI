// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createComputation, createMemo, createSignal, getOwner, onCleanup, untrack, type Accessor } from '@zyraxon-ai/own-reactive'

export interface MediaQueryListLike {
  matches: boolean
  media: string
  addEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void
  removeEventListener?: (type: 'change', listener: (event: { matches: boolean }) => void) => void
  addListener?: (listener: (event: { matches: boolean }) => void) => void
  removeListener?: (listener: (event: { matches: boolean }) => void) => void
}

export type MatchMediaImpl = (query: string) => MediaQueryListLike

let injected: MatchMediaImpl | null = null
const stats = { queries: 0, listeners: 0, changes: 0 }

export interface MediaStats {
  queries: number
  listeners: number
  changes: number
}

export function mediaStats(): MediaStats {
  return { ...stats }
}

/** Inject a `matchMedia` implementation (SSR, workers, tests). */
export function setMatchMediaImpl(impl: MatchMediaImpl | null): void {
  injected = impl
}

export function getMatchMediaImpl(): MatchMediaImpl | null {
  if (injected) return injected
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return (query) => window.matchMedia(query)
  }
  return null
}

function subscribe(list: MediaQueryListLike, listener: (event: { matches: boolean }) => void): () => void {
  if (list.addEventListener) {
    list.addEventListener('change', listener)
    stats.listeners++
    return () => {
      list.removeEventListener?.('change', listener)
      stats.listeners--
    }
  }
  if (list.addListener) {
    list.addListener(listener)
    stats.listeners++
    return () => {
      list.removeListener?.(listener)
      stats.listeners--
    }
  }
  return () => {}
}

export interface MediaQueryOptions {
  /** Value used when the runtime has no `matchMedia` (SSR). */
  fallback?: boolean
}

/**
 * Reactive media query. Re-subscribes when the query itself is reactive and
 * degrades to `fallback` when no `matchMedia` exists.
 */
export function createMediaQuery(
  query: string | Accessor<string>,
  options?: MediaQueryOptions,
): Accessor<boolean> {
  const [matches, setMatches] = createSignal<boolean>(options?.fallback ?? false)
  let unsubscribe: (() => void) | null = null

  const attach = (value: string) => {
    unsubscribe?.()
    unsubscribe = null
    const impl = getMatchMediaImpl()
    if (!impl) {
      setMatches(options?.fallback ?? false)
      return
    }
    const list = impl(value)
    stats.queries++
    setMatches(list.matches)
    unsubscribe = subscribe(list, (event) => {
      stats.changes++
      setMatches(event.matches)
    })
  }

  if (typeof query === 'string') attach(query)
  else {
    createComputation(
      () => {
        attach(query())
      },
      undefined,
      'computed',
      { name: 'media-query' },
    )
  }

  const dispose = () => unsubscribe?.()
  if (getOwner()) onCleanup(dispose)
  return matches
}

export interface MediaQueryList {
  matches: Accessor<boolean>
  media: Accessor<string>
  dispose: () => void
}

export function createMediaQueryList(
  query: string | Accessor<string>,
  options?: MediaQueryOptions,
): MediaQueryList {
  const [media, setMedia] = createSignal(typeof query === 'string' ? query : untrack(query))
  const matches = createMediaQuery(query, options)
  if (typeof query !== 'string') {
    createComputation(
      () => {
        setMedia(query())
      },
      undefined,
      'computed',
      { name: 'media-query-name' },
    )
  }
  return { matches, media, dispose: () => {} }
}

export type BreakpointMap = Record<string, string | number>

function toQuery(key: string, value: string | number, unit: string): string {
  const size = typeof value === 'number' ? `${value}${unit}` : value
  return `(min-width: ${size})`
}

export interface Breakpoints<T extends BreakpointMap> {
  /** Name of the largest matching breakpoint, or `null`. */
  readonly current: Accessor<string | null>
  readonly matches: { [K in keyof T]: Accessor<boolean> }
  readonly names: readonly string[]
  isAtLeast: (key: keyof T) => boolean
  isBelow: (key: keyof T) => boolean
}

/**
 * Named breakpoints as min-width media queries. `current` resolves to the
 * largest matching breakpoint without re-running when unrelated ones change.
 */
export function createBreakpoints<T extends BreakpointMap>(
  breakpoints: T,
  options?: { unit?: string; fallback?: string },
): Breakpoints<T> {
  const unit = options?.unit ?? 'px'
  const names = Object.keys(breakpoints).sort((a, b) => {
    const left = breakpoints[a]!
    const right = breakpoints[b]!
    const leftValue = typeof left === 'number' ? left : Number.parseFloat(left)
    const rightValue = typeof right === 'number' ? right : Number.parseFloat(right)
    return leftValue - rightValue
  })
  const matches = {} as { [K in keyof T]: Accessor<boolean> }
  for (const name of names) {
    matches[name as keyof T] = createMediaQuery(toQuery(name, breakpoints[name]!, unit), {
      fallback: options?.fallback !== undefined ? name === options.fallback : false,
    })
  }
  const current = createMemo(() => {
    let matched: string | null = null
    for (const name of names) {
      if (matches[name as keyof T]!()) matched = name
    }
    return matched
  })
  const valueOf = (key: keyof T) => (matches[key] ? matches[key]!() : false)
  return {
    current,
    matches,
    names,
    isAtLeast: (key: keyof T) => valueOf(key),
    isBelow: (key: keyof T) => !valueOf(key),
  }
}

export function createPrefersDark(): Accessor<boolean> {
  return createMediaQuery('(prefers-color-scheme: dark)', { fallback: false })
}

export function createPrefersLight(): Accessor<boolean> {
  return createMediaQuery('(prefers-color-scheme: light)', { fallback: true })
}

export function createReducedMotion(): Accessor<boolean> {
  return createMediaQuery('(prefers-reduced-motion: reduce)', { fallback: false })
}

export function createOrientation(): Accessor<'portrait' | 'landscape'> {
  const portrait = createMediaQuery('(orientation: portrait)', { fallback: false })
  return createMemo(() => (portrait() ? 'portrait' : 'landscape'))
}

export function createColorScheme(): {
  prefersDark: Accessor<boolean>
  prefersLight: Accessor<boolean>
  scheme: Accessor<'dark' | 'light'>
} {
  const prefersDark = createPrefersDark()
  const prefersLight = createPrefersLight()
  const scheme = createMemo(() => (prefersDark() ? 'dark' : 'light'))
  return { prefersDark, prefersLight, scheme }
}

export interface ParsedMediaQuery {
  minWidth: number | null
  maxWidth: number | null
  minHeight: number | null
  maxHeight: number | null
  features: Record<string, string>
}

/** Structured parse of a media query — useful for SSR decisions without a DOM. */
export function parseMediaQuery(query: string): ParsedMediaQuery {
  const result: ParsedMediaQuery = {
    minWidth: null,
    maxWidth: null,
    minHeight: null,
    maxHeight: null,
    features: {},
  }
  const pattern = /\(\s*([a-z-]+)\s*:\s*([^)]+)\)/gi
  let match: RegExpExecArray | null
  while ((match = pattern.exec(query))) {
    const feature = match[1]!.toLowerCase()
    const value = match[2]!.trim()
    const numeric = Number.parseFloat(value)
    if (feature === 'min-width') result.minWidth = numeric
    else if (feature === 'max-width') result.maxWidth = numeric
    else if (feature === 'min-height') result.minHeight = numeric
    else if (feature === 'max-height') result.maxHeight = numeric
    else result.features[feature] = value
  }
  return result
}

/** Evaluate a media query against explicit dimensions (SSR evaluation). */
export function evaluateMediaQuery(query: string, viewport: { width: number; height: number }): boolean {
  const parsed = parseMediaQuery(query)
  if (parsed.minWidth !== null && viewport.width < parsed.minWidth) return false
  if (parsed.maxWidth !== null && viewport.width > parsed.maxWidth) return false
  if (parsed.minHeight !== null && viewport.height < parsed.minHeight) return false
  if (parsed.maxHeight !== null && viewport.height > parsed.maxHeight) return false
  if (parsed.features.orientation) {
    const portrait = viewport.height >= viewport.width
    if (parsed.features.orientation === 'portrait' && !portrait) return false
    if (parsed.features.orientation === 'landscape' && portrait) return false
  }
  return true
}
