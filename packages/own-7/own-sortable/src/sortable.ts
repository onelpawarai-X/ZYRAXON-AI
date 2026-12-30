// Copyright (c) 2026 onelpawarai. All rights reserved.

import {
  closestCenter,
  closestCorners,
  rectIntersection,
  type Collision,
  type Rect,
  type Transform,
} from "@zyraxon-ai/own-dnd-core"
import { arrayMove } from "@zyraxon-ai/own-dnd-helpers"

export type SortableAxis = "vertical" | "horizontal"
export type SortablePhase = "idle" | "dragging" | "dropping"

export interface LayoutStrategyArgs {
  items: readonly string[]
  activeIndex: number
  overIndex: number
  rects: ReadonlyMap<string, Rect>
  axis: SortableAxis
  gap: number
  columns: number
}

export type LayoutStrategy = (args: LayoutStrategyArgs) => Map<string, Transform>

const identity = (): Transform => ({ x: 0, y: 0, scaleX: 1, scaleY: 1 })

function sizeOf(id: string, rects: ReadonlyMap<string, Rect>, axis: SortableAxis): number {
  const rect = rects.get(id)
  if (!rect) return 0
  return axis === "vertical" ? rect.height : rect.width
}

function linearStrategy(defaultAxis: SortableAxis): LayoutStrategy {
  return ({ items, activeIndex, overIndex, rects, gap, axis: requestedAxis }) => {
    const axis = requestedAxis ?? defaultAxis
    const transforms = new Map<string, Transform>()
    for (const id of items) transforms.set(id, identity())
    if (activeIndex === overIndex) return transforms
    const activeId = items[activeIndex]
    if (!activeId) return transforms
    const step = sizeOf(activeId, rects, axis) + gap
    const forward = activeIndex < overIndex
    const start = forward ? activeIndex + 1 : overIndex
    const end = forward ? overIndex : activeIndex - 1
    for (let index = start; index <= end; index++) {
      const id = items[index]
      if (!id) continue
      const offset = forward ? -step : step
      transforms.set(
        id,
        axis === "vertical" ? { x: 0, y: offset, scaleX: 1, scaleY: 1 } : { x: offset, y: 0, scaleX: 1, scaleY: 1 },
      )
    }
    return transforms
  }
}

export const verticalListSortingStrategy: LayoutStrategy = linearStrategy("vertical")
export const horizontalListSortingStrategy: LayoutStrategy = linearStrategy("horizontal")

/** Grid strategy shifts every item in the affected range by the active cell delta. */
export const gridSortingStrategy: LayoutStrategy = ({ items, activeIndex, overIndex, rects, columns }) => {
  const transforms = new Map<string, Transform>()
  for (const id of items) transforms.set(id, identity())
  if (activeIndex === overIndex) return transforms
  const activeRect = rects.get(items[activeIndex] ?? "")
  const overRect = rects.get(items[overIndex] ?? "")
  if (!activeRect || !overRect) return transforms
  const columnDelta = overRect.left - activeRect.left
  const rowDelta = overRect.top - activeRect.top
  const direction = activeIndex < overIndex ? 1 : -1
  const start = Math.min(activeIndex, overIndex)
  const end = Math.max(activeIndex, overIndex)
  for (let index = start; index <= end; index++) {
    const id = items[index]
    if (!id || index === activeIndex) continue
    transforms.set(id, { x: -direction * columnDelta, y: -direction * rowDelta, scaleX: 1, scaleY: 1 })
  }
  if (columns <= 0) return transforms
  return transforms
}

export interface CollisionStrategyOptions {
  axis?: SortableAxis
  gap?: number
  columns?: number
}

function fromCollisions(args: LayoutStrategyArgs, collisions: Collision[]): Map<string, Transform> {
  const activeId = args.items[args.activeIndex]
  const overId = collisions.find((collision) => collision.id !== activeId)?.id
  const overIndex = overId ? args.items.indexOf(overId) : args.overIndex
  return verticalListSortingStrategy({ ...args, overIndex })
}

export function closestCenterStrategy(options: CollisionStrategyOptions = {}): LayoutStrategy {
  return (args) => {
    const activeId = args.items[args.activeIndex]
    const activeRect = activeId ? args.rects.get(activeId) : undefined
    if (!activeRect) return new Map()
    const collisions = closestCenter({ activeRect, droppableRects: args.rects })
    return fromCollisions({ ...args, axis: options.axis ?? args.axis }, collisions)
  }
}

export function closestCornersStrategy(options: CollisionStrategyOptions = {}): LayoutStrategy {
  return (args) => {
    const activeId = args.items[args.activeIndex]
    const activeRect = activeId ? args.rects.get(activeId) : undefined
    if (!activeRect) return new Map()
    const collisions = closestCorners({ activeRect, droppableRects: args.rects })
    return fromCollisions({ ...args, axis: options.axis ?? args.axis }, collisions)
  }
}

export function rectIntersectionStrategy(options: CollisionStrategyOptions = {}): LayoutStrategy {
  return (args) => {
    const activeId = args.items[args.activeIndex]
    const activeRect = activeId ? args.rects.get(activeId) : undefined
    if (!activeRect) return new Map()
    const collisions = rectIntersection({ activeRect, droppableRects: args.rects })
    if (collisions.length === 0) return verticalListSortingStrategy({ ...args, axis: options.axis ?? args.axis })
    return fromCollisions({ ...args, axis: options.axis ?? args.axis }, collisions)
  }
}

export function resolveStrategy(
  name: "vertical" | "horizontal" | "grid" | "closestCenter" | "closestCorners" | "rectIntersection",
): LayoutStrategy {
  switch (name) {
    case "horizontal":
      return horizontalListSortingStrategy
    case "grid":
      return gridSortingStrategy
    case "closestCenter":
      return closestCenterStrategy()
    case "closestCorners":
      return closestCornersStrategy()
    case "rectIntersection":
      return rectIntersectionStrategy()
    default:
      return verticalListSortingStrategy
  }
}

