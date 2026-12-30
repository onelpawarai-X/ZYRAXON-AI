// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createSignal, getOwner, onCleanup, untrack, type Accessor } from '@zyraxon-ai/own-reactive'
import { createEventListener, type EventTargetLike } from '@zyraxon-ai/own-event-listener'

let idCounter = 0

export function createUniqueId(prefix = 'zx'): string {
  return `${prefix}-${(++idCounter).toString(36)}`
}

/** Controlled/uncontrolled state pair. */
export function createControllableSignal<T>(options: {
  value?: Accessor<T> | undefined
  defaultValue: T
  onChange?: (value: T) => void
}): [Accessor<T>, (value: T) => void] {
  const [internal, setInternal] = createSignal<T>(options.defaultValue)
  const read = options.value ? options.value : internal
  const set = (next: T) => {
    if (!options.value) setInternal(() => next)
    options.onChange?.(next)
  }
  return [read, set]
}

export interface FocusEnvironment {
  getActive: () => any
  focus: (element: any) => void
  getFocusable: (container: any) => any[]
}

const FOCUSABLE_SELECTOR =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

export function getFocusable(container: any): any[] {
  if (!container) return []
  if (typeof container.querySelectorAll === 'function') {
    return [...container.querySelectorAll(FOCUSABLE_SELECTOR)].filter((node) => node.tabIndex !== -1 && !node.disabled)
  }
  if (Array.isArray(container.children)) return container.children.filter((node: any) => !node.disabled)
  return []
}

export function defaultFocusEnvironment(): FocusEnvironment {
  const doc = typeof document !== 'undefined' ? (document as any) : null
  return {
    getActive: () => doc?.activeElement ?? null,
    focus: (element) => element?.focus?.(),
    getFocusable,
  }
}

export interface FocusTrapOptions {
  container: Accessor<any>
  enabled?: Accessor<boolean>
  environment?: FocusEnvironment
  initialFocus?: Accessor<any> | null
  restoreFocus?: boolean
  onEscape?: () => void
  target?: EventTargetLike | null
}

export interface FocusTrap {
  readonly active: Accessor<boolean>
  activate: () => void
  deactivate: () => void
  /** Handle Tab/Shift+Tab/Escape from a keydown listener. */
  handleKeyDown: (event: { key: string; shiftKey?: boolean; preventDefault?: () => void }) => boolean
}

/**
 * Focus trap with initial focus, restoration and Tab cycling. The DOM is
 * injected through a `FocusEnvironment`, so the trap is testable headlessly.
 */
export function createFocusTrap(options: FocusTrapOptions): FocusTrap {
  const env = options.environment ?? defaultFocusEnvironment()
  const [active, setActive] = createSignal(false)
  let previouslyFocused: any = null

  const focusable = () => env.getFocusable(options.container())

  const activate = () => {
    if (untrack(active)) return
    previouslyFocused = env.getActive()
    setActive(true)
    const initial = options.initialFocus ? options.initialFocus() : null
    const target = initial ?? focusable()[0] ?? options.container()
    if (target) env.focus(target)
  }

  const deactivate = () => {
    if (!untrack(active)) return
    setActive(false)
    if (options.restoreFocus !== false && previouslyFocused) env.focus(previouslyFocused)
    previouslyFocused = null
  }

  const handleKeyDown: FocusTrap['handleKeyDown'] = (event) => {
    if (!untrack(active)) return false
    if (event.key === 'Escape') {
      event.preventDefault?.()
      options.onEscape?.()
      return true
    }
    if (event.key !== 'Tab') return false
    const nodes = focusable()
    if (nodes.length === 0) {
      event.preventDefault?.()
      return true
    }
    const current = env.getActive()
    const index = nodes.indexOf(current)
    const next = event.shiftKey
      ? nodes[(index <= 0 ? nodes.length : index) - 1]
      : nodes[index === -1 || index === nodes.length - 1 ? 0 : index + 1]
    event.preventDefault?.()
    if (next) env.focus(next)
    return true
  }

  if (options.enabled) {
    createEventListener(options.target ?? null, 'focusin', () => {
      if (options.enabled?.() && !untrack(active)) activate()
    })
  }
  if (getOwner()) onCleanup(deactivate)
  return { active, activate, deactivate, handleKeyDown }
}

export type DismissReason = 'escape' | 'outside' | 'blur'

export interface DismissableOptions {
  enabled: Accessor<boolean>
  onDismiss: (reason: DismissReason) => void
  /** Elements considered "inside"; clicks within them do not dismiss. */
  elements?: Accessor<any[]>
  target?: EventTargetLike | null
  eventName?: 'pointerdown' | 'mousedown' | 'click'
  escapeKey?: string
}

export interface Dismissable {
  handleKeyDown: (event: { key: string; preventDefault?: () => void }) => boolean
  handlePointerDown: (event: { target?: any }) => boolean
}

/**
 * Dismiss-on-escape/outside-click layer. Uses an injected event target so it
 * runs in tests, workers and the browser.
 */
