// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { Transform } from "@zyraxon-ai/own-dnd-core"

export interface DraggableAttributeOptions {
  id: string
  role?: string
  disabled?: boolean
  active?: boolean
  over?: boolean
  pressed?: boolean
  descriptionId?: string
  label?: string
  tabIndex?: number
}

/** ARIA + data attributes for a draggable handle. */
export function draggableAttributes(options: DraggableAttributeOptions): Record<string, string> {
  const attributes: Record<string, string> = {
    role: options.role ?? "button",
    tabindex: String(options.tabIndex ?? 0),
    "aria-roledescription": "draggable",
    "aria-disabled": String(Boolean(options.disabled)),
    "aria-pressed": String(Boolean(options.pressed ?? options.active)),
    "data-dnd-id": options.id,
    "data-dragging": String(Boolean(options.active)),
    "data-over": String(Boolean(options.over)),
  }
  if (options.descriptionId) attributes["aria-describedby"] = options.descriptionId
  if (options.label) attributes["aria-label"] = options.label
  return attributes
}

export interface DroppableAttributeOptions {
  id: string
  disabled?: boolean
  active?: boolean
  over?: boolean
  label?: string
}

export function droppableAttributes(options: DroppableAttributeOptions): Record<string, string> {
  const attributes: Record<string, string> = {
    "data-dnd-droppable": options.id,
    "data-over": String(Boolean(options.over)),
    "data-dragging": String(Boolean(options.active)),
    "aria-dropeffect": options.disabled ? "none" : "move",
    "aria-disabled": String(Boolean(options.disabled)),
  }
  if (options.label) attributes["aria-label"] = options.label
  return attributes
}

