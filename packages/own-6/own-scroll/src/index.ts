// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createComputation, createMemo, createSignal, getOwner, onCleanup, type Accessor } from '@zyraxon-ai/own-reactive'
import { createEventListener, type EventTargetLike } from '@zyraxon-ai/own-event-listener'

export interface ScrollTargetLike extends EventTargetLike {
  scrollTop?: number
  scrollLeft?: number
  scrollHeight?: number
  scrollWidth?: number
  clientHeight?: number
  clientWidth?: number
  scrollTo?: (options: { left?: number; top?: number; behavior?: string }) => void
}

export type ScrollTargetInput = ScrollTargetLike | Accessor<ScrollTargetLike | null | undefined> | null | undefined

export type ScrollDirection = 'up' | 'down' | 'left' | 'right' | null

export interface ScrollPosition {
  x: number
  y: number
  progressX: number
  progressY: number
  direction: ScrollDirection
  atTop: boolean
  atBottom: boolean
  atLeft: boolean
  atRight: boolean
  scrolling: boolean
}

export interface ScrollState {
  (): ScrollPosition
  readonly x: Accessor<number>
  readonly y: Accessor<number>
  readonly progressX: Accessor<number>
  readonly progressY: Accessor<number>
  readonly direction: Accessor<ScrollDirection>
  readonly atTop: Accessor<boolean>
  readonly atBottom: Accessor<boolean>
  readonly atLeft: Accessor<boolean>
  readonly atRight: Accessor<boolean>
  readonly scrolling: Accessor<boolean>
}

const ZERO: ScrollPosition = {
  x: 0,
  y: 0,
  progressX: 0,
  progressY: 0,
  direction: null,
  atTop: true,
  atBottom: false,
  atLeft: true,
  atRight: false,
  scrolling: false,
}

function defaultTarget(): ScrollTargetLike | null {
  if (typeof window === 'undefined') return null
  const doc = (globalThis as any).document
  const element = doc?.scrollingElement ?? doc?.documentElement
  return {
    get scrollTop() {
      return window.scrollY
    },
    get scrollLeft() {
      return window.scrollX
    },
    get scrollHeight() {
      return element?.scrollHeight ?? 0
    },
    get scrollWidth() {
      return element?.scrollWidth ?? 0
    },
    get clientHeight() {
      return window.innerHeight
    },
    get clientWidth() {
      return window.innerWidth
    },
    addEventListener: (type, listener, options) => window.addEventListener(type, listener, options),
    removeEventListener: (type, listener, options) => window.removeEventListener(type, listener, options),
    scrollTo: (options) => window.scrollTo(options as any),
  }
}

function measure(target: ScrollTargetLike | null): ScrollPosition {
  if (!target) return ZERO
  const x = target.scrollLeft ?? 0
  const y = target.scrollTop ?? 0
  const maxY = Math.max(0, (target.scrollHeight ?? 0) - (target.clientHeight ?? 0))
  const maxX = Math.max(0, (target.scrollWidth ?? 0) - (target.clientWidth ?? 0))
  return {
    x,
    y,
    progressY: maxY === 0 ? (y > 0 ? 1 : 0) : Math.min(1, Math.max(0, y / maxY)),
    progressX: maxX === 0 ? (x > 0 ? 1 : 0) : Math.min(1, Math.max(0, x / maxX)),
    direction: null,
    atTop: y <= 0,
    atBottom: maxY > 0 ? y >= maxY - 1 : true,
    atLeft: x <= 0,
    atRight: maxX > 0 ? x >= maxX - 1 : true,
    scrolling: false,
  }
}

/**
 * Scroll position, direction, progress and boundary flags for any scroll
 * target (window by default). Direction is derived from the delta, so a jump
 * backwards reports 'up'/'left' even after a long pause.
 */
export function createScrollPosition(
  target?: ScrollTargetInput,
  options?: { idleMs?: number },
): ScrollState {
  const idleMs = options?.idleMs ?? 150
  const [position, setPosition] = createSignal<ScrollPosition>(ZERO, {
    equals: (a, b) =>
      a.x === b.x &&
      a.y === b.y &&
      a.progressX === b.progressX &&
      a.progressY === b.progressY &&
      a.direction === b.direction &&
      a.atTop === b.atTop &&
      a.atBottom === b.atBottom &&
      a.atLeft === b.atLeft &&
      a.atRight === b.atRight &&
      a.scrolling === b.scrolling,
  })
  let current: ScrollTargetLike | null = null
  let idleTimer: ReturnType<typeof setTimeout> | null = null

  const update = () => {
    const next = measure(current)
    const previous = position()
    if (next.x === previous.x && next.y === previous.y) return
    const direction: ScrollDirection =
      next.y < previous.y ? 'up' : next.y > previous.y ? 'down' : next.x < previous.x ? 'left' : 'right'
    setPosition({ ...next, direction, scrolling: true })
    if (idleTimer !== null) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      idleTimer = null
      setPosition((prev) => ({ ...prev, scrolling: false }))
    }, idleMs)
  }

  const resolved = typeof target === 'function' ? target : () => target ?? defaultTarget()
  createComputation(
    () => {
      const next = (resolved as () => ScrollTargetLike | null | undefined)() ?? null
      if (next === current) return
      current = next
      setPosition(measure(current))
    },
    undefined,
    'computed',
    { name: 'scroll-position' },
  )
  createEventListener(
    () => current,
    'scroll',
    () => update(),
    { passive: true },
  )

  const stopIdle = () => {
    if (idleTimer !== null) clearTimeout(idleTimer)
    idleTimer = null
  }
  if (getOwner()) onCleanup(stopIdle)

  const state = (() => position()) as ScrollState
  const derived = {
    x: createMemo(() => position().x),
    y: createMemo(() => position().y),
    progressX: createMemo(() => position().progressX),
    progressY: createMemo(() => position().progressY),
    direction: createMemo(() => position().direction),
    atTop: createMemo(() => position().atTop),
    atBottom: createMemo(() => position().atBottom),
    atLeft: createMemo(() => position().atLeft),
    atRight: createMemo(() => position().atRight),
    scrolling: createMemo(() => position().scrolling),
  }
  for (const [key, accessor] of Object.entries(derived)) {
    Object.defineProperty(state, key, { get: () => accessor, enumerable: true })
  }
  return state
}

/** Programmatic scroll with graceful fallbacks. */
export function scrollTo(
  target: ScrollTargetInput,
  options: { x?: number; y?: number; behavior?: 'auto' | 'smooth' | 'instant' },
): void {
  const resolved = typeof target === 'function' ? target() : (target ?? defaultTarget())
  if (!resolved) return
  if (typeof resolved.scrollTo === 'function') {
    resolved.scrollTo({ left: options.x, top: options.y, behavior: options.behavior ?? 'auto' })
    return
  }
  if (options.y !== undefined) resolved.scrollTop = options.y
  if (options.x !== undefined) resolved.scrollLeft = options.x
}

/** Derived helper: current scroll direction only. */
export function createScrollDirection(target?: ScrollTargetInput): Accessor<ScrollDirection> {
  const state = createScrollPosition(target)
  return state.direction
}

/** Derived helper: vertical scroll progress in `0..1`. */
export function createScrollProgress(target?: ScrollTargetInput): Accessor<number> {
  const state = createScrollPosition(target)
  return state.progressY
}

/** True when the target is scrolled to (or past) the bottom. */
export function createScrollBottom(target?: ScrollTargetInput, offset = 0): Accessor<boolean> {
  const state = createScrollPosition(target)
  return createMemo(() => state.atBottom() || state.progressY() >= 1 - offset)
}
