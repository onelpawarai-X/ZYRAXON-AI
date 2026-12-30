// Copyright (c) 2026 onelpawarai. All rights reserved.

import { FrameScheduler, createHostClock, type Clock, type EasingDefinition } from "@zyraxon-ai/own-motion-utils"
import {
  AnimationRunner,
  MotionValue,
  SpringTrack,
  TweenTrack,
  type BoundTrack,
  type PlaybackControls,
  type RepeatType,
  type SpringOptions,
} from "@zyraxon-ai/own-motion-dom"

export type AnimatableValue = number | string
export type KeyframeSet = AnimatableValue | readonly AnimatableValue[]
export type Keyframes = Record<string, KeyframeSet>
export type KeyframeObject = Record<string, AnimatableValue>

export interface MotionStyleHost {
  style: {
    setProperty(name: string, value: string): void
    getPropertyValue?(name: string): string
    removeProperty?(name: string): void
  }
}

export interface MotionValueHost {
  set(value: AnimatableValue): void
  get(): AnimatableValue
}

export type AnimationTarget = Record<string, AnimatableValue> | MotionStyleHost | Record<string, MotionValueHost>

export interface AnimateOptions {
  duration?: number
  easing?: EasingDefinition
  delay?: number
  repeat?: number
  repeatType?: RepeatType
  type?: "tween" | "spring" | "inertia"
  stiffness?: number
  damping?: number
  mass?: number
  velocity?: number
  bounce?: number
  restDelta?: number
  onUpdate?: (latest: Record<string, AnimatableValue>) => void
  onComplete?: () => void
  scheduler?: FrameScheduler
  clock?: Clock
}

export interface AnimationControls extends PlaybackControls {
  readonly values: Record<string, MotionValue<AnimatableValue>>
  readonly latest: Record<string, AnimatableValue>
  then(onFulfilled?: (result: { finished: boolean }) => void): Promise<{ finished: boolean }>
}

function isStyleHost(target: unknown): target is MotionStyleHost {
  return typeof target === "object" && target !== null && typeof (target as MotionStyleHost).style === "object"
}

function isMotionValueHost(target: unknown): target is Record<string, MotionValueHost> {
  if (typeof target !== "object" || target === null) return false
  const values = Object.values(target)
  return values.length > 0 && values.every((value) => typeof (value as MotionValueHost)?.set === "function")
}

function readTarget(target: AnimationTarget, prop: string): AnimatableValue | undefined {
  if (isMotionValueHost(target)) return target[prop]?.get()
  if (isStyleHost(target)) {
    const value = target.style.getPropertyValue?.(prop)
    return value === undefined || value === "" ? undefined : value
  }
  return (target as Record<string, AnimatableValue>)[prop]
}

function writeTarget(target: AnimationTarget, prop: string, value: AnimatableValue): void {
  if (isMotionValueHost(target)) {
    target[prop]?.set(value)
    return
  }
  if (isStyleHost(target)) {
    const cssProp = prop.startsWith("--") ? prop : prop.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)
    const cssValue = typeof value === "number" ? (UNITLESS.has(prop) ? String(value) : `${value}px`) : value
    target.style.setProperty(cssProp, cssValue)
    return
  }
  ;(target as Record<string, AnimatableValue>)[prop] = value
}

const UNITLESS = new Set(["opacity", "zIndex", "lineHeight", "flex", "order", "scale", "fontWeight"])

function normalizeKeyframes(
  input: Keyframes | readonly KeyframeObject[],
  from?: AnimatableValue,
): Map<string, AnimatableValue[]> {
  const map = new Map<string, AnimatableValue[]>()
  if (Array.isArray(input)) {
    for (const frame of input as readonly KeyframeObject[]) {
      for (const [prop, value] of Object.entries(frame)) {
        const list = map.get(prop) ?? []
        list.push(value)
        map.set(prop, list)
      }
    }
    return map
  }
  for (const [prop, value] of Object.entries(input as Keyframes)) {
    const list = Array.isArray(value) ? [...(value as readonly AnimatableValue[])] : [value as AnimatableValue]
    if (from !== undefined && (list.length === 1 || list[0] !== from)) list.unshift(from)
    map.set(prop, list)
  }
  return map
}

