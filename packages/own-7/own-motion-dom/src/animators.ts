// Copyright (c) 2027 onelpawarai. All rights reserved.

import {
  clamp,
  interpolate,
  resolveEasing,
  type EasingDefinition,
  type Interpolator,
} from "@zyraxon-ai/own-motion-utils"

export type RepeatType = "loop" | "reverse" | "mirror"

export interface Track<T = number> {
  readonly value: T
  readonly done: boolean
  advance(deltaMs: number): T
  finish(): T
  stop(): void
}

export interface TweenOptions<T = number> {
  keyframes?: readonly T[]
  duration?: number
  easing?: EasingDefinition
  delay?: number
  repeat?: number
  repeatType?: RepeatType
  repeatDelay?: number
  direction?: "normal" | "reverse" | "alternate" | "alternate-reverse"
  times?: readonly number[]
}

export interface SpringOptions {
  stiffness?: number
  damping?: number
  mass?: number
  velocity?: number
  restDelta?: number
  restSpeed?: number
  duration?: number
  bounce?: number
}

export interface InertiaOptions {
  velocity?: number
  power?: number
  timeConstant?: number
  modifyTarget?: (target: number) => number
  min?: number
  max?: number
  bounceStiffness?: number
  bounceDamping?: number
  maxDuration?: number
}

export type Transition =
  ({ type?: "tween" } & TweenOptions) | ({ type: "spring" } & SpringOptions) | ({ type: "inertia" } & InertiaOptions)

function buildInterpolator<T>(keyframes: readonly T[], times?: readonly number[]): Interpolator[] {
  const stops = times ?? keyframes.map((_, index) => (keyframes.length === 1 ? 0 : index / (keyframes.length - 1)))
  const segments: Interpolator[] = []
  for (let i = 0; i < keyframes.length - 1; i++)
    segments.push(interpolate(keyframes[i] as number | string, keyframes[i + 1] as number | string))
  return segments.map((segment, index) => {
    const span = (stops[index + 1] ?? 1) - (stops[index] ?? 0)
    return (t: number) => segment(span === 0 ? 1 : clamp((t - (stops[index] ?? 0)) / span, 0, 1))
  })
}

export class TweenTrack<T = number> implements Track<T> {
  readonly from: T
  readonly to: T
  readonly duration: number
  private readonly interpolators: Interpolator[]
  private readonly stops: readonly number[]
  private readonly easing: (t: number) => number
  private readonly delay: number
  private readonly repeat: number
  private readonly repeatType: RepeatType
  private readonly repeatDelay: number
  private readonly direction: NonNullable<TweenOptions<T>["direction"]>
  private elapsed = 0
  private cycles = 0
  private current: T
  private finished = false

  constructor(from: T, to: T, options: TweenOptions<T> = {}) {
    const keyframes = options.keyframes && options.keyframes.length > 0 ? options.keyframes : [from, to]
    this.from = keyframes[0]!
    this.to = keyframes[keyframes.length - 1]!
    this.duration = Math.max(0, options.duration ?? 300)
    this.easing = resolveEasing(options.easing)
    this.delay = Math.max(0, options.delay ?? 0)
    this.repeat = options.repeat ?? 0
    this.repeatType = options.repeatType ?? "loop"
    this.repeatDelay = Math.max(0, options.repeatDelay ?? 0)
    this.direction = options.direction ?? "normal"
    this.stops =
      options.times ?? keyframes.map((_, index) => (keyframes.length === 1 ? 0 : index / (keyframes.length - 1)))
    this.interpolators = buildInterpolator(keyframes, this.stops)
    this.current = this.direction === "reverse" || this.direction === "alternate-reverse" ? this.to : this.from
  }

  get value(): T {
    return this.current
  }

  get done(): boolean {
    return this.finished
  }

  private sample(progress: number): T {
    const t = clamp(progress, 0, 1)
    if (this.interpolators.length === 0) return this.from
    if (t >= 1) return this.to
    const eased = clamp(this.easing(t), -1, 2)
    let index = this.interpolators.length - 1
    for (let i = 0; i < this.interpolators.length; i++) {
      if (eased <= (this.stops[i + 1] ?? 1)) {
        index = i
        break
      }
    }
    return this.interpolators[index]!(eased) as T
  }

  advance(deltaMs: number): T {
    if (this.finished) return this.current
    this.elapsed += deltaMs
    if (this.elapsed < this.delay) return this.current
    const active = this.elapsed - this.delay
    const cycleDuration = this.duration === 0 ? 1e-6 : this.duration
    const totalCycle = cycleDuration + this.repeatDelay
    const cycleIndex = Math.floor(active / totalCycle)
    const inCycle = active - cycleIndex * totalCycle
    if (cycleIndex > this.repeat) {
      this.finished = true
      this.current = this.finalValue()
      return this.current
    }
    const local = clamp(inCycle / cycleDuration, 0, 1)
    const reversed = this.isReversed(cycleIndex)
    const progress = reversed ? 1 - local : local
    this.current = this.sample(progress)
    if (cycleIndex === this.repeat && inCycle >= cycleDuration) {
      this.finished = true
      this.current = this.finalValue()
    }
    return this.current
  }

  private isReversed(cycleIndex: number): boolean {
    const direction = this.direction
    if (direction === "reverse") return true
    if (direction === "alternate") return cycleIndex % 2 === 1
    if (direction === "alternate-reverse") return cycleIndex % 2 === 0
    if (this.repeatType === "reverse" || this.repeatType === "mirror") return cycleIndex % 2 === 1
    return false
  }

