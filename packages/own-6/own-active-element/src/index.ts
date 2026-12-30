// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createComputation, createMemo, createSignal, getOwner, onCleanup, type Accessor } from '@zyraxon-ai/own-reactive'
import { createEventListener, type EventTargetLike } from '@zyraxon-ai/own-event-listener'

export interface ActiveElementImpl {
  get: () => any
  target?: EventTargetLike | null
}

let injected: ActiveElementImpl | null = null

export function setActiveElementImpl(impl: ActiveElementImpl | null): void {
  injected = impl
}

function defaultImpl(): ActiveElementImpl {
  if (injected) return injected
  const doc = typeof document !== 'undefined' ? (document as any) : null
  return {
    get: () => doc?.activeElement ?? null,
    target: doc,
  }
}

/**
 * Reactive `document.activeElement`. Pass `{ get, target }` to track focus in
 * non-DOM environments (tests, workers, custom focus managers).
 */
export function createActiveElement(options?: ActiveElementImpl): Accessor<any> {
  const impl = options ?? defaultImpl()
  const [element, setElement] = createSignal<any>(impl.get())
  const target = options?.target ?? impl.target ?? null
  if (target) {
    const update = () => setElement(() => impl.get())
    createEventListener(target, 'focusin', update, { capture: true })
    createEventListener(target, 'focusout', () => update(), { capture: true })
    createEventListener(target, 'focus', update, { capture: true })
    createEventListener(target, 'blur', () => update(), { capture: true })
  }
  return element
}

export interface FocusWithinOptions {
  /** Reactive active element (e.g. from `createActiveElement`). */
  activeElement?: Accessor<any>
  /** Read the current active element (defaults to the injected implementation). */
  get?: () => any
}

/** True while focus is inside `element` (focus-within as a primitive). */
export function createFocusWithin(
  element: any | Accessor<any>,
  options?: FocusWithinOptions,
): Accessor<boolean> {
  const [within, setWithin] = createSignal(false)
  const resolve = () => (typeof element === 'function' ? (element as Accessor<any>)() : element)
  const impl = defaultImpl()
  const get = options?.get ?? options?.activeElement ?? impl.get

  const check = () => {
    const node = resolve()
    const active = get()
    if (!node || !active) {
      setWithin(false)
      return
    }
    setWithin(node === active || (typeof node.contains === 'function' && node.contains(active)))
  }

  if (options?.activeElement) {
    createComputation(
      () => {
        options.activeElement!()
        check()
      },
      undefined,
      'computed',
      { name: 'focus-within' },
    )
  } else {
    let current: any = null
    createComputation(
      () => {
        const next = resolve()
        if (next === current) return
        current = next
        check()
      },
      undefined,
      'computed',
      { name: 'focus-within' },
    )
    const target = impl.target ?? null
    if (target) {
      const update = () => check()
      createEventListener(target, 'focusin', update, { capture: true })
      createEventListener(target, 'focusout', update, { capture: true })
    }
  }
  return within
}

export interface FocusHistory {
  readonly current: Accessor<any>
  readonly previous: Accessor<any>
  readonly history: Accessor<any[]>
  clear: () => void
}

/** Tracks the last N focused elements, newest first. */
export function createFocusHistory(options?: {
  get?: () => any
  limit?: number
  target?: EventTargetLike | null
}): FocusHistory {
  const limit = options?.limit ?? 10
  const [current, setCurrent] = createSignal<any>(null)
  const [history, setHistory] = createSignal<any[]>([])
  const impl = defaultImpl()
  const get = options?.get ?? impl.get
  const target = options?.target ?? impl.target ?? null
  const previous = createMemo(() => history()[1] ?? null)

  const push = () => {
    const active = get()
    if (!active) return
    setCurrent(active)
    setHistory((prev) => {
      if (prev[0] === active) return prev
      return [active, ...prev].slice(0, limit)
    })
  }

  if (target) {
    createEventListener(target, 'focusin', push, { capture: true })
  }
  const clear = () => {
    setHistory([])
    setCurrent(null)
  }
  if (getOwner()) onCleanup(clear)
  return { current, previous, history, clear }
}

export interface FocusOptions {
  preventScroll?: boolean
  select?: boolean
  focusVisible?: boolean
}

/** Focus an element, optionally selecting its contents. Returns success. */
export function focusElement(element: any, options?: FocusOptions): boolean {
  if (!element || typeof element.focus !== 'function') return false
  try {
    element.focus({ preventScroll: options?.preventScroll ?? false })
  } catch {
    element.focus()
  }
  if (options?.select && typeof element.select === 'function') element.select()
  return true
}

export function blurElement(element: any): boolean {
  if (!element || typeof element.blur !== 'function') return false
  element.blur()
  return true
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

/** Heuristic for "focus is in a text field" checks. */
export function isEditableElement(element: any): boolean {
  if (!element) return false
  if (element.isContentEditable) return true
  const tag = typeof element.tagName === 'string' ? element.tagName.toUpperCase() : ''
  if (EDITABLE_TAGS.has(tag)) return tag !== 'INPUT' || !isNonTextInput(element)
  return false
}

function isNonTextInput(element: any): boolean {
  const type = typeof element.type === 'string' ? element.type.toLowerCase() : ''
  return ['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'range'].includes(type)
}

/** Move focus to the first focusable descendant of `container`. */
export function focusFirst(container: any): any {
  if (!container) return null
  const candidates: any[] = typeof container.querySelectorAll === 'function'
    ? [...container.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')]
    : Array.isArray(container.children)
      ? container.children
      : []
  const target = candidates.find((node) => node && node.tabIndex !== -1 && !node.disabled)
  return target && focusElement(target) ? target : null
}
