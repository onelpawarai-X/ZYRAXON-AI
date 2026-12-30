// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { Rect, Transform } from "@zyraxon-ai/own-dnd-core"
import { arrayMove } from "@zyraxon-ai/own-dnd-helpers"

export type SortableStrategy = "vertical" | "horizontal" | "grid" | "masonry"

export interface SortableContextOptions {
  items: readonly string[]
  strategy?: SortableStrategy
  columns?: number
  gap?: number
}

export interface SortableSnapshot {
  items: string[]
  activeId: string | null
  overId: string | null
  transforms: Map<string, Transform>
}

const identity = (): Transform => ({ x: 0, y: 0, scaleX: 1, scaleY: 1 })

/** Sortable list state: ordering, rect measurements and derived slot transforms. */
export class SortableContext {
  private items: string[]
  private rects = new Map<string, Rect>()
  private strategy: SortableStrategy
  private columns: number
  private gap: number

  constructor(options: SortableContextOptions) {
    this.items = [...options.items]
    this.strategy = options.strategy ?? "vertical"
    this.columns = Math.max(1, options.columns ?? 1)
    this.gap = options.gap ?? 0
  }

  get itemIds(): string[] {
    return [...this.items]
  }

  get size(): number {
    return this.items.length
  }

  get gapSize(): number {
    return this.gap
  }

  setItems(items: readonly string[]): void {
    this.items = [...items]
  }

  setStrategy(strategy: SortableStrategy, columns?: number): void {
    this.strategy = strategy
    if (columns !== undefined) this.columns = Math.max(1, columns)
  }

  setRects(rects: ReadonlyMap<string, Rect>): void {
    this.rects = new Map(rects)
  }

  measure(id: string, rect: Rect): void {
    this.rects.set(id, rect)
  }

  rectOf(id: string): Rect | undefined {
    return this.rects.get(id)
  }

  indexOf(id: string): number {
    return this.items.indexOf(id)
  }

  itemAt(index: number): string | undefined {
    return this.items[index]
  }

  /** Reorders locally; adapters typically let the engine own ordering instead. */
  move(activeId: string, overId: string): string[] {
    const from = this.indexOf(activeId)
    const to = this.indexOf(overId)
    if (from === -1 || to === -1) return this.itemIds
    this.items = arrayMove(this.items, from, to)
    return this.itemIds
  }

  /** Items between the active and over indexes, inclusive of both ends. */
  rangeBetween(activeId: string, overId: string): string[] {
    const from = this.indexOf(activeId)
    const to = this.indexOf(overId)
    if (from === -1 || to === -1) return []
    const [start, end] = from < to ? [from, to] : [to, from]
    return this.items.slice(start, end + 1)
  }

  getTransforms(activeId: string | null, overId: string | null): Map<string, Transform> {
    const transforms = new Map<string, Transform>()
    for (const id of this.items) transforms.set(id, identity())
    if (!activeId || !overId || activeId === overId) return transforms
    const activeIndex = this.indexOf(activeId)
    const overIndex = this.indexOf(overId)
    if (activeIndex === -1 || overIndex === -1) return transforms
    const activeRect = this.rects.get(activeId)
    const overRect = this.rects.get(overId)

    if (this.strategy === "grid") {
      const columnShift = activeRect && overRect ? overRect.left - activeRect.left : 0
      const rowShift = activeRect && overRect ? overRect.top - activeRect.top : 0
      const start = Math.min(activeIndex, overIndex)
      const end = Math.max(activeIndex, overIndex)
      const direction = activeIndex < overIndex ? 1 : -1
      for (let index = start; index <= end; index++) {
        const id = this.items[index]!
        if (id === activeId) continue
        transforms.set(id, { x: -direction * columnShift, y: -direction * rowShift, scaleX: 1, scaleY: 1 })
      }
      return transforms
    }

    const axis = this.strategy === "horizontal" ? "x" : "y"
    const step = activeRect ? (axis === "y" ? activeRect.height + this.gap : activeRect.width + this.gap) : 0
    const forward = activeIndex < overIndex
    const start = forward ? activeIndex + 1 : overIndex
    const end = forward ? overIndex : activeIndex - 1
    for (let index = start; index <= end; index++) {
      const id = this.items[index]!
      if (id === activeId) continue
      transforms.set(
        id,
        axis === "y"
          ? { x: 0, y: forward ? -step : step, scaleX: 1, scaleY: 1 }
          : { x: forward ? -step : step, y: 0, scaleX: 1, scaleY: 1 },
      )
    }
    return transforms
  }

  snapshot(activeId: string | null, overId: string | null): SortableSnapshot {
    return { items: this.itemIds, activeId, overId, transforms: this.getTransforms(activeId, overId) }
  }

  /** Keyboard navigation across a grid, clamped to valid indexes. */
  nextIndex(current: number, key: string): number {
    const total = this.items.length
    if (total === 0) return 0
    const step = key === "ArrowLeft" || key === "ArrowUp" ? -1 : key === "ArrowRight" || key === "ArrowDown" ? 1 : 0
    if (step === 0) return current
    const delta =
      this.strategy === "grid" ? (key === "ArrowUp" || key === "ArrowDown" ? step * this.columns : step) : step
    return Math.min(Math.max(0, current + delta), total - 1)
  }
}

/** Default keyboard coordinate getter: moves by item size along the layout axis. */
export function sortableKeyboardCoordinates(
  context: SortableContext,
  activeId: string,
  key: string,
): { x: number; y: number } {
  const index = context.indexOf(activeId)
  if (index === -1) return { x: 0, y: 0 }
  const next = context.nextIndex(index, key)
  const delta = next - index
  if (delta === 0) return { x: 0, y: 0 }
  const rect = context.rectOf(activeId)
  const vertical = key === "ArrowUp" || key === "ArrowDown"
  const size = rect ? (vertical ? rect.height : rect.width) : 0
  const step = size + context.gapSize
  return vertical ? { x: 0, y: delta * step } : { x: delta * step, y: 0 }
}