export function buildTransform(transform: Transform): string {
  const { x, y, scaleX, scaleY } = transform
  const translate = `translate3d(${round(x)}px, ${round(y)}px, 0)`
  if (scaleX === 1 && scaleY === 1) return translate
  return `${translate} scaleX(${round(scaleX)}) scaleY(${round(scaleY)})`
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

export interface SortableTransformArgs {
  index: number
  activeIndex: number
  overIndex: number
  activeRect: { width: number; height: number }
  overRect: { width: number; height: number }
  axis?: "vertical" | "horizontal"
}

/**
 * Translation that opens a slot for the dragged item. Items between the active and
 * over indexes move one slot towards the active index.
 */
export function sortableTransform(args: SortableTransformArgs): Transform {
  const { index, activeIndex, overIndex } = args
  const axis = args.axis ?? "vertical"
  if (index === activeIndex) return { x: 0, y: 0, scaleX: 1, scaleY: 1 }
  const size = axis === "vertical" ? args.activeRect.height : args.activeRect.width
  if (activeIndex < overIndex && index > activeIndex && index <= overIndex) {
    return axis === "vertical" ? { x: 0, y: -size, scaleX: 1, scaleY: 1 } : { x: -size, y: 0, scaleX: 1, scaleY: 1 }
  }
  if (activeIndex > overIndex && index >= overIndex && index < activeIndex) {
    return axis === "vertical" ? { x: 0, y: size, scaleX: 1, scaleY: 1 } : { x: size, y: 0, scaleX: 1, scaleY: 1 }
  }
  return { x: 0, y: 0, scaleX: 1, scaleY: 1 }
}

export interface SortableItemRect {
  id: string
  rect: { top: number; left: number; width: number; height: number }
}

/** Computes per-item transforms for a sortable list from measured rects. */
export function computeSortableTransforms(
  items: readonly SortableItemRect[],
  activeIndex: number,
  overIndex: number,
  axis: "vertical" | "horizontal" = "vertical",
): Map<string, Transform> {
  const transforms = new Map<string, Transform>()
  const active = items[activeIndex]
  if (!active) return transforms
  const size = axis === "vertical" ? active.rect.height : active.rect.width
  items.forEach((item, index) => {
    if (index === activeIndex) {
      transforms.set(item.id, { x: 0, y: 0, scaleX: 1, scaleY: 1 })
      return
    }
    let offset = 0
    if (activeIndex < overIndex && index > activeIndex && index <= overIndex) offset = -size
    else if (activeIndex > overIndex && index >= overIndex && index < activeIndex) offset = size
    transforms.set(
      item.id,
      axis === "vertical" ? { x: 0, y: offset, scaleX: 1, scaleY: 1 } : { x: offset, y: 0, scaleX: 1, scaleY: 1 },
    )
  })
  return transforms
}

export interface DropAnimationOptions {
  from: { x: number; y: number; width: number; height: number }
  to: { x: number; y: number; width: number; height: number }
  duration?: number
  easing?: string
}

export interface DropAnimation {
  keyframes: Array<Record<string, string>>
  duration: number
  easing: string
  scaleX: number
  scaleY: number
}

export function dropAnimation(options: DropAnimationOptions): DropAnimation {
  const scaleX = options.from.width === 0 ? 1 : options.to.width / options.from.width
  const scaleY = options.from.height === 0 ? 1 : options.to.height / options.from.height
  const translateX = options.to.x - options.from.x
  const translateY = options.to.y - options.from.y
  return {
    keyframes: [
      {
        transform: `translate3d(${round(translateX)}px, ${round(translateY)}px, 0) scaleX(${round(scaleX)}) scaleY(${round(scaleY)})`,
      },
      { transform: "translate3d(0, 0, 0) scaleX(1) scaleY(1)" },
    ],
    duration: options.duration ?? 200,
    easing: options.easing ?? "cubic-bezier(0.2, 0, 0, 1)",
    scaleX,
    scaleY,
  }
}

export interface EventTargetPort {
  addEventListener(type: string, listener: (event: EventLike) => void, options?: { passive?: boolean }): void
  removeEventListener(type: string, listener: (event: EventLike) => void): void
  setPointerCapture?(pointerId: number): void
  releasePointerCapture?(pointerId: number): void
}

export interface EventLike {
  clientX: number
  clientY: number
  pointerId?: number
  key?: string
  button?: number
  preventDefault?(): void
}

export interface PointerBindingOptions {
  target?: EventTargetPort
  /** Pointer button that starts a drag (0 = primary). */
  button?: number
  onDown(point: { x: number; y: number }): void
  onMove(point: { x: number; y: number }): void
  onUp(point: { x: number; y: number }): void
  onCancel?(): void
}

/** Wires pointer events from any EventTarget-like port into the drag engine. */
export function bindPointerEvents(options: PointerBindingOptions): () => void {
  const target = options.target
  if (!target) return () => undefined
  const button = options.button ?? 0
  let pointerId: number | null = null

  const onPointerDown = (event: EventLike): void => {
    if ((event.button ?? 0) !== button) return
    pointerId = event.pointerId ?? null
    if (pointerId !== null) target.setPointerCapture?.(pointerId)
    options.onDown({ x: event.clientX, y: event.clientY })
  }
  const onPointerMove = (event: EventLike): void => {
    if (pointerId !== null && event.pointerId !== undefined && event.pointerId !== pointerId) return
    options.onMove({ x: event.clientX, y: event.clientY })
  }
  const onPointerUp = (event: EventLike): void => {
    if (pointerId !== null) target.releasePointerCapture?.(pointerId)
    pointerId = null
    options.onUp({ x: event.clientX, y: event.clientY })
  }
  const onPointerCancel = (): void => {
    pointerId = null
    options.onCancel?.()
  }

  target.addEventListener("pointerdown", onPointerDown, { passive: true })
  target.addEventListener("pointermove", onPointerMove, { passive: true })
  target.addEventListener("pointerup", onPointerUp, { passive: true })
  target.addEventListener("pointercancel", onPointerCancel, { passive: true })
  return () => {
    target.removeEventListener("pointerdown", onPointerDown)
    target.removeEventListener("pointermove", onPointerMove)
    target.removeEventListener("pointerup", onPointerUp)
    target.removeEventListener("pointercancel", onPointerCancel)
  }
}

export interface KeyboardBindingOptions {
  target?: EventTargetPort
  onKey(key: string): void
}

export function bindKeyboardEvents(options: KeyboardBindingOptions): () => void {
  const target = options.target
  if (!target) return () => undefined
  const handler = (event: EventLike): void => {
    if (!event.key) return
    event.preventDefault?.()
    options.onKey(event.key)
  }
  target.addEventListener("keydown", handler)
  return () => target.removeEventListener("keydown", handler)
}

export interface StylePort {
  getComputedStyle(element: unknown): { overflowY: string; overflowX: string }
}

export interface ParentNodePort {
  parentElement: unknown
}

/** Walks up the tree collecting elements that can scroll on either axis. */
export function findScrollableAncestors(start: unknown, port: StylePort): unknown[] {
  const ancestors: unknown[] = []
  let current = (start as ParentNodePort | null)?.parentElement ?? null
  while (current) {
    const style = port.getComputedStyle(current)
    const scrollableY = /(auto|scroll|overlay)/.test(style.overflowY)
    const scrollableX = /(auto|scroll|overlay)/.test(style.overflowX)
    if (scrollableX || scrollableY) ancestors.push(current)
    current = (current as ParentNodePort).parentElement ?? null
  }
  return ancestors
}

export interface ScrollElementPort {
  scrollTop: number
  scrollLeft: number
  scrollBy(options: { top?: number; left?: number }): void
  addEventListener(type: string, listener: () => void, options?: { passive?: boolean }): void
  removeEventListener(type: string, listener: () => void): void
}

/** Creates a scroll port for a single scrollable element. */
export function createElementScrollPort(element: ScrollElementPort): {
  scrollBy(delta: { x: number; y: number }): void
} {
  return {
    scrollBy(delta) {
      element.scrollBy({ top: delta.y, left: delta.x })
    },
  }
}
