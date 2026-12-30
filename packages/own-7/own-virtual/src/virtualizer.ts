// Copyright (c) 2026 onelpawarai. All rights reserved.

import { FenwickTree } from "./measurements.ts"

export interface VirtualItem {
  index: number
  key: string | number
  start: number
  end: number
  size: number
  lane: number
}

export interface Range {
  startIndex: number
  endIndex: number
  overscanStartIndex: number
  overscanEndIndex: number
}

export type ScrollAlign = "start" | "center" | "end" | "auto"

export interface VirtualizerOptions {
  count: number
  estimateSize: (index: number) => number
  getItemKey?: (index: number) => string | number
  overscan?: number
  paddingStart?: number
  paddingEnd?: number
  gap?: number
  lanes?: number
  /** Viewport size on the scroll axis. */
  viewportSize?: number
  /** Enables sticky rows pinned to the viewport start. */
  stickyIndexes?: readonly number[]
  /** Keeps the first visible item anchored when earlier items are measured. */
  anchorToStart?: boolean
}

export interface VirtualizerSnapshot {
  totalSize: number
  range: Range
  virtualItems: VirtualItem[]
  scrollOffset: number
}

const DEFAULT_ESTIMATE = 40

/**
 * Headless virtualizer. All measurement is index-based, so it works with lists,
 * grids and masonry layouts and never touches the DOM itself.
 */
export class Virtualizer {
  private options: VirtualizerOptions
  private tree: FenwickTree
  private measured = new Map<number, number>()
  private scrollOffset = 0
  private listeners = new Set<(snapshot: VirtualizerSnapshot) => void>()
  private scrollAdjustmentListeners = new Set<(delta: number, nextOffset: number) => void>()
  private count: number
  private rangeCache: { offset: number; viewport: number; range: Range } | null = null

  constructor(options: VirtualizerOptions) {
    this.options = { ...options }
    this.count = Math.max(0, options.count)
    this.tree = new FenwickTree(this.count)
    this.rebuild()
  }

  get countValue(): number {
    return this.count
  }

  get viewport(): number {
    return this.options.viewportSize ?? 0
  }

  setOptions(options: Partial<VirtualizerOptions>): void {
    const previousCount = this.count
    const previousEstimate = this.options.estimateSize
    this.options = { ...this.options, ...options }
    if (options.count !== undefined) this.count = Math.max(0, options.count)
    if (this.count !== previousCount || (options.estimateSize && options.estimateSize !== previousEstimate))
      this.rebuild()
    this.invalidateRange()
    this.emit()
  }

  private rebuild(): void {
    const sizes = new Array<number>(this.count)
    for (let i = 0; i < this.count; i++) sizes[i] = this.sizeFor(i)
    this.tree = new FenwickTree(this.count)
    this.tree.rebuild(sizes)
    this.invalidateRange()
  }

  private sizeFor(index: number): number {
    const measured = this.measured.get(index)
    if (measured !== undefined) return measured
    return Math.max(0, this.options.estimateSize(index) || DEFAULT_ESTIMATE)
  }

  getTotalSize(): number {
    const padding = (this.options.paddingStart ?? 0) + (this.options.paddingEnd ?? 0)
    const gap = (this.options.gap ?? 0) * Math.max(0, this.count - 1)
    return this.tree.total() + padding + gap
  }

  getScrollOffset(): number {
    return this.scrollOffset
  }

  setViewportSize(size: number): void {
    if (this.viewport === size) return
    this.options = { ...this.options, viewportSize: size }
    this.invalidateRange()
    this.emit()
  }

  setScrollOffset(offset: number, options: { silent?: boolean } = {}): void {
    const max = Math.max(0, this.getTotalSize() - this.viewport)
    const clamped = Math.min(Math.max(0, offset), max)
    if (clamped === this.scrollOffset) return
    this.scrollOffset = clamped
    this.invalidateRange()
    if (!options.silent) this.emit()
  }

  private invalidateRange(): void {
    this.rangeCache = null
  }

