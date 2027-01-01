// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { AnimateOptions } from "./animate.ts"

export type ReducedMotionOption = "always" | "never" | "user" | "system"

export interface ReducedMotionPort {
  matches(): boolean
}

export interface MotionConfigOptions {
  transition?: Omit<AnimateOptions, "onUpdate" | "onComplete" | "scheduler" | "clock">
  reducedMotion?: ReducedMotionOption
  reducedMotionPort?: ReducedMotionPort
}

const ZERO_TRANSITION: Omit<AnimateOptions, "onUpdate" | "onComplete" | "scheduler" | "clock"> = {
  duration: 0,
  delay: 0,
  repeat: 0,
}

export class MotionConfig {
  private transition: Omit<AnimateOptions, "onUpdate" | "onComplete" | "scheduler" | "clock">
  private reducedMotion: ReducedMotionOption
  private readonly port: ReducedMotionPort | undefined

  constructor(options: MotionConfigOptions = {}) {
    this.transition = options.transition ?? {}
    this.reducedMotion = options.reducedMotion ?? "never"
    this.port = options.reducedMotionPort
  }

  setTransition(transition: Omit<AnimateOptions, "onUpdate" | "onComplete" | "scheduler" | "clock">): void {
    this.transition = { ...this.transition, ...transition }
  }

  setReducedMotion(option: ReducedMotionOption): void {
    this.reducedMotion = option
  }

  get defaults(): Omit<AnimateOptions, "onUpdate" | "onComplete" | "scheduler" | "clock"> {
    return { ...this.transition }
  }

  shouldReduceMotion(): boolean {
    switch (this.reducedMotion) {
      case "always":
        return true
      case "never":
        return false
      case "user":
        return this.port?.matches() ?? false
      case "system":
        return this.port?.matches() ?? false
      default:
        return false
    }
  }

  /** Merges caller options with the config defaults and strips animation when reduced motion is on. */
  resolve(
    options: Omit<AnimateOptions, "onUpdate" | "onComplete" | "scheduler" | "clock"> = {},
  ): Omit<AnimateOptions, "onUpdate" | "onComplete" | "scheduler" | "clock"> {
    const merged = { ...this.transition, ...options }
    if (this.shouldReduceMotion()) return { ...merged, ...ZERO_TRANSITION, type: "tween" }
    return merged
  }
}

export const defaultMotionConfig = new MotionConfig()

/** Extracts a duration in milliseconds from a CSS transition string (`200ms`, `0.3s`). */
export function parseCssDuration(input: string | undefined): number | null {
  if (!input) return null
  const match = /^(-?\d*\.?\d+)(ms|s)$/i.exec(input.trim())
  if (!match) return null
  const value = Number.parseFloat(match[1]!)
  return match[2]!.toLowerCase() === "s" ? value * 1000 : value
}

export interface TransitionResolverInput {
  from?: number | string
  to?: number | string
  velocity?: number
  config?: Omit<AnimateOptions, "onUpdate" | "onComplete" | "scheduler" | "clock">
}

/** Picks spring when a gesture carries velocity, tween otherwise. */
export function resolveTransition(
  input: TransitionResolverInput = {},
): Omit<AnimateOptions, "onUpdate" | "onComplete" | "scheduler" | "clock"> {
  const config = input.config ?? {}
  if (config.type) return config
  if (input.velocity !== undefined && Math.abs(input.velocity) > 400) {
    return { ...config, type: "spring", stiffness: 220, damping: 28, velocity: input.velocity }
  }
  return { ...config, type: config.type ?? "tween" }
}
