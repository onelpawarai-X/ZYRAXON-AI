// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createHostClock, type Clock } from "@zyraxon-ai/own-motion-utils"
import { detectCollisions, withoutActive, type Collision, type CollisionStrategy } from "./collision.ts"
import { applyTransform, identityTransform, type Point, type Rect, type Transform } from "./geometry.ts"
import { applyModifiers, type Modifier } from "./modifiers.ts"
import {
  DragAnnouncer,
  type AnnouncementContext,
  type DragAnnouncements,
  type LiveRegionPort,
  createMemoryLiveRegion,
} from "./announcements.ts"
import { AutoScrollController, type AutoScrollOptions, type ScrollPort } from "./auto-scroll.ts"
import { KeyboardSensor, PointerSensor, SensorRegistry, type SensorHost } from "./sensors.ts"

export interface DroppableEntry {
  id: string
  rect: Rect
  data?: unknown
  disabled?: boolean
}

export class DroppableRegistry {
  private entries = new Map<string, DroppableEntry>()

  register(entry: DroppableEntry): void {
    this.entries.set(entry.id, entry)
  }

  unregister(id: string): void {
    this.entries.delete(id)
  }

  updateRect(id: string, rect: Rect): void {
    const entry = this.entries.get(id)
    if (entry) this.entries.set(id, { ...entry, rect })
  }

  get(id: string): DroppableEntry | undefined {
    return this.entries.get(id)
  }

  all(): DroppableEntry[] {
    return [...this.entries.values()]
  }

  active(): DroppableEntry[] {
    return this.all().filter((entry) => !entry.disabled)
  }

  rects(): Map<string, Rect> {
    const map = new Map<string, Rect>()
    for (const entry of this.active()) map.set(entry.id, entry.rect)
    return map
  }

  measure(measure: (id: string) => Rect | undefined): void {
    for (const entry of this.all()) {
      const rect = measure(entry.id)
      if (rect) this.entries.set(entry.id, { ...entry, rect })
    }
  }

  clear(): void {
    this.entries.clear()
  }

  get size(): number {
    return this.entries.size
  }
}

export type DragStatus = "idle" | "pending" | "dragging" | "dropping"

export interface DragSnapshot {
  status: DragStatus
  activeId: string | null
  overId: string | null
  delta: Point
  transform: Transform
  collisions: Collision[]
  pointer: Point | null
}

export interface DragEngineOptions {
  registry: DroppableRegistry
  collisionStrategy?: CollisionStrategy
  modifiers?: readonly Modifier[]
  announcements?: Partial<DragAnnouncements>
  liveRegion?: LiveRegionPort
  autoScroll?: AutoScrollOptions | false
  clock?: Clock
  activationDistance?: number
  activationDelay?: number
  onDragStart?: (snapshot: DragSnapshot) => void
  onDragOver?: (snapshot: DragSnapshot) => void
  onDragEnd?: (snapshot: DragSnapshot) => void
  onDragCancel?: (snapshot: DragSnapshot) => void
  onScroll?: (delta: Point, snapshot: DragSnapshot) => void
}

const emptySnapshot = (): DragSnapshot => ({
  status: "idle",
  activeId: null,
  overId: null,
  delta: { x: 0, y: 0 },
  transform: identityTransform(),
  collisions: [],
  pointer: null,
})

/** Central drag state machine; sensors call into it through the `SensorHost` contract. */
export class DragEngine implements SensorHost {
  private readonly registry: DroppableRegistry
  private readonly strategy: CollisionStrategy
  private readonly modifiers: readonly Modifier[]
  private readonly announcer: DragAnnouncer
  private readonly clock: Clock
  private readonly options: DragEngineOptions
  private readonly autoScroll: AutoScrollController | null
  private state: DragSnapshot = emptySnapshot()
  private origin: Point = { x: 0, y: 0 }
  private activeRect: Rect | null = null
  private listeners = new Set<(snapshot: DragSnapshot) => void>()
  private readonly sensors = new SensorRegistry()
  readonly pointerSensor: PointerSensor
  readonly keyboardSensor: KeyboardSensor

  constructor(options: DragEngineOptions) {
    this.options = options
    this.registry = options.registry
    this.strategy = options.collisionStrategy ?? "closestCenter"
    this.modifiers = options.modifiers ?? []
    this.clock = options.clock ?? createHostClock()
    this.autoScroll = options.autoScroll === false ? null : new AutoScrollController(options.autoScroll ?? {})
    this.announcer = new DragAnnouncer(options.liveRegion ?? createMemoryLiveRegion(), options.announcements)
    this.pointerSensor = new PointerSensor({
      host: this,
      clock: this.clock,
      activationDistance: options.activationDistance,
      activationDelay: options.activationDelay,
    })
    this.keyboardSensor = new KeyboardSensor({ host: this })
    this.sensors.register(this.pointerSensor)
    this.sensors.register(this.keyboardSensor)
  }

