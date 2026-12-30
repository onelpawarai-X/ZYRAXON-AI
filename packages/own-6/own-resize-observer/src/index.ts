// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  createComputation,
  createSignal,
  getOwner,
  onCleanup,
  untrack,
  type Accessor,
} from '@zyraxon-ai/own-reactive'

export interface RectLike {
  width: number
  height: number
  top: number
  left: number
  bottom: number
  right: number
  x: number
  y: number
}

export interface ResizeObserverEntryLike {
  target: any
  contentRect: Partial<RectLike> & { width: number; height: number }
}

export interface ResizeObserverLike {
  observe(target: any, options?: { box?: 'content-box' | 'border-box' | 'device-pixel-content-box' }): void
  unobserve(target: any): void
  disconnect(): void
}

export interface ResizeObserverConstructor {
  new (callback: (entries: ResizeObserverEntryLike[], observer: any) => void): ResizeObserverLike
}

export type ResizeTarget = any
export type TargetInput = ResizeTarget | Accessor<ResizeTarget | null | undefined> | null | undefined

export interface Size {
  width: number
  height: number
}

const ZERO: Size = { width: 0, height: 0 }

let injectedCtor: ResizeObserverConstructor | null = null
const stats = { observed: 0, subscribers: 0, notifications: 0, created: 0 }

export interface ResizeObserverStats {
  observed: number
  subscribers: number
  notifications: number
  created: number
}

export function resizeObserverStats(): ResizeObserverStats {
  return { ...stats }
}

export function resetResizeObserverStats(): void {
  stats.observed = 0
  stats.subscribers = 0
  stats.notifications = 0
  stats.created = 0
}

/** Inject a ResizeObserver implementation (tests, SSR polyfills, workers). */
export function setResizeObserverImpl(ctor: ResizeObserverConstructor | null): void {
  if (shared) {
    shared.observer?.disconnect()
    shared = null
  }
  injectedCtor = ctor
}

export function getResizeObserverImpl(): ResizeObserverConstructor | null {
  if (injectedCtor) return injectedCtor
  const globalCtor = (globalThis as any).ResizeObserver
  return typeof globalCtor === 'function' ? (globalCtor as ResizeObserverConstructor) : null
}

type Callback = (entry: ResizeObserverEntryLike) => void

interface SharedObserver {
  observer: ResizeObserverLike
  callbacks: Map<any, Set<Callback>>
  refs: Map<any, number>
}

let shared: SharedObserver | null = null

function sharedObserver(): SharedObserver | null {
  if (shared) return shared
  const ctor = getResizeObserverImpl()
  if (!ctor) return null
  const callbacks = new Map<any, Set<Callback>>()
  const refs = new Map<any, number>()
  const observer = new ctor((entries) => {
    stats.notifications++
    for (const entry of entries) {
      const set = callbacks.get(entry.target)
      if (!set) continue
      for (const callback of [...set]) callback(entry)
    }
  })
  stats.created++
  shared = { observer, callbacks, refs }
  return shared
}

function subscribe(target: any, callback: Callback): () => void {
  const registry = sharedObserver()
  if (!registry) return () => {}
  let set = registry.callbacks.get(target)
  if (!set) {
    set = new Set()
    registry.callbacks.set(target, set)
    registry.refs.set(target, 0)
    registry.observer.observe(target)
    stats.observed++
  }
  set.add(callback)
  registry.refs.set(target, (registry.refs.get(target) ?? 0) + 1)
  stats.subscribers++
  let active = true
  return () => {
    if (!active) return
    active = false
    stats.subscribers--
    const current = registry.callbacks.get(target)
    if (!current) return
    current.delete(callback)
    const remaining = (registry.refs.get(target) ?? 1) - 1
    registry.refs.set(target, remaining)
    if (remaining <= 0) {
      current.clear()
      registry.callbacks.delete(target)
      registry.refs.delete(target)
      registry.observer.unobserve(target)
      stats.observed--
    }
  }
}

function resolveTarget(target: TargetInput): any {
  if (typeof target === 'function') return (target as Accessor<any>)() ?? null
  return target ?? null
}

/**
 * Observe an element's size. All observers share one ResizeObserver instance and
 * one entry callback per element, which keeps notification cost flat as the
 * number of observed nodes grows.
 */
export function createResizeObserver(
  target: TargetInput,
  callback: (entry: ResizeObserverEntryLike) => void,
  options?: { box?: 'content-box' | 'border-box' | 'device-pixel-content-box' },
): () => void {
  let unsubscribe: (() => void) | null = null
  let current: any = null

  const attach = (next: any) => {
    if (next === current) return
    unsubscribe?.()
    unsubscribe = null
    current = next
    if (!next) return
    unsubscribe = subscribe(next, callback)
    if (options?.box) {
      // Re-observe with the requested box model when the implementation supports it.
      try {
        shared?.observer.observe(next, { box: options.box })
      } catch {
        // Older implementations only support content-box.
      }
    }
  }

  attach(untrack(() => resolveTarget(target)))
  if (typeof target === 'function') {
    createComputation(
      () => {
        attach(resolveTarget(target))
      },
      undefined,
      'computed',
      { name: 'resize-observer' },
    )
  }

  const dispose = () => {
    unsubscribe?.()
    unsubscribe = null
    current = null
  }
  if (getOwner()) onCleanup(dispose)
  return dispose
}

export interface ElementSize {
  (): Size
  readonly width: number
  readonly height: number
  readonly entry: ResizeObserverEntryLike | null
}

/** Reactive size of an element, updated on every resize notification. */
export function createElementSize(target: TargetInput, options?: { initialSize?: Size }): ElementSize {
  const [entry, setEntry] = createSignal<ResizeObserverEntryLike | null>(null, { equals: false })
  const [size, setSize] = createSignal<Size>(options?.initialSize ?? ZERO, {
    equals: (a, b) => a.width === b.width && a.height === b.height,
  })
  createResizeObserver(target, (next) => {
    setEntry(next)
    setSize({
      width: next.contentRect?.width ?? 0,
      height: next.contentRect?.height ?? 0,
    })
  })
  const read = (() => size()) as ElementSize
  Object.defineProperties(read, {
    width: { get: () => size().width, enumerable: true },
    height: { get: () => size().height, enumerable: true },
    entry: { get: () => entry(), enumerable: true },
  })
  return read
}

export interface WindowSize extends Size {
  (): Size
  readonly width: number
  readonly height: number
  readonly available: boolean
}

/** Viewport size. SSR-safe: reports `available: false` when there is no window. */
export function createWindowSize(): WindowSize {
  const hasWindow = typeof window !== 'undefined'
  const [size, setSize] = createSignal<Size>(
    hasWindow ? { width: window.innerWidth, height: window.innerHeight } : ZERO,
    { equals: (a, b) => a.width === b.width && a.height === b.height },
  )
  if (hasWindow && getOwner()) {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', onResize)
    onCleanup(() => window.removeEventListener('resize', onResize))
  }
  return Object.assign(() => size(), {
    get width() {
      return size().width
    },
    get height() {
      return size().height
    },
    get available() {
      return hasWindow
    },
  }) as unknown as WindowSize
}

/** Total number of elements currently observed by the shared observer. */
export function observedElementCount(): number {
  return stats.observed
}

/** Force-disconnect the shared observer (used on teardown/tests). */
export function disconnectSharedObserver(): void {
  if (!shared) return
  shared.observer.disconnect()
  shared.callbacks.clear()
  shared.refs.clear()
  shared = null
  stats.observed = 0
  stats.subscribers = 0
}