  getRange(): Range {
    if (this.rangeCache && this.rangeCache.offset === this.scrollOffset && this.rangeCache.viewport === this.viewport) {
      return this.rangeCache.range
    }
    const overscan = this.options.overscan ?? 1
    const paddingStart = this.options.paddingStart ?? 0
    const visibleStart = Math.max(0, this.scrollOffset - paddingStart)
    const visibleEnd = visibleStart + this.viewport
    let startIndex = this.tree.findIndex(visibleStart)
    let endIndex = this.tree.findIndex(visibleEnd)
    if (this.count === 0) {
      return { startIndex: 0, endIndex: -1, overscanStartIndex: 0, overscanEndIndex: -1 }
    }
    if (endIndex < startIndex) endIndex = startIndex
    const overscanStartIndex = Math.max(0, startIndex - overscan)
    const overscanEndIndex = Math.min(this.count - 1, endIndex + overscan)
    const range: Range = { startIndex, endIndex, overscanStartIndex, overscanEndIndex }
    this.rangeCache = { offset: this.scrollOffset, viewport: this.viewport, range }
    return range
  }

  getVirtualItems(): VirtualItem[] {
    const range = this.getRange()
    const items: VirtualItem[] = []
    const paddingStart = this.options.paddingStart ?? 0
    const gap = this.options.gap ?? 0
    for (let index = range.overscanStartIndex; index <= range.overscanEndIndex; index++) {
      const start = paddingStart + this.tree.prefixSum(index) + gap * index
      const size = this.tree.get(index)
      items.push({
        index,
        key: this.options.getItemKey ? this.options.getItemKey(index) : index,
        start,
        end: start + size,
        size,
        lane: 0,
      })
    }
    return items
  }

  indexAtOffset(offset: number): number {
    const paddingStart = this.options.paddingStart ?? 0
    return Math.max(0, this.tree.findIndex(Math.max(0, offset - paddingStart)))
  }

  offsetOf(index: number): number {
    const paddingStart = this.options.paddingStart ?? 0
    const clamped = Math.min(Math.max(0, index), this.count)
    const gap = this.options.gap ?? 0
    return paddingStart + this.tree.prefixSum(clamped) + gap * clamped
  }

  measureItem(index: number, size: number): number {
    if (index < 0 || index >= this.count) return 0
    const previous = this.tree.get(index)
    if (previous === size) return 0
    this.measured.set(index, size)
    this.tree.set(index, size)
    const delta = size - previous
    this.invalidateRange()
    if (delta !== 0) this.adjustScrollForMeasurement(index, delta)
    this.emit()
    return delta
  }

  /** Compensates scroll when items above the viewport change height. */
  private adjustScrollForMeasurement(index: number, delta: number): void {
    if (!this.options.anchorToStart) return
    const firstVisible = this.getRange().startIndex
    if (index >= firstVisible) return
    const nextOffset = Math.max(0, this.scrollOffset + delta)
    const applied = nextOffset - this.scrollOffset
    this.scrollOffset = nextOffset
    if (applied !== 0) for (const listener of [...this.scrollAdjustmentListeners]) listener(applied, nextOffset)
  }

  getMeasurement(index: number): number {
    return this.tree.get(index)
  }

  getMeasurements(): number[] {
    return this.tree.toArray()
  }

  /** Adds items before the current window (prepend) while keeping the visual position. */
  shiftOffset(delta: number): void {
    this.scrollOffset = Math.max(0, this.scrollOffset + delta)
    this.invalidateRange()
  }

  scrollToIndex(index: number, align: ScrollAlign = "auto"): number {
    if (this.count === 0) return 0
    const clamped = Math.min(Math.max(0, index), this.count - 1)
    const start = this.offsetOf(clamped)
    const size = this.tree.get(clamped)
    const viewport = this.viewport
    let target: number
    switch (align) {
      case "start":
        target = start
        break
      case "end":
        target = start + size - viewport
        break
      case "center":
        target = start + size / 2 - viewport / 2
        break
      default: {
        const current = this.scrollOffset
        if (start < current) target = start
        else if (start + size > current + viewport) target = start + size - viewport
        else target = current
      }
    }
    const max = Math.max(0, this.getTotalSize() - viewport)
    const next = Math.min(Math.max(0, target), max)
    this.setScrollOffset(next)
    return next
  }

