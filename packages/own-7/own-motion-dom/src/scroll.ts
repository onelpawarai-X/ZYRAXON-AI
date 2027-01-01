// Copyright (c) 2027 onelpawarai. All rights reserved.

export type ScrollEdge = "start" | "center" | "end"

export interface ScrollGeometry {
  /** Scroll offset of the container. */
  scroll: number
  /** Visible size of the container on the scroll axis. */
  viewport: number
  /** Offset of the target relative to the container's scroll origin. */
  target: number
  /** Size of the target on the scroll axis. */
  targetSize: number
  /** Total scrollable size of the container. */
  contentSize?: number
}

export interface ScrollRange {
  from: number
  to: number
}

function edgeOffset(edge: ScrollEdge, start: number, size: number): number {
  if (edge === "start") return start
  if (edge === "center") return start + size / 2
  return start + size
}

/**
 * Resolves a `[target-edge, container-edge]` pair into a scroll-offset range.
 * `"start end"` maps progress 0 to the moment the target's start meets the viewport's end.
 */
export function resolveScrollRange(
  targetEdge: ScrollEdge,
  containerEdge: ScrollEdge,
  geometry: ScrollGeometry,
): ScrollRange {
  const targetPoint = edgeOffset(targetEdge, geometry.target, geometry.targetSize)
  const containerPoint = edgeOffset(containerEdge, 0, geometry.viewport)
  const from = targetPoint - containerPoint
  const to = from + geometry.targetSize + geometry.viewport
  return { from, to }
}

export function scrollProgress(geometry: ScrollGeometry, range?: ScrollRange): number {
  const resolved = range ?? resolveScrollRange("start", "end", geometry)
  const span = resolved.to - resolved.from
  if (span === 0) return geometry.scroll >= resolved.to ? 1 : 0
  const raw = (geometry.scroll - resolved.from) / span
  return raw < 0 ? 0 : raw > 1 ? 1 : raw
}

export interface ScrollTimelineOptions {
  target?: [ScrollEdge, ScrollEdge]
  axis?: "x" | "y"
}

/** Tracks scroll progress for a target element with clamping. */
export class ScrollTimeline {
  private readonly target: [ScrollEdge, ScrollEdge]
  private lastProgress = 0
  private listeners = new Set<(progress: number) => void>()

  constructor(options: ScrollTimelineOptions = {}) {
    this.target = options.target ?? ["start", "end"]
  }

  update(geometry: ScrollGeometry): number {
    const range = resolveScrollRange(this.target[0], this.target[1], geometry)
    const progress = scrollProgress(geometry, range)
    if (progress !== this.lastProgress) {
      this.lastProgress = progress
      for (const listener of [...this.listeners]) listener(progress)
    }
    return progress
  }

  get progress(): number {
    return this.lastProgress
  }

  onChange(listener: (progress: number) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

export interface ElementGeometry {
  containerTop: number
  containerHeight: number
  targetTop: number
  targetHeight: number
}

/**
 * Computes 0→1 progress for an element travelling through a viewport, matching
 * the common `offset: ["start end", "end start"]` recipe.
 */
export function elementProgress(
  geometry: ElementGeometry,
  offsets: [ScrollEdge, ScrollEdge] = ["start", "end"],
): number {
  const targetStart = edgeOffset(offsets[0], geometry.targetTop, geometry.targetHeight)
  // Offsets are expressed at scroll 0, so the viewport edge is its own size, not the current scroll.
  const viewportEdge = edgeOffset(offsets[1], 0, geometry.containerHeight)
  const start = targetStart - viewportEdge
  const span = geometry.targetHeight + geometry.containerHeight
  if (span === 0) return 0
  const progress = (geometry.containerTop - start) / span
  return progress < 0 ? 0 : progress > 1 ? 1 : progress
}

/** Maps a scroll delta into a parallax translation, clamped to the configured bounds. */
export function parallax(scrollDelta: number, speed: number, bounds?: { min?: number; max?: number }): number {
  const value = scrollDelta * speed
  const min = bounds?.min ?? -Infinity
  const max = bounds?.max ?? Infinity
  return value < min ? min : value > max ? max : value
}

/** Distance the page can scroll, never negative. */
export function scrollableDistance(contentSize: number, viewport: number): number {
  return Math.max(0, contentSize - viewport)
}

/** True when the container is scrolled to (or past) the bottom within a tolerance. */
export function isAtBottom(scroll: number, viewport: number, contentSize: number, tolerance = 1): boolean {
  return scroll + viewport >= contentSize - tolerance
}
