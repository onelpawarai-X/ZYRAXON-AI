// Copyright (c) 2026 onelpawarai. All rights reserved.

import { VelocityTracker, createHostClock, type Clock } from "@zyraxon-ai/own-motion-utils"

export type MotionValueListener<T> = (value: T, previous: T) => void

export interface MotionValueOptions<T> {
  equals?: (a: T, b: T) => boolean
  clock?: Clock
  numeric?: boolean
}

/**
 * A single animated value with change subscriptions and velocity tracking.
 * Framework agnostic: adapters subscribe and push into their own reactivity.
 */
export class MotionValue<T = number> {
  private currentValue: T
  private previousValue: T
  private listeners = new Set<MotionValueListener<T>>()
  private readonly equals: (a: T, b: T) => boolean
  private readonly clock: Clock
  private readonly tracker: VelocityTracker | null
  private readonly numeric: boolean
  private stopAnimation: ((reason: "stop" | "replaced") => void) | null = null
  private destroyed = false

  constructor(initial: T, options: MotionValueOptions<T> = {}) {
    this.currentValue = initial
    this.previousValue = initial
    this.equals = options.equals ?? Object.is
    this.clock = options.clock ?? createHostClock()
    this.numeric = options.numeric ?? typeof initial === "number"
    this.tracker = this.numeric ? new VelocityTracker() : null
  }

  get(): T {
    return this.currentValue
  }

  getPrevious(): T {
    return this.previousValue
  }

  get isAnimating(): boolean {
    return this.stopAnimation !== null
  }

  set(value: T): void {
    if (this.destroyed) return
    if (this.equals(value, this.currentValue)) return
    this.previousValue = this.currentValue
    this.currentValue = value
    if (this.tracker && typeof value === "number") this.tracker.add(value, this.clock.now())
    for (const listener of [...this.listeners]) listener(value, this.previousValue)
  }

  /** Sets without notifying listeners; used when adopting a server-rendered value. */
  jump(value: T): void {
    this.previousValue = value
    this.currentValue = value
  }

  update(updater: (value: T) => T): void {
    this.set(updater(this.currentValue))
  }

  onChange(listener: MotionValueListener<T>): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  on(listener: MotionValueListener<T>): () => void {
    return this.onChange(listener)
  }

  getVelocity(): number {
    return this.tracker?.velocity() ?? 0
  }

  /** Registers the active animation's stop function so a newer animation can pre-empt it. */
  startAnimation(stop: (reason: "stop" | "replaced") => void): void {
    this.stopAnimation?.("replaced")
    this.stopAnimation = stop
  }

  stop(): void {
    const stop = this.stopAnimation
    this.stopAnimation = null
    stop?.("stop")
  }

  clearAnimation(): void {
    this.stopAnimation = null
  }

  destroy(): void {
    this.destroyed = true
    this.stopAnimation?.("stop")
    this.stopAnimation = null
    this.listeners.clear()
    this.tracker?.reset()
  }

  get listenerCount(): number {
    return this.listeners.size
  }

  get destroyedFlag(): boolean {
    return this.destroyed
  }
}

export function motionValue<T = number>(initial: T, options?: MotionValueOptions<T>): MotionValue<T> {
  return new MotionValue(initial, options)
}

export function isMotionValue(value: unknown): value is MotionValue<unknown> {
  return value instanceof MotionValue
}

/** Writes every MotionValue in a record back into a plain object. */
export function collectValues<T extends Record<string, unknown>>(values: { [K in keyof T]: MotionValue<T[K]> }): T {
  const output = {} as T
  for (const key of Object.keys(values) as Array<keyof T>) output[key] = values[key].get()
  return output
}
