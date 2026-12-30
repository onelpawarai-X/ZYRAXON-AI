// Copyright (c) 2026 onelpawarai. All rights reserved.

import { VelocityTracker, clamp, createHostClock, type Clock } from "@zyraxon-ai/own-motion-utils"

export interface DragBounds {
  left?: number | string
  right?: number | string
  top?: number | string
  bottom?: number | string
}

export interface ResolvedBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface ElementSize {
  width: number
  height: number
}

/**
 * Resolves drag constraints into pixel bounds. Numeric bounds are absolute offsets
 * from the element's resting position; string bounds are relative to the element
 * size (`"100%"`) or raw pixels.
 */
export function resolveDragBounds(bounds: DragBounds, size: ElementSize): ResolvedBounds {
  const resolve = (value: number | string | undefined, dimension: number, fallback: number): number => {
    if (value === undefined) return fallback
    if (typeof value === "number") return value
    const parsed = Number.parseFloat(value)
    if (Number.isNaN(parsed)) return fallback
    return value.endsWith("%") ? (parsed / 100) * dimension : parsed
  }
  return {
    minX: resolve(bounds.left, size.width, -Infinity),
    maxX: resolve(bounds.right, size.width, Infinity),
    minY: resolve(bounds.top, size.height, -Infinity),
    maxY: resolve(bounds.bottom, size.height, Infinity),
  }
}

export function constrainPoint(point: { x: number; y: number }, bounds: ResolvedBounds): { x: number; y: number } {
  return {
    x: clamp(point.x, bounds.minX, bounds.maxX),
    y: clamp(point.y, bounds.minY, bounds.maxY),
  }
}

/** Progressive resistance past a boundary, matching iOS-style rubber banding. */
export function rubberband(offset: number, min: number, max: number, constant = 0.55): number {
  if (offset < min) return min + (offset - min) * constant
  if (offset > max) return max + (offset - max) * constant
  return offset
}

/** Projected travel of a fling, used to pick the landing snap point. */
export function projectInertia(velocity: number, power = 0.8, timeConstant = 325): number {
  return ((velocity * timeConstant) / 1000) * power
}

export function snapPoint(value: number, points: readonly number[]): number {
  let best = points[0] ?? value
  let bestDistance = Infinity
  for (const point of points) {
    const distance = Math.abs(point - value)
    if (distance < bestDistance) {
      best = point
      bestDistance = distance
    }
  }
  return best
}

export function snapToGrid(
  value: { x: number; y: number },
  grid: number | readonly [number, number],
): { x: number; y: number } {
  const [stepX, stepY] = typeof grid === "number" ? [grid, grid] : grid
  return { x: Math.round(value.x / stepX) * stepX, y: Math.round(value.y / stepY) * stepY }
}

export interface PointerSample {
  x: number
  y: number
  time: number
}

export interface DragRecognizerOptions {
  activationDistance?: number
  axis?: "x" | "y" | "both"
  clock?: Clock
  onStart?: (point: PointerSample) => void
  onMove?: (point: { x: number; y: number }, delta: { x: number; y: number }) => void
  onEnd?: (info: { offset: { x: number; y: number }; velocity: { x: number; y: number } }) => void
  onCancel?: () => void
}

/** Pointer-driven drag recognizer with activation distance, axis locking and velocity. */
export class DragRecognizer {
  private readonly clock: Clock
  private readonly activationDistance: number
  private readonly axis: "x" | "y" | "both"
  private startPoint: PointerSample | null = null
  private lastPoint: { x: number; y: number } | null = null
  private active = false
  private cancelled = false
  private readonly velocityX: VelocityTracker
  private readonly velocityY: VelocityTracker

  constructor(private readonly options: DragRecognizerOptions = {}) {
    this.clock = options.clock ?? createHostClock()
    this.activationDistance = options.activationDistance ?? 3
    this.axis = options.axis ?? "both"
    this.velocityX = new VelocityTracker()
    this.velocityY = new VelocityTracker()
  }