export interface SortableSnapshot {
  phase: SortablePhase
  activeId: string | null
  overId: string | null
  order: string[]
  transforms: Map<string, Transform>
}

export interface SortableEngineOptions {
  items: readonly string[]
  strategy?:
    LayoutStrategy | "vertical" | "horizontal" | "grid" | "closestCenter" | "closestCorners" | "rectIntersection"
  axis?: SortableAxis
  gap?: number
  columns?: number
}

export interface SortableEndResult {
  order: string[]
  activeId: string | null
  overId: string | null
  moved: boolean
}

/** Sortable engine: owns ordering, transforms and projected drop order. */
export class SortableEngine {
  private items: string[]
  private strategy: LayoutStrategy
  private axis: SortableAxis
  private gap: number
  private columns: number
  private rects = new Map<string, Rect>()
  private state: SortableSnapshot = { phase: "idle", activeId: null, overId: null, order: [], transforms: new Map() }
  private listeners = new Set<(snapshot: SortableSnapshot) => void>()

  constructor(options: SortableEngineOptions) {
    this.items = [...options.items]
    this.strategy =
      typeof options.strategy === "string"
        ? resolveStrategy(options.strategy)
        : (options.strategy ?? verticalListSortingStrategy)
    this.axis = options.axis ?? "vertical"
    this.gap = options.gap ?? 0
    this.columns = Math.max(1, options.columns ?? 1)
    this.state = { ...this.state, order: [...this.items] }
  }

  get snapshot(): SortableSnapshot {
    return this.state
  }

  get itemIds(): string[] {
    return [...this.items]
  }

  setItems(items: readonly string[]): void {
    this.items = [...items]
    this.recompute()
  }

  setStrategy(strategy: LayoutStrategy | SortableEngineOptions["strategy"]): void {
    this.strategy = typeof strategy === "string" ? resolveStrategy(strategy) : (strategy ?? this.strategy)
    this.recompute()
  }

  setRects(rects: ReadonlyMap<string, Rect>): void {
    this.rects = new Map(rects)
    this.recompute()
  }

  measure(id: string, rect: Rect): void {
    this.rects.set(id, rect)
    this.recompute()
  }

  start(activeId: string): void {
    if (!this.items.includes(activeId)) return
    this.state = { ...this.state, phase: "dragging", activeId, overId: activeId }
    this.recompute()
  }

  over(overId: string | null): void {
    if (this.state.phase !== "dragging") return
    if (overId !== null && !this.items.includes(overId)) return
    this.state = { ...this.state, overId }
    this.recompute()
  }

  end(): SortableEndResult {
    const { activeId, overId } = this.state
    const moved = Boolean(activeId && overId && activeId !== overId)
    const order = moved
      ? arrayMove(this.items, this.items.indexOf(activeId!), this.items.indexOf(overId!))
      : [...this.items]
    this.state = { ...this.state, phase: "dropping", order }
    this.emit()
    if (moved) this.items = order
    this.state = { phase: "idle", activeId: null, overId: null, order: [...this.items], transforms: new Map() }
    this.emit()
    return { order: [...this.items], activeId, overId, moved }
  }

  cancel(): void {
    this.state = { phase: "idle", activeId: null, overId: null, order: [...this.items], transforms: new Map() }
    this.emit()
  }

  /** Preview of the order if the drag were dropped now. */
  projectedOrder(): string[] {
    const { activeId, overId } = this.state
    if (!activeId || !overId || activeId === overId) return [...this.items]
    return arrayMove(this.items, this.items.indexOf(activeId), this.items.indexOf(overId))
  }

  neighbors(id: string): { previous: string | null; next: string | null; index: number } {
    const index = this.items.indexOf(id)
    if (index === -1) return { previous: null, next: null, index: -1 }
    return { previous: this.items[index - 1] ?? null, next: this.items[index + 1] ?? null, index }
  }

  /** FLIP-style animation duration for an item based on its travel distance. */
  animationFor(id: string, maxDuration = 300): { duration: number; easing: string } {
    const transform = this.state.transforms.get(id) ?? identity()
    const distance = Math.hypot(transform.x, transform.y)
    const duration = Math.round(Math.min(maxDuration, 120 + distance * 0.6))
    return { duration, easing: "cubic-bezier(0.2, 0, 0, 1)" }
  }

  private recompute(): void {
    const activeIndex = this.state.activeId ? this.items.indexOf(this.state.activeId) : -1
    const overIndex = this.state.overId ? this.items.indexOf(this.state.overId) : -1
    const transforms =
      this.state.phase === "dragging" && activeIndex !== -1 && overIndex !== -1
        ? this.strategy({
            items: this.items,
            activeIndex,
            overIndex,
            rects: this.rects,
            axis: this.axis,
            gap: this.gap,
            columns: this.columns,
          })
        : new Map<string, Transform>()
    this.state = { ...this.state, transforms, order: this.projectedOrder() }
    this.emit()
  }

  subscribe(listener: (snapshot: SortableSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    if (this.listeners.size === 0) return
    const snapshot = this.state
    for (const listener of [...this.listeners]) listener(snapshot)
  }
}

export function createSortableEngine(options: SortableEngineOptions): SortableEngine {
  return new SortableEngine(options)
}

export function sortableStyle(transform: Transform | undefined): Record<string, string> {
  const value = transform ?? identity()
  return {
    transform: `translate3d(${Math.round(value.x * 1000) / 1000}px, ${Math.round(value.y * 1000) / 1000}px, 0)`,
    "will-change": "transform",
  }
}
