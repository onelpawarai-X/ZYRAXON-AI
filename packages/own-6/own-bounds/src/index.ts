// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createComputation, createMemo, createSignal, type Accessor } from '@zyraxon-ai/own-reactive'
import { createResizeObserver, type RectLike, type TargetInput } from '@zyraxon-ai/own-resize-observer'

export type BoundsRect = RectLike

const EMPTY: BoundsRect = { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0 }

export interface BoundsOptions {
  /** Custom measurement (defaults to getBoundingClientRect when available). */
  measure?: (target: any) => Partial<BoundsRect> | null
  initialRect?: Partial<BoundsRect>
  /** Re-measure when the element resizes (default true). */
  watchResize?: boolean
}

export interface Bounds {
  (): BoundsRect
  readonly rect: Accessor<BoundsRect>
  readonly width: Accessor<number>
  readonly height: Accessor<number>
  readonly top: Accessor<number>
  readonly left: Accessor<number>
  readonly right: Accessor<number>
  readonly bottom: Accessor<number>
  readonly x: Accessor<number>
  readonly y: Accessor<number>
  readonly centerX: Accessor<number>
  readonly centerY: Accessor<number>
  readonly area: Accessor<number>
  readonly isVisible: Accessor<boolean>
  refresh: () => BoundsRect
}

function normalize(rect: Partial<BoundsRect> | null | undefined): BoundsRect {
  if (!rect) return EMPTY
  const width = rect.width ?? 0
  const height = rect.height ?? 0
  const left = rect.left ?? rect.x ?? 0
  const top = rect.top ?? rect.y ?? 0
  return {
    width,
    height,
    left,
    top,
    x: rect.x ?? left,
    y: rect.y ?? top,
    right: rect.right ?? left + width,
    bottom: rect.bottom ?? top + height,
  }
}

function defaultMeasure(target: any): Partial<BoundsRect> | null {
  if (!target || typeof target.getBoundingClientRect !== 'function') return null
  return target.getBoundingClientRect()
}

function equalsRect(a: BoundsRect, b: BoundsRect): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.top === b.top &&
    a.left === b.left &&
    a.right === b.right &&
    a.bottom === b.bottom
  )
}

/**
 * Reactive element bounds. Combines a pluggable measurement function with
 * resize notifications, so consumers can track layout without polling.
 */
export function createBounds(target: TargetInput, options?: BoundsOptions): Bounds {
  const measure = options?.measure ?? defaultMeasure
  const [rect, setRect] = createSignal<BoundsRect>(normalize(options?.initialRect), { equals: equalsRect })
  let current: any = null

  // Reads never measure: measurement happens on target changes, resize
  // notifications and explicit `refresh()` calls, so reads stay side-effect free.
  const read = (): BoundsRect => rect()

  const refresh = (): BoundsRect => {
    const measured = normalize(current ? measure(current) : null)
    setRect(measured)
    return measured
  }

  createComputation(
    () => {
      const next = typeof target === 'function' ? (target as Accessor<any>)() : target
      current = next ?? null
      refresh()
    },
    undefined,
    'computed',
    { name: 'bounds' },
  )

  if (options?.watchResize !== false && target) {
    createResizeObserver(target, () => refresh())
  }

  const width = createMemo(() => rect().width)
  const height = createMemo(() => rect().height)
  const top = createMemo(() => rect().top)
  const left = createMemo(() => rect().left)
  const right = createMemo(() => rect().right)
  const bottom = createMemo(() => rect().bottom)
  const x = createMemo(() => rect().x)
  const y = createMemo(() => rect().y)
  const centerX = createMemo(() => left() + width() / 2)
  const centerY = createMemo(() => top() + height() / 2)
  const area = createMemo(() => width() * height())
  const isVisible = createMemo(() => width() > 0 && height() > 0)

  const bounds = read as Bounds
  Object.defineProperties(bounds, {
    rect: { get: () => rect, enumerable: true },
    width: { get: () => width, enumerable: true },
    height: { get: () => height, enumerable: true },
    top: { get: () => top, enumerable: true },
    left: { get: () => left, enumerable: true },
    right: { get: () => right, enumerable: true },
    bottom: { get: () => bottom, enumerable: true },
    x: { get: () => x, enumerable: true },
    y: { get: () => y, enumerable: true },
    centerX: { get: () => centerX, enumerable: true },
    centerY: { get: () => centerY, enumerable: true },
    area: { get: () => area, enumerable: true },
    isVisible: { get: () => isVisible, enumerable: true },
    refresh: { value: refresh, enumerable: false },
  })
  return bounds
}

/** True when two rectangles overlap on both axes. */
export function intersects(a: BoundsRect, b: BoundsRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

/** Intersection of two rectangles, or `null` when they do not overlap. */
export function intersection(a: BoundsRect, b: BoundsRect): BoundsRect | null {
  if (!intersects(a, b)) return null
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const right = Math.min(a.right, b.right)
  const bottom = Math.min(a.bottom, b.bottom)
  return { left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top }
}

/** Visible fraction (0..1) of `a` covered by `b`. */
export function visibleRatio(a: BoundsRect, b: BoundsRect): number {
  const overlap = intersection(a, b)
  if (!overlap) return 0
  const area = a.width * a.height
  return area === 0 ? 0 : (overlap.width * overlap.height) / area
}