  private finalValue(): T {
    const reverse = this.direction === "reverse" || this.direction === "alternate-reverse"
    const yoyo = this.repeatType === "mirror" || this.repeatType === "reverse"
    if (yoyo && this.repeat % 2 === 1) return reverse ? this.to : this.from
    return reverse ? this.from : this.to
  }

  finish(): T {
    this.finished = true
    this.current = this.finalValue()
    return this.current
  }

  stop(): void {
    this.finished = true
  }
}

const SPRING_PRESETS = {
  gentle: { stiffness: 120, damping: 14 },
  wobbly: { stiffness: 180, damping: 12 },
  stiff: { stiffness: 380, damping: 30 },
  slow: { stiffness: 60, damping: 15 },
  snappy: { stiffness: 300, damping: 26 },
} as const

export class SpringTrack implements Track<number> {
  readonly from: number
  readonly to: number
  private position: number
  private velocity: number
  private readonly stiffness: number
  private readonly damping: number
  private readonly mass: number
  private readonly restDelta: number
  private readonly restSpeed: number
  private readonly duration: number | null
  private readonly timeScale: number
  private elapsed = 0
  private finished = false

  constructor(from: number, to: number, options: SpringOptions = {}) {
    const bounce = clamp(options.bounce ?? 0.25, 0, 1)
    this.from = from
    this.to = to
    this.position = from
    this.velocity = options.velocity ?? 0
    this.stiffness = options.stiffness ?? 100 + (1 - bounce) * 300
    this.damping = options.damping ?? 10 + (1 - bounce) * 20
    this.mass = options.mass ?? 1
    this.restDelta = options.restDelta ?? 0.5
    this.restSpeed = options.restSpeed ?? 10
    this.duration = options.duration ?? null
    this.timeScale = this.duration && this.duration > 0 ? this.estimateDuration() / this.duration : 1
  }

  static preset(name: keyof typeof SPRING_PRESETS): SpringOptions {
    return { ...SPRING_PRESETS[name] }
  }

  private estimateDuration(): number {
    const omega = Math.sqrt(this.stiffness / this.mass)
    return Math.max(50, (4.6 / Math.max(omega, 1e-3)) * 1000)
  }

  get value(): number {
    return this.position
  }

  get done(): boolean {
    return this.finished
  }

  get currentVelocity(): number {
    return this.velocity
  }

  advance(deltaMs: number): number {
    if (this.finished) return this.position
    const scaled = Math.max(0, deltaMs) * this.timeScale
    this.elapsed += scaled
    const step = 1000 / 240
    let remaining = scaled
    while (remaining > 0) {
      const dt = Math.min(step, remaining) / 1000
      remaining -= step
      const springForce = -this.stiffness * (this.position - this.to)
      const dampingForce = -this.damping * this.velocity
      const acceleration = (springForce + dampingForce) / this.mass
      this.velocity += acceleration * dt
      this.position += this.velocity * dt
      if (Math.abs(this.velocity) <= this.restSpeed && Math.abs(this.position - this.to) <= this.restDelta) {
        this.position = this.to
        this.velocity = 0
        this.finished = true
        break
      }
    }
    if (this.duration && this.elapsed >= this.duration) {
      this.position = this.to
      this.velocity = 0
      this.finished = true
    }
    return this.position
  }

  finish(): number {
    this.finished = true
    this.position = this.to
    this.velocity = 0
    return this.position
  }

  stop(): void {
    this.finished = true
  }
}

export class InertiaTrack implements Track<number> {
  readonly from: number
  readonly to: number
  private readonly velocity: number
  private readonly power: number
  private readonly timeConstant: number
  private readonly maxDuration: number
  private elapsed = 0
  private position: number
  private finished = false

  constructor(from: number, options: InertiaOptions = {}) {
    this.from = from
    this.position = from
    this.velocity = options.velocity ?? 0
    this.power = options.power ?? 0.8
    this.timeConstant = options.timeConstant ?? 700
    this.maxDuration = options.maxDuration ?? 2000
    const projected = from + (this.velocity * this.timeConstant) / 1000
    let target = options.modifyTarget ? options.modifyTarget(projected) : projected
    if (options.min !== undefined) target = Math.max(target, options.min)
    if (options.max !== undefined) target = Math.min(target, options.max)
    this.to = target
  }

  get value(): number {
    return this.position
  }

  get done(): boolean {
    return this.finished
  }

  advance(deltaMs: number): number {
    if (this.finished) return this.position
    this.elapsed += Math.max(0, deltaMs)
    const t = this.elapsed / 1000
    const progress = 1 - Math.exp(-t / (this.timeConstant / 1000))
    const eased = progress ** this.power
    this.position = this.from + (this.to - this.from) * eased
    if (this.elapsed >= this.maxDuration || Math.abs(this.to - this.position) < 0.1) {
      this.position = this.to
      this.finished = true
    }
    return this.position
  }

  finish(): number {
    this.finished = true
    this.position = this.to
    return this.position
  }

  stop(): void {
    this.finished = true
  }
}

export function createTrack<T>(from: T, to: T, transition: Transition = {}): Track<T> {
  if (transition.type === "spring") return new SpringTrack(Number(from), Number(to), transition) as unknown as Track<T>
  if (transition.type === "inertia") return new InertiaTrack(Number(from), transition) as unknown as Track<T>
  const { type: _type, ...rest } = transition as TweenOptions<T> & { type?: string }
  return new TweenTrack(from, to, rest)
}

export { SPRING_PRESETS }