  getSnapshot(): VirtualizerSnapshot {
    return {
      totalSize: this.getTotalSize(),
      range: this.getRange(),
      virtualItems: this.getVirtualItems(),
      scrollOffset: this.scrollOffset,
    }
  }

  subscribe(listener: (snapshot: VirtualizerSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  onScrollAdjustment(listener: (delta: number, nextOffset: number) => void): () => void {
    this.scrollAdjustmentListeners.add(listener)
    return () => this.scrollAdjustmentListeners.delete(listener)
  }

  private emit(): void {
    if (this.listeners.size === 0) return
    const snapshot = this.getSnapshot()
    for (const listener of [...this.listeners]) listener(snapshot)
  }

  reset(): void {
    this.measured.clear()
    this.rebuild()
    this.emit()
  }
}

export interface GridItem extends VirtualItem {
  row: number
  column: number
}

export interface GridVirtualizerOptions extends Omit<VirtualizerOptions, "lanes"> {
  columns: number
  rowHeight?: number
  gap?: number
  columnGap?: number
}

/** Row-major grid virtualizer built on top of the row virtualizer. */
export class GridVirtualizer {
  private rowVirtualizer: Virtualizer
  private readonly options: GridVirtualizerOptions

  constructor(options: GridVirtualizerOptions) {
    this.options = options
    this.rowVirtualizer = new Virtualizer({
      ...options,
      count: Math.ceil(options.count / Math.max(1, options.columns)),
      estimateSize: (row) => {
        const base = options.rowHeight ?? options.estimateSize(row * options.columns)
        return base
      },
    })
  }

  get rowCount(): number {
    return Math.ceil(this.options.count / Math.max(1, this.options.columns))
  }

  setScrollOffset(offset: number): void {
    this.rowVirtualizer.setScrollOffset(offset)
  }

  setViewportSize(size: number): void {
    this.rowVirtualizer.setViewportSize(size)
  }

  getTotalSize(): number {
    return this.rowVirtualizer.getTotalSize()
  }

  getVirtualItems(): GridItem[] {
    const columns = Math.max(1, this.options.columns)
    const items: GridItem[] = []
    for (const row of this.rowVirtualizer.getVirtualItems()) {
      for (let column = 0; column < columns; column++) {
        const index = row.index * columns + column
        if (index >= this.options.count) break
        items.push({
          index,
          key: this.options.getItemKey ? this.options.getItemKey(index) : index,
          start: row.start,
          end: row.end,
          size: row.size,
          lane: column,
          row: row.index,
          column,
        })
      }
    }
    return items
  }

  measureRow(row: number, size: number): void {
    this.rowVirtualizer.measureItem(row, size)
  }

  scrollToIndex(index: number, align: ScrollAlign = "auto"): number {
    return this.rowVirtualizer.scrollToIndex(Math.floor(index / Math.max(1, this.options.columns)), align)
  }

  getSnapshot(): VirtualizerSnapshot {
    return this.rowVirtualizer.getSnapshot()
  }

  subscribe(listener: (snapshot: VirtualizerSnapshot) => void): () => void {
    return this.rowVirtualizer.subscribe(listener)
  }
}

/** Computes masonry column placement for a set of items. */
export function assignMasonryLanes(
  sizes: readonly number[],
  laneCount: number,
): { lanes: number[]; heights: number[] } {
  const heights = new Array<number>(laneCount).fill(0)
  const lanes: number[] = []
  for (const size of sizes) {
    let lane = 0
    for (let i = 1; i < heights.length; i++) if (heights[i]! < heights[lane]!) lane = i
    lanes.push(lane)
    heights[lane] = heights[lane]! + size
  }
  return { lanes, heights }
}
