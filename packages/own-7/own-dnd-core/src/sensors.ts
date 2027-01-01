// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createHostClock, type Clock } from "@zyraxon-ai/own-motion-utils"
import { distanceBetween, type Point } from "./geometry.ts"

export interface SensorHost {
  startDrag(activeId: string, point: Point): void
  moveDrag(point: Point): void
  endDrag(point?: Point): void
  cancelDrag(): void
  getActiveId(): string | null
}

export interface Sensor {
  readonly name: string
  destroy?(): void
}

export interface PointerSensorOptions {
  activationDistance?: number
  activationDelay?: number
  tolerance?: number
  clock?: Clock
  host: SensorHost
}

/** Pointer/touch drag activation with distance or long-press constraints. */
export class PointerSensor implements Sensor {
  readonly name = "pointer"
  private readonly host: SensorHost
  private readonly clock: Clock
  private readonly activationDistance: number
  private readonly activationDelay: number
  private readonly tolerance: number
  private activeId: string | null = null
  private origin: Point | null = null
  private last: Point | null = null
  private startedAt = 0
  private activated = false
  private timer: { cancel(): void } | null = null

  constructor(options: PointerSensorOptions) {
    this.host = options.host
    this.clock = options.clock ?? createHostClock()
    this.activationDistance = options.activationDistance ?? 3
    this.activationDelay = options.activationDelay ?? 0
    this.tolerance = options.tolerance ?? 5
  }

  get isActive(): boolean {
    return this.activated
  }

  pointerDown(activeId: string, point: Point): void {
    this.activeId = activeId
    this.origin = point
    this.last = point
    this.startedAt = this.clock.now()
    this.activated = false
    if (this.activationDelay > 0) {
      const handle = this.clock.setTimeout(() => {
        if (this.activeId && this.origin && !this.activated) this.activate(this.origin)
      }, this.activationDelay)
      this.timer = { cancel: () => this.clock.clearTimeout(handle) }
    }
  }

  pointerMove(point: Point): void {
    if (!this.activeId || !this.origin) return
    if (!this.activated) {
      if (distanceBetween(point, this.origin) < this.activationDistance) return
      if (this.activationDelay > 0 && this.clock.now() - this.startedAt < this.activationDelay) return
      this.activate(point)
    }
    this.last = point
    this.host.moveDrag(point)
  }

  pointerUp(point?: Point): void {
    this.timer?.cancel()
    this.timer = null
    const activeId = this.activeId
    if (!activeId) return
    const end = point ?? this.last ?? this.origin ?? { x: 0, y: 0 }
    const wasActivated = this.activated
    this.reset()
    if (wasActivated) this.host.endDrag(end)
  }

  cancel(): void {
    this.timer?.cancel()
    this.timer = null
    const wasActivated = this.activated
    this.reset()
    if (wasActivated) this.host.cancelDrag()
  }

  /** Handles the long-press timer firing between pointer moves. */
  tick(): void {
    if (!this.activeId || this.activated || this.activationDelay === 0) return
    if (this.clock.now() - this.startedAt >= this.activationDelay && this.origin) this.activate(this.origin)
  }

  private activate(point: Point): void {
    if (!this.activeId) return
    this.activated = true
    this.last = point
    this.host.startDrag(this.activeId, point)
  }

  private reset(): void {
    this.activeId = null
    this.origin = null
    this.last = null
    this.activated = false
  }

  get toleranceDistance(): number {
    return this.tolerance
  }

  destroy(): void {
    this.timer?.cancel()
    this.timer = null
    this.reset()
  }
}

export interface KeyboardCoordinates {
  x: number
  y: number
}

export interface KeyboardSensorOptions {
  host: SensorHost
  coordinateGetter?: (context: { activeId: string; offset: Point; key: string }) => KeyboardCoordinates
  step?: number
  /** Keys that begin a keyboard drag. */
  startKeys?: readonly string[]
  /** Keys that end a keyboard drag. */
  endKeys?: readonly string[]
}

export interface KeyboardAction {
  type: "start" | "move" | "end" | "cancel" | "none"
  delta?: Point
}

const DEFAULT_MOVES: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
}

/** Keyboard sensor translating arrow keys into drag movement. */
export class KeyboardSensor implements Sensor {
  readonly name = "keyboard"
  private readonly host: SensorHost
  private readonly step: number
  private readonly coordinateGetter?: KeyboardSensorOptions["coordinateGetter"]
  private readonly startKeys: readonly string[]
  private readonly endKeys: readonly string[]
  private activeId: string | null = null
  private offset: Point = { x: 0, y: 0 }

  constructor(options: KeyboardSensorOptions) {
    this.host = options.host
    this.step = options.step ?? 25
    this.coordinateGetter = options.coordinateGetter
    this.startKeys = options.startKeys ?? ["Enter", " "]
    this.endKeys = options.endKeys ?? ["Enter", " ", "Escape"]
  }

  handleKey(key: string, activeId: string): KeyboardAction {
    if (!this.activeId) {
      if (this.startKeys.includes(key)) {
        this.activeId = activeId
        this.offset = { x: 0, y: 0 }
        this.host.startDrag(activeId, { x: 0, y: 0 })
        return { type: "start" }
      }
      return { type: "none" }
    }
    if (key === "Escape") {
      this.activeId = null
      this.offset = { x: 0, y: 0 }
      this.host.cancelDrag()
      return { type: "cancel" }
    }
    if (this.endKeys.includes(key)) {
      this.activeId = null
      this.host.endDrag(this.offset)
      return { type: "end" }
    }
    const direction = DEFAULT_MOVES[key]
    if (!direction) return { type: "none" }
    const delta = { x: direction.x * this.step, y: direction.y * this.step }
    this.offset = { x: this.offset.x + delta.x, y: this.offset.y + delta.y }
    const next = this.coordinateGetter ? this.coordinateGetter({ activeId, offset: this.offset, key }) : this.offset
    this.host.moveDrag({ x: next.x, y: next.y })
    return { type: "move", delta }
  }

  get currentOffset(): Point {
    return this.offset
  }

  destroy(): void {
    this.activeId = null
    this.offset = { x: 0, y: 0 }
  }
}

/** Simple sensor registry so adapters can add custom inputs. */
export class SensorRegistry {
  private sensors = new Map<string, Sensor>()

  register(sensor: Sensor): void {
    this.sensors.set(sensor.name, sensor)
  }

  get(name: string): Sensor | undefined {
    return this.sensors.get(name)
  }

  list(): Sensor[] {
    return [...this.sensors.values()]
  }

  destroy(): void {
    for (const sensor of this.sensors.values()) sensor.destroy?.()
    this.sensors.clear()
  }
}