  get snapshot(): DragSnapshot {
    return this.state
  }

  get activeElementRect(): Rect | null {
    return this.activeRect
  }

  getActiveId(): string | null {
    return this.state.activeId
  }

  get isDragging(): boolean {
    return this.state.status === "dragging"
  }

  /** Starts a drag from a pointer event. */
  pointerDown(activeId: string, point: Point): void {
    const entry = this.registry.get(activeId)
    this.activeRect = entry?.rect ?? null
    this.origin = point
    this.state = { ...emptySnapshot(), status: "pending", activeId, pointer: point }
    this.emit()
    this.pointerSensor.pointerDown(activeId, point)
  }

  pointerMove(point: Point): void {
    this.pointerSensor.pointerMove(point)
  }

  pointerUp(point?: Point): void {
    this.pointerSensor.pointerUp(point)
  }

  /** Starts a drag programmatically (used by keyboard sensors and tests). */
  startDrag(activeId: string, point: Point): void {
    const entry = this.registry.get(activeId)
    if (!entry) return
    this.activeRect = entry.rect
    this.origin = point
    this.state = {
      status: "dragging",
      activeId,
      overId: null,
      delta: { x: 0, y: 0 },
      transform: identityTransform(),
      collisions: [],
      pointer: point,
    }
    this.announcer.announce("onDragStart", { activeId, overId: null })
    this.options.onDragStart?.(this.state)
    this.emit()
    this.recompute(point)
  }

  moveDrag(point: Point): void {
    if (this.state.status !== "dragging") return
    this.recompute(point)
  }

  endDrag(point?: Point): void {
    if (this.state.status !== "dragging") {
      this.state = emptySnapshot()
      this.emit()
      return
    }
    if (point) this.recompute(point)
    const finished: DragSnapshot = { ...this.state, status: "dropping" }
    this.state = finished
    this.announcer.announce("onDragEnd", { activeId: finished.activeId!, overId: finished.overId })
    this.options.onDragEnd?.(finished)
    this.emit()
    this.state = emptySnapshot()
    this.activeRect = null
    this.emit()
  }

  cancelDrag(): void {
    if (!this.state.activeId) return
    const cancelled: DragSnapshot = { ...this.state, status: "idle" }
    this.announcer.announce("onDragCancel", { activeId: cancelled.activeId!, overId: cancelled.overId })
    this.options.onDragCancel?.(cancelled)
    this.state = emptySnapshot()
    this.activeRect = null
    this.emit()
  }

  private recompute(point: Point): void {
    const activeId = this.state.activeId
    if (!activeId || !this.activeRect) return
    const delta = { x: point.x - this.origin.x, y: point.y - this.origin.y }
    const transform = applyModifiers({ x: delta.x, y: delta.y, scaleX: 1, scaleY: 1 }, this.modifiers, {
      activeRect: this.activeRect,
      pointer: point,
    })
    const movedRect = applyTransform(this.activeRect, transform)
    const collisions = withoutActive(
      detectCollisions(this.strategy, {
        activeRect: movedRect,
        droppableRects: this.registry.rects(),
        pointer: point,
        activeId,
      }),
      activeId,
    )
    const overId = collisions[0]?.id ?? null
    const previousOver = this.state.overId
    this.state = { ...this.state, delta, transform, collisions, pointer: point, overId }
    if (overId !== previousOver) {
      this.announcer.announce("onDragOver", { activeId, overId })
      this.options.onDragOver?.(this.state)
    }
    this.emit()
  }

  /** Applies auto-scroll for the current pointer position inside a scroll container. */
  updateAutoScroll(container: Rect, port?: ScrollPort): Point {
    if (!this.autoScroll || !this.state.pointer) return { x: 0, y: 0 }
    const delta = this.autoScroll.update(this.state.pointer, container)
    if (port && (delta.x !== 0 || delta.y !== 0)) {
      port.scrollBy(delta)
      this.options.onScroll?.(delta, this.state)
    }
    return delta
  }

  keyboardKey(key: string): void {
    const activeId = this.state.activeId ?? this.registry.active()[0]?.id
    if (!activeId) return
    this.keyboardSensor.handleKey(key, activeId)
  }

  subscribe(listener: (snapshot: DragSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    if (this.listeners.size === 0) return
    const snapshot = this.state
    for (const listener of [...this.listeners]) listener(snapshot)
  }

  get announcements(): DragAnnouncer {
    return this.announcer
  }

  get sensorRegistry(): SensorRegistry {
    return this.sensors
  }

  destroy(): void {
    this.listeners.clear()
    this.sensors.destroy()
    this.autoScroll?.stop()
  }
}

export function createDragEngine(options: DragEngineOptions): DragEngine {
  return new DragEngine(options)
}

/** Snapshot context used by announcements in adapters. */
export function announcementContext(snapshot: DragSnapshot, position?: number, total?: number): AnnouncementContext {
  return { activeId: snapshot.activeId ?? "", overId: snapshot.overId, position, total }
}