export function createDismissable(options: DismissableOptions): Dismissable {
  const inside = (node: any): boolean => {
    const elements = options.elements?.() ?? []
    return elements.some((element) => element === node || element?.contains?.(node))
  }

  const handlePointerDown = (event: { target?: any }): boolean => {
    if (!options.enabled()) return false
    if (inside(event.target)) return false
    options.onDismiss('outside')
    return true
  }

  const handleKeyDown = (event: { key: string; preventDefault?: () => void }): boolean => {
    if (!options.enabled()) return false
    if (event.key !== (options.escapeKey ?? 'Escape')) return false
    event.preventDefault?.()
    options.onDismiss('escape')
    return true
  }

  if (options.target) {
    createEventListener(options.target, options.eventName ?? 'pointerdown', (event: any) => {
      handlePointerDown({ target: event?.target })
    })
    createEventListener(options.target, 'keydown', (event: any) => {
      handleKeyDown({ key: event?.key, preventDefault: () => event?.preventDefault?.() })
    })
  }
  return { handleKeyDown, handlePointerDown }
}

export interface RovingIndexOptions {
  count: Accessor<number>
  loop?: boolean
  orientation?: 'horizontal' | 'vertical' | 'both'
  initial?: number
  isDisabled?: (index: number) => boolean
}

export interface RovingIndex {
  readonly index: Accessor<number>
  setIndex: (index: number) => void
  next: () => void
  previous: () => void
  first: () => void
  last: () => void
  handleKeyDown: (event: { key: string; preventDefault?: () => void }) => boolean
  getItemProps: (index: number) => { tabIndex: number; onFocus: () => void }
}

/** Roving tabindex navigation shared by tabs, menus, radio groups and lists. */
export function createRovingIndex(options: RovingIndexOptions): RovingIndex {
  const [index, setIndexSignal] = createSignal(options.initial ?? 0)
  const loop = options.loop ?? true
  const orientation = options.orientation ?? 'vertical'
  const disabled = options.isDisabled ?? (() => false)

  const move = (delta: number) => {
    const count = options.count()
    if (count === 0) return
    let next = untrack(index)
    for (let hops = 0; hops < count; hops++) {
      next += delta
      if (next < 0 || next >= count) {
        if (!loop) return
        next = next < 0 ? count - 1 : 0
      }
      if (!disabled(next)) {
        setIndexSignal(next)
        return
      }
    }
  }

  const handleKeyDown: RovingIndex['handleKeyDown'] = (event) => {
    const vertical = orientation !== 'horizontal'
    const horizontal = orientation !== 'vertical'
    switch (event.key) {
      case 'ArrowDown':
        if (!vertical) return false
        event.preventDefault?.()
        move(1)
        return true
      case 'ArrowUp':
        if (!vertical) return false
        event.preventDefault?.()
        move(-1)
        return true
      case 'ArrowRight':
        if (!horizontal) return false
        event.preventDefault?.()
        move(1)
        return true
      case 'ArrowLeft':
        if (!horizontal) return false
        event.preventDefault?.()
        move(-1)
        return true
      case 'Home':
        event.preventDefault?.()
        setIndexSignal(0)
        return true
      case 'End':
        event.preventDefault?.()
        setIndexSignal(Math.max(0, options.count() - 1))
        return true
      default:
        return false
    }
  }

  return {
    index,
    setIndex: (next) => setIndexSignal(next),
    next: () => move(1),
    previous: () => move(-1),
    first: () => setIndexSignal(0),
    last: () => setIndexSignal(Math.max(0, options.count() - 1)),
    handleKeyDown,
    getItemProps: (itemIndex) => ({
      tabIndex: untrack(index) === itemIndex ? 0 : -1,
      onFocus: () => setIndexSignal(itemIndex),
    }),
  }
}

export interface TypeaheadOptions {
  items: Accessor<string[]>
  onMatch: (index: number) => void
  timeout?: number
  enabled?: Accessor<boolean>
}

export interface Typeahead {
  readonly buffer: Accessor<string>
  type: (char: string) => boolean
  clear: () => void
}

/** Typeahead search over a list of labels. */
export function createTypeahead(options: TypeaheadOptions): Typeahead {
  const [buffer, setBuffer] = createSignal('')
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeout = options.timeout ?? 500

  const clear = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    setBuffer('')
  }

  const type = (char: string): boolean => {
    if (options.enabled?.() === false) return false
    if (timer !== null) clearTimeout(timer)
    const next = (untrack(buffer) + char).toLowerCase()
    setBuffer(next)
    timer = setTimeout(clear, timeout)
    const items = options.items()
    const found = items.findIndex((label) => label.toLowerCase().startsWith(next))
    if (found >= 0) {
      options.onMatch(found)
      return true
    }
    return false
  }

  if (getOwner()) onCleanup(clear)
  return { buffer, type, clear }
}

/** Join truthy class names. */
export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ')
}

/** Compose multiple event handlers. */
export function composeHandlers<E>(
  ...handlers: Array<((event: E) => void) | undefined>
): (event: E) => void {
  return (event: E) => {
    for (const handler of handlers) handler?.(event)
  }
}
