// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface FlipTransform {
  x: number
  y: number
  scaleX: number
  scaleY: number
  originX: number
  originY: number
  widthDelta: number
  heightDelta: number
}

const safeScale = (from: number, to: number): number => (to === 0 ? 1 : from / to)

/**
 * Computes the inverse transform that makes `next` look like `prev`, the core of
 * FLIP layout animations. Origins are expressed relative to `next`'s top-left.
 */
export function measureFlip(prev: Rect, next: Rect): FlipTransform {
  const prevCenterX = prev.x + prev.width / 2
  const prevCenterY = prev.y + prev.height / 2
  return {
    x: prev.x - next.x,
    y: prev.y - next.y,
    scaleX: safeScale(prev.width, next.width),
    scaleY: safeScale(prev.height, next.height),
    originX: prevCenterX - next.x,
    originY: prevCenterY - next.y,
    widthDelta: next.width - prev.width,
    heightDelta: next.height - prev.height,
  }
}

export function flipStyle(flip: FlipTransform): { transform: string; transformOrigin: string } {
  const parts: string[] = []
  if (flip.x !== 0 || flip.y !== 0) parts.push(`translate(${round(flip.x)}px, ${round(flip.y)}px)`)
  if (flip.scaleX !== 1 || flip.scaleY !== 1) parts.push(`scale(${round(flip.scaleX, 4)}, ${round(flip.scaleY, 4)})`)
  return {
    transform: parts.length > 0 ? parts.join(" ") : "none",
    transformOrigin: `${round(flip.originX)}px ${round(flip.originY)}px`,
  }
}

function round(value: number, precision = 2): number {
  const factor = 10 ** precision
  return Math.round(value * factor) / factor
}

export function hasLayoutChanged(prev: Rect, next: Rect, threshold = 0.5): boolean {
  return (
    Math.abs(prev.x - next.x) > threshold ||
    Math.abs(prev.y - next.y) > threshold ||
    Math.abs(prev.width - next.width) > threshold ||
    Math.abs(prev.height - next.height) > threshold
  )
}

export interface LayoutTransitionOptions {
  duration?: number
  minDuration?: number
  maxDuration?: number
  pixelsPerSecond?: number
}

/** Suggests a duration that keeps perceived speed constant across distances. */
export function suggestLayoutDuration(flip: FlipTransform, options: LayoutTransitionOptions = {}): number {
  const distance = Math.hypot(flip.x, flip.y)
  const scaleDelta = Math.abs(flip.scaleX - 1) + Math.abs(flip.scaleY - 1)
  const travel = distance + scaleDelta * 200
  const speed = options.pixelsPerSecond ?? 900
  const raw = (travel / speed) * 1000
  const min = options.minDuration ?? 120
  const max = options.maxDuration ?? 650
  return Math.min(max, Math.max(min, options.duration ?? raw))
}

export function rectFromOffsets(offset: { top: number; left: number; width: number; height: number }): Rect {
  return { x: offset.left, y: offset.top, width: offset.width, height: offset.height }
}

export function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  const right = Math.max(a.x + a.width, b.x + b.width)
  const bottom = Math.max(a.y + a.height, b.y + b.height)
  return { x, y, width: right - x, height: bottom - y }
}

export interface SharedLayoutSnapshot {
  rects: Map<string, Rect>
}

/** Stores rects between renders so shared elements can crossfade. */
export class SharedLayoutTracker {
  private snapshot: SharedLayoutSnapshot = { rects: new Map() }

  measure(id: string, rect: Rect): void {
    this.snapshot.rects.set(id, rect)
  }

  previous(id: string): Rect | undefined {
    return this.snapshot.rects.get(id)
  }

  diff(id: string, next: Rect): FlipTransform | null {
    const prev = this.previous(id)
    if (!prev) return null
    return hasLayoutChanged(prev, next) ? measureFlip(prev, next) : null
  }

  reset(): void {
    this.snapshot = { rects: new Map() }
  }
}
