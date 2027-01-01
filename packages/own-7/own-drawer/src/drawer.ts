// Copyright (c) 2027 onelpawarai. All rights reserved.

import { clamp, createHostClock, snap, type Clock } from "@zyraxon-ai/own-motion-utils"

export type DrawerPhase = "closed" | "opening" | "open" | "dragging" | "closing"
export type DrawerSide = "bottom" | "top" | "left" | "right"
export type CloseReason = "dismiss" | "escape" | "overlay" | "trigger" | "programmatic"

export interface DrawerState {
  open: boolean
  phase: DrawerPhase
  activeSnapPoint: number
  /** Visible fraction of the drawer, 1 = fully open. */
  height: number
  translate: number
  overlayOpacity: number
  lastCloseReason: CloseReason | null
}

export interface DrawerOptions {
  snapPoints?: readonly number[]
  defaultSnapPoint?: number
  dismissible?: boolean
  dismissThreshold?: number
  velocityThreshold?: number
  side?: DrawerSide
  size?: number
  modal?: boolean
  clock?: Clock
  /** Fraction of the drawer size used to project drag velocity. */
  velocityProjection?: number
  onOpenChange?: (open: boolean, reason: CloseReason | "open") => void
  onSnapChange?: (snapPoint: number) => void
}

export type DrawerListener = (state: DrawerState) => void

const DEFAULT_SNAP_POINTS = [1] as const

/**
 * Headless drawer state machine: snap points, drag physics, dismiss gestures and
 * derived visual values. Rendering and gestures are supplied by the caller.
 */
export class DrawerController {
  private options: DrawerOptions
  private state: DrawerState
  private readonly clock: Clock
  private listeners = new Set<DrawerListener>()
  private dragStart: { height: number; time: number; position: number } | null = null

  constructor(options: DrawerOptions = {}) {
    this.options = { ...options }
    this.clock = options.clock ?? createHostClock()
    const points = this.snapPoints
    const initial = options.defaultSnapPoint ?? points[points.length - 1] ?? 1
    this.state = {
      open: false,
      phase: "closed",
      activeSnapPoint: initial,
      height: 0,
      translate: this.size,
      overlayOpacity: 0,
      lastCloseReason: null,
    }
  }

  get snapPoints(): number[] {
    const points = [...(this.options.snapPoints ?? DEFAULT_SNAP_POINTS)]
    return points.sort((a, b) => a - b)
  }

  get size(): number {
    return this.options.size ?? 0
  }

  get currentState(): DrawerState {
    return this.state
  }

  get isOpen(): boolean {
    return this.state.open
  }

  get side(): DrawerSide {
    return this.options.side ?? "bottom"
  }

  setSize(size: number): void {
    this.options = { ...this.options, size }
    this.syncDerived()
    this.emit()
  }

  setOptions(options: Partial<DrawerOptions>): void {
    this.options = { ...this.options, ...options }
    if (options.snapPoints) {
      const points = this.snapPoints
      if (!points.includes(this.state.activeSnapPoint)) {
        this.state = { ...this.state, activeSnapPoint: points[points.length - 1] ?? 1 }
      }
    }
    this.syncDerived()
    this.emit()
  }

  private syncDerived(): void {
    const size = this.size
    const height = this.state.height
    this.state = {
      ...this.state,
      translate: size === 0 ? 0 : Math.round((1 - height) * size * 1000) / 1000,
      overlayOpacity: clamp(height, 0, 1),
    }
  }

  private setState(patch: Partial<DrawerState>): void {
    this.state = { ...this.state, ...patch }
    this.syncDerived()
  }

  open(snapPoint?: number): void {
    if (this.state.open) {
      if (snapPoint !== undefined) this.setSnapPoint(snapPoint)
      return
    }
    const points = this.snapPoints
    const target = snapPoint ?? this.state.activeSnapPoint ?? points[points.length - 1] ?? 1
    this.setState({ open: true, phase: "opening", activeSnapPoint: target, height: target, lastCloseReason: null })
    this.emit()
    this.options.onOpenChange?.(true, "open")
    this.options.onSnapChange?.(target)
    queueMicrotask(() => {
      if (this.state.open && this.state.phase === "opening") {
        this.setState({ phase: "open" })
        this.emit()
      }
    })
  }

  close(reason: CloseReason = "programmatic"): void {
    if (!this.state.open) return
    this.setState({ open: false, phase: "closing", height: 0, lastCloseReason: reason })
    this.emit()
    this.options.onOpenChange?.(false, reason)
    queueMicrotask(() => {
      if (!this.state.open && this.state.phase === "closing") {
        this.setState({ phase: "closed" })
        this.emit()
      }
    })
  }