  get isActive(): boolean {
    return this.active
  }

  pointerDown(point: { x: number; y: number }): void {
    const sample: PointerSample = { x: point.x, y: point.y, time: this.clock.now() }
    this.startPoint = sample
    this.lastPoint = { x: point.x, y: point.y }
    this.active = false
    this.cancelled = false
    this.velocityX.reset()
    this.velocityY.reset()
    this.velocityX.add(point.x, sample.time)
    this.velocityY.add(point.y, sample.time)
  }

  pointerMove(point: { x: number; y: number }): void {
    if (!this.startPoint || this.cancelled) return
    const time = this.clock.now()
    this.velocityX.add(point.x, time)
    this.velocityY.add(point.y, time)
    if (!this.active) {
      const dx = point.x - this.startPoint.x
      const dy = point.y - this.startPoint.y
      if (Math.hypot(dx, dy) < this.activationDistance) return
      this.active = true
      this.options.onStart?.(this.startPoint)
    }
    const previous = this.lastPoint ?? { x: point.x, y: point.y }
    const rawDelta = { x: point.x - previous.x, y: point.y - previous.y }
    const delta = {
      x: this.axis === "y" ? 0 : rawDelta.x,
      y: this.axis === "x" ? 0 : rawDelta.y,
    }
    this.lastPoint = { x: point.x, y: point.y }
    this.options.onMove?.(point, delta)
  }

  pointerUp(point?: { x: number; y: number }): void {
    if (!this.startPoint) return
    if (point) this.pointerMove(point)
    const start = this.startPoint
    const end = point ?? this.lastPoint ?? { x: start.x, y: start.y }
    const offset = {
      x: this.axis === "y" ? 0 : end.x - start.x,
      y: this.axis === "x" ? 0 : end.y - start.y,
    }
    const velocity = {
      x: this.axis === "y" ? 0 : this.velocityX.velocity(),
      y: this.axis === "x" ? 0 : this.velocityY.velocity(),
    }
    const wasActive = this.active
    this.startPoint = null
    this.lastPoint = null
    this.active = false
    if (wasActive) this.options.onEnd?.({ offset, velocity })
  }

  cancel(): void {
    if (!this.startPoint) return
    this.cancelled = true
    this.startPoint = null
    this.lastPoint = null
    this.active = false
    this.options.onCancel?.()
  }
}

export type HoverState = "idle" | "hover" | "press" | "drag"

export interface HoverPressOptions {
  activationDistance?: number
  longPressDelay?: number
  clock?: Clock
  onChange?: (state: HoverState) => void
}

/** Minimal hover/press state machine that pairs with the drag recognizer. */
export class HoverPressRecognizer {
  private state: HoverState = "idle"
  private pressStart: number | null = null
  private readonly clock: Clock

  constructor(private readonly options: HoverPressOptions = {}) {
    this.clock = options.clock ?? createHostClock()
  }

  get current(): HoverState {
    return this.state
  }

  private setState(next: HoverState): void {
    if (this.state === next) return
    this.state = next
    this.options.onChange?.(next)
  }

  enter(): void {
    if (this.state === "idle") this.setState("hover")
  }

  leave(): void {
    if (this.state === "hover" || this.state === "press") this.setState("idle")
    this.pressStart = null
  }

  down(): void {
    this.pressStart = this.clock.now()
    this.setState("press")
  }

  move(distance: number): void {
    if (this.state === "press" && distance >= (this.options.activationDistance ?? 3)) this.setState("drag")
  }

  up(): void {
    this.pressStart = null
    this.setState("hover")
  }

  cancel(): void {
    this.pressStart = null
    this.setState("idle")
  }

  isLongPress(): boolean {
    if (this.pressStart === null) return false
    return this.clock.now() - this.pressStart >= (this.options.longPressDelay ?? 500)
  }
}