/** Animates properties on a plain object, a style host, or a record of MotionValues. */
export function animate(
  target: AnimationTarget,
  keyframes: Keyframes | readonly KeyframeObject[],
  options: AnimateOptions = {},
): AnimationControls {
  const clock = options.clock ?? createHostClock()
  const scheduler = options.scheduler ?? new FrameScheduler(clock)
  const values: Record<string, MotionValue<AnimatableValue>> = {}
  const bindings: BoundTrack[] = []
  const latest: Record<string, AnimatableValue> = {}
  const frames = normalizeKeyframes(keyframes)

  for (const [prop, list] of frames) {
    const current = readTarget(target, prop)
    const start = current ?? (typeof list[0] === "number" ? 0 : list[0])
    const framesWithStart = list.length === 1 ? [start, list[0]] : list
    const initial = readTarget(target, prop) ?? start
    const value = new MotionValue<AnimatableValue>(initial)
    values[prop] = value
    latest[prop] = initial
    value.onChange((next) => {
      latest[prop] = next
      writeTarget(target, prop, next)
      options.onUpdate?.({ ...latest })
    })
    const numeric =
      typeof framesWithStart[0] === "number" && typeof framesWithStart[framesWithStart.length - 1] === "number"
    const springOptions: SpringOptions = {
      stiffness: options.stiffness,
      damping: options.damping,
      mass: options.mass,
      velocity: options.velocity,
      bounce: options.bounce,
      restDelta: options.restDelta,
    }
    const track =
      options.type === "spring" && numeric
        ? new SpringTrack(
            Number(framesWithStart[0]),
            Number(framesWithStart[framesWithStart.length - 1]),
            springOptions,
          )
        : new TweenTrack(framesWithStart[0], framesWithStart[framesWithStart.length - 1], {
            keyframes: framesWithStart,
            duration: options.duration ?? 300,
            easing: options.easing,
            delay: options.delay,
            repeat: options.repeat,
            repeatType: options.repeatType,
          })
    bindings.push({ value: value as MotionValue<unknown>, track: track as never })
  }

  const runner = new AnimationRunner(bindings, { scheduler, clock })
  const play = runner.play.bind(runner)
  const controls: AnimationControls = {
    get isPlaying() {
      return runner.isPlaying
    },
    get isFinished() {
      return runner.isFinished
    },
    get duration() {
      return runner.duration
    },
    get currentTime() {
      return runner.currentTime
    },
    values,
    latest,
    play,
    pause: () => runner.pause(),
    resume: () => runner.resume(),
    stop: () => runner.stop(),
    finish: () => runner.finish(),
    onComplete: (listener) => runner.onComplete(listener),
    then(onFulfilled) {
      const promise = runner.isFinished ? Promise.resolve({ finished: runner.isFinished }) : runner.play()
      if (onFulfilled) void promise.then(onFulfilled)
      return promise
    },
  }
  runner.onComplete(() => options.onComplete?.())
  return controls
}

export function stagger(
  delay: number,
  options: { start?: number; from?: "first" | "last" | "center"; ease?: (t: number) => number } = {},
): (index: number, total: number) => number {
  const start = options.start ?? 0
  const ease = options.ease ?? ((t: number) => t)
  return (index: number, total: number) => {
    const from = options.from ?? "first"
    const position = from === "last" ? total - 1 - index : from === "center" ? Math.abs(index - (total - 1) / 2) : index
    return start + delay * ease(total <= 1 ? 0 : position / (total - 1))
  }
}

export function animationDurationOf(controls: PlaybackControls): number {
  return controls.duration
}
