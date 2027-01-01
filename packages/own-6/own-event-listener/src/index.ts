// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  createComputation,
  createSignal,
  getOwner,
  onCleanup,
  untrack,
  type Accessor,
} from '@zyraxon-ai/own-reactive'

export interface EventTargetLike {
  addEventListener(type: string, listener: (event: any) => void, options?: any): void
  removeEventListener(type: string, listener: (event: any) => void, options?: any): void
}

export interface ListenerOptions {
  capture?: boolean
  passive?: boolean
  once?: boolean
  /** Abort the listener from the outside; the listener also cleans up on dispose. */
  signal?: AbortSignal
}

export type TargetInput<T extends EventTargetLike> = T | Accessor<T | null | undefined> | null | undefined

function resolveTarget<T extends EventTargetLike>(target: TargetInput<T>): T | null {
  if (typeof target === 'function') return (target as Accessor<T | null | undefined>)() ?? null
  return target ?? null
}

function isSsr(): boolean {
  return typeof window === 'undefined' && typeof globalThis.document === 'undefined'
}

/**
 * Attach an event listener that is torn down with the current owner. The target
 * may be an accessor, in which case the listener moves when the target changes.
 * Returns a manual disposer.
 */
export function createEventListener<T extends EventTargetLike, E = Event>(
  target: TargetInput<T>,
  type: string,
  handler: (event: E) => void,
  options?: ListenerOptions | boolean,
): () => void {
  const opts = typeof options === 'boolean' ? { capture: options } : (options ?? {})
  let attachedTo: T | null = null
  let attachedHandler: ((event: any) => void) | null = null

  const detach = () => {
    if (attachedTo && attachedHandler) {
      attachedTo.removeEventListener(type, attachedHandler, opts.capture)
    }
    attachedTo = null
    attachedHandler = null
  }

  const attach = (next: T | null) => {
    if (next === attachedTo) return
    detach()
    if (!next) return
    attachedHandler = (event: any) => handler(event as E)
    next.addEventListener(type, attachedHandler, opts)
    attachedTo = next
  }

  const initial = untrack(() => resolveTarget(target))
  attach(initial)

  if (typeof target === 'function') {
    createComputation(
      () => {
        const next = resolveTarget(target)
        attach(next)
      },
      undefined,
      'computed',
      { name: `listener:${type}` },
    )
  }

  const dispose = () => detach()
  if (getOwner()) onCleanup(dispose)
  if (opts.signal) {
    if (opts.signal.aborted) dispose()
    else opts.signal.addEventListener('abort', dispose, { once: true })
  }
  return dispose
}

export interface EventSignalOptions extends ListenerOptions {
  /** Value returned before the first event arrives. */
  initialValue?: unknown
  /** Transform the raw event into the signal value. */
  transform?: (event: any) => any
}

/** Reactive accessor holding the most recent event of a given type. */
export function createEventSignal<E = Event, V = E>(
  target: TargetInput<EventTargetLike>,
  type: string,
  options?: EventSignalOptions,
): Accessor<V | undefined> {
  const [value, setValue] = createSignal<V | undefined>(options?.initialValue as V | undefined)
  createEventListener(target, type, (event: any) => {
    setValue(() => (options?.transform ? (options.transform(event) as V) : (event as unknown as V)))
  }, options)
  return value
}

/** Attach many listeners at once. Returns a disposer for all of them. */
export function createEventListenerMap<T extends EventTargetLike>(
  target: TargetInput<T>,
  handlers: Record<string, (event: any) => void>,
  options?: ListenerOptions,
): () => void {
  const disposers = Object.entries(handlers).map(([type, handler]) =>
    createEventListener(target, type, handler, options),
  )
  return () => {
    for (const dispose of disposers) dispose()
  }
}

/**
 * Event delegation: matches events whose target satisfies `selector` (a
 * predicate or a CSS selector resolved through `closest`).
 */
export function createDelegatedListener<T extends EventTargetLike>(
  target: TargetInput<T>,
  type: string,
  selector: string | ((node: any) => boolean),
  handler: (event: any, matched: any) => void,
  options?: ListenerOptions,
): () => void {
  const matches = (node: any): any => {
    if (typeof selector === 'function') return selector(node) ? node : null
    let cursor = node
    while (cursor) {
      if (typeof cursor.matches === 'function' && cursor.matches(selector)) return cursor
      if (typeof cursor.closest === 'function') {
        const found = cursor.closest(selector)
        if (found) return found
      }
      cursor = cursor.parentNode ?? null
    }
    return null
  }
  return createEventListener(target, type, (event: any) => {
    const matched = matches(event.target)
    if (matched) handler(event, matched)
  }, options)
}

/** `preventDefault()` + optional `stopPropagation()` wrapper. */
export function preventDefault<E extends { preventDefault(): void; stopPropagation?: () => void }>(
  handler: (event: E) => void,
  stopPropagation = false,
): (event: E) => void {
  return (event: E) => {
    event.preventDefault()
    if (stopPropagation) event.stopPropagation?.()
    handler(event)
  }
}

/** True when the runtime provides an EventTarget implementation. */
export function supportsEvents(): boolean {
  return typeof EventTarget !== 'undefined'
}

/** True when a DOM document is available (browser or jsdom-like runtime). */
export function hasDom(): boolean {
  return !isSsr()
}