  toggle(): void {
    if (this.state.open) this.close("trigger")
    else this.open()
  }

  setSnapPoint(snapPoint: number): void {
    const points = this.snapPoints
    if (!points.includes(snapPoint)) return
    if (snapPoint === this.state.activeSnapPoint) return
    this.setState({ activeSnapPoint: snapPoint, height: snapPoint, phase: this.state.open ? "open" : this.state.phase })
    this.emit()
    this.options.onSnapChange?.(snapPoint)
  }

  beginDrag(point: { position: number; time?: number }): void {
    if (!this.state.open) return
    this.dragStart = { height: this.state.height, time: point.time ?? this.clock.now(), position: point.position }
    this.setState({ phase: "dragging" })
    this.emit()
  }

  /** `delta` is in pixels along the dismiss axis; positive dismisses the drawer. */
  drag(delta: number): void {
    if (!this.dragStart) return
    const size = this.size || 1
    const next = clamp(this.dragStart.height - delta / size, 0, 1)
    this.setState({ height: next, phase: "dragging" })
    this.emit()
  }

  endDrag(velocity = 0, time?: number): void {
    if (!this.dragStart) return
    const size = this.size || 1
    const projection = (velocity / 1000) * (this.options.velocityProjection ?? 0.25) * size
    const projected = clamp(this.state.height - projection / size, 0, 1)
    const threshold = this.options.dismissThreshold ?? 0.35
    const dismissible = this.options.dismissible ?? true
    const dismissVelocity = this.options.velocityThreshold ?? 500
    const elapsed = (time ?? this.clock.now()) - this.dragStart.time
    const measuredVelocity =
      elapsed > 0 ? (((this.dragStart.height - this.state.height) * size) / elapsed) * 1000 : velocity
    const effectiveVelocity = Math.abs(velocity) > Math.abs(measuredVelocity) ? velocity : measuredVelocity
    this.dragStart = null

    if (dismissible && (projected < threshold || effectiveVelocity > dismissVelocity)) {
      this.setState({ phase: "open", height: this.state.height })
      this.close("dismiss")
      return
    }
    const points = this.snapPoints
    const target = snap(projected, points)
    this.setState({ activeSnapPoint: target, height: target, phase: "open" })
    this.emit()
    this.options.onSnapChange?.(target)
  }

  cancelDrag(): void {
    if (!this.dragStart) return
    const restore = this.dragStart.height
    this.dragStart = null
    this.setState({ height: restore, phase: "open" })
    this.emit()
  }

  /** Escape handling: nested drawers close one layer at a time. */
  handleEscape(): boolean {
    if (!this.state.open) return false
    this.close("escape")
    return true
  }

  subscribe(listener: DrawerListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    if (this.listeners.size === 0) return
    const snapshot = this.state
    for (const listener of [...this.listeners]) listener(snapshot)
  }

  /** Derived styles for the content element. */
  contentStyle(): Record<string, string> {
    const side = this.side
    const translate = `${this.state.translate}px`
    const transform =
      side === "bottom" || side === "top"
        ? `translate3d(0, ${side === "top" ? -this.state.translate : this.state.translate}px, 0)`
        : `translate3d(${side === "left" ? -this.state.translate : this.state.translate}px, 0, 0)`
    return {
      transform,
      "--drawer-translate": translate,
      "--drawer-height": String(this.state.height),
    }
  }

  /** Resolves the snap point a drag would land on without mutating state. */
  previewSnap(velocity = 0): number {
    const size = this.size || 1
    const projection = (velocity / 1000) * (this.options.velocityProjection ?? 0.25)
    const projected = clamp(this.state.height - projection, 0, 1)
    return snap(projected, this.snapPoints)
  }
}

export function createDrawer(options?: DrawerOptions): DrawerController {
  return new DrawerController(options)
}

/** Normalises pixel or percentage snap points into fractions of the drawer size. */
export function normalizeSnapPoints(points: readonly (number | string)[], size: number): number[] {
  return points
    .map((point) => {
      if (typeof point === "number") return point > 1 ? clamp(point / (size || point), 0, 1) : clamp(point, 0, 1)
      const parsed = Number.parseFloat(point)
      if (Number.isNaN(parsed)) return 1
      return point.endsWith("%") ? clamp(parsed / 100, 0, 1) : clamp(parsed / (size || parsed), 0, 1)
    })
    .sort((a, b) => a - b)
}
