// Copyright (c) 2026 onelpawarai. All rights reserved.

import { rectBottom, rectRight, type Point, type Rect } from "./geometry.ts"

export interface AutoScrollOptions {
  /** Distance from the edge where scrolling starts. */
  threshold?: number
  maxSpeed?: number
  acceleration?: number
  enabled?: boolean
}

export interface ScrollPort {
  scrollBy(delta: Point): void
  getScrollOffset?(): Point
}

function edgeSpeed(distance: number, threshold: number, maxSpeed: number, acceleration: number): number {
  if (distance >= threshold) return 0
  const ratio = 1 - Math.max(0, distance) / threshold
  return maxSpeed * ratio ** acceleration
}

/** Computes the scroll delta needed to keep a dragged item inside the viewport. */
export function computeAutoScrollDelta(pointer: Point, container: Rect, options: AutoScrollOptions = {}): Point {
  if (options.enabled === false) return { x: 0, y: 0 }
  const threshold = options.threshold ?? 48
  const maxSpeed = options.maxSpeed ?? 25
  const acceleration = options.acceleration ?? 2
  let x = 0
  let y = 0
  const distanceLeft = pointer.x - container.left
  const distanceRight = rectRight(container) - pointer.x
  const distanceTop = pointer.y - container.top
  const distanceBottom = rectBottom(container) - pointer.y
  if (distanceLeft < threshold) x = -edgeSpeed(distanceLeft, threshold, maxSpeed, acceleration)
  else if (distanceRight < threshold) x = edgeSpeed(distanceRight, threshold, maxSpeed, acceleration)
  if (distanceTop < threshold) y = -edgeSpeed(distanceTop, threshold, maxSpeed, acceleration)
  else if (distanceBottom < threshold) y = edgeSpeed(distanceBottom, threshold, maxSpeed, acceleration)
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 }
}

/** Stateful auto-scroll driver that only emits when the delta changes. */
export class AutoScrollController {
  private last: Point = { x: 0, y: 0 }
  private readonly options: AutoScrollOptions

  constructor(options: AutoScrollOptions = {}) {
    this.options = options
  }

  update(pointer: Point, container: Rect): Point {
    const next = computeAutoScrollDelta(pointer, container, this.options)
    this.last = next
    return next
  }

  apply(port: ScrollPort, pointer: Point, container: Rect): Point {
    const delta = this.update(pointer, container)
    if (delta.x !== 0 || delta.y !== 0) port.scrollBy(delta)
    return delta
  }

  get delta(): Point {
    return this.last
  }

  stop(): void {
    this.last = { x: 0, y: 0 }
  }
}

/** Accumulates scroll while a drag hovers near the edge of a scroll container. */
export class AutoScrollLoop {
  private handle: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly port: ScrollPort,
    private readonly getPointer: () => Point,
    private readonly getContainer: () => Rect,
    private readonly controller = new AutoScrollController(),
    private readonly intervalMs = 16,
  ) {}

  start(): void {
    if (this.handle !== null) return
    this.handle = setInterval(() => {
      this.controller.apply(this.port, this.getPointer(), this.getContainer())
    }, this.intervalMs)
  }

  stop(): void {
    if (this.handle !== null) clearInterval(this.handle)
    this.handle = null
    this.controller.stop()
  }

  get running(): boolean {
    return this.handle !== null
  }
}
