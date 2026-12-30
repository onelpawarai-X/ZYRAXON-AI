// Copyright (c) 2026 onelpawarai. All rights reserved.

import { FrameScheduler, createHostClock, type Clock, type TimerHandle } from "@zyraxon-ai/own-motion-utils"
import type { Track } from "./animators.ts"
import type { MotionValue } from "./value.ts"

export interface PlaybackControls {
  readonly isPlaying: boolean
  readonly isFinished: boolean
  readonly duration: number
  readonly currentTime: number
  play(): Promise<{ finished: boolean }>
  pause(): void
  resume(): void
  stop(): void
  finish(): void
  onComplete(listener: (result: { finished: boolean }) => void): () => void
}

export interface BoundTrack {
  value: MotionValue<unknown>
  track: Track<unknown>
}

export interface RunnerOptions {
  scheduler?: FrameScheduler
  clock?: Clock
}

type CompletionListener = (result: { finished: boolean }) => void

abstract class PlaybackBase implements PlaybackControls {
  protected playing = false
  protected finished = false
  protected ended = false
  protected completionListeners = new Set<CompletionListener>()
  protected pending: Array<(result: { finished: boolean }) => void> = []

  abstract readonly duration: number
  abstract readonly currentTime: number

  get isPlaying(): boolean {
    return this.playing
  }

  get isFinished(): boolean {
    return this.ended
  }

  /** True only when the playback ran to completion (not when stopped). */
  get isCompleted(): boolean {
    return this.finished
  }

  abstract play(): Promise<{ finished: boolean }>
  abstract pause(): void
  abstract resume(): void
  abstract stop(): void
  abstract finish(): void

  onComplete(listener: CompletionListener): () => void {
    this.completionListeners.add(listener)
    return () => this.completionListeners.delete(listener)
  }

  protected settle(finished: boolean): void {
    this.finished = finished
    this.ended = true
    this.playing = false
    const result = { finished }
    const pending = this.pending
    this.pending = []
    for (const resolve of pending) resolve(result)
    for (const listener of [...this.completionListeners]) listener(result)
    this.completionListeners.clear()
  }
}

/** Drives one or more tracks from a single frame loop and writes into MotionValues. */
export class AnimationRunner extends PlaybackBase {
  private readonly scheduler: FrameScheduler
  private readonly bindings: BoundTrack[]
  private unsubscribe: (() => void) | null = null
  private paused = false
  private elapsed = 0

  constructor(bindings: BoundTrack[], options: RunnerOptions = {}) {
    super()
    this.bindings = bindings
    this.scheduler = options.scheduler ?? new FrameScheduler(options.clock ?? createHostClock())
  }

  get duration(): number {
    let longest = 0
    for (const { track } of this.bindings) {
      const candidate = (track as unknown as { duration?: number }).duration
      if (typeof candidate === "number") longest = Math.max(longest, candidate)
    }
    return longest
  }

  get currentTime(): number {
    return this.elapsed
  }

  play(): Promise<{ finished: boolean }> {
    if (this.ended) return Promise.resolve({ finished: this.finished })
    const promise = new Promise<{ finished: boolean }>((resolve) => this.pending.push(resolve))
    if (this.playing) return promise
    this.playing = true
    this.paused = false
    for (const binding of this.bindings) binding.value.startAnimation(() => this.stop())
    this.unsubscribe = this.scheduler.add((_time, delta) => this.tick(delta))
    return promise
  }

  private tick(delta: number): void {
    if (this.paused || this.finished) return
    this.elapsed += delta
    let allDone = true
    for (const binding of this.bindings) {
      if (binding.track.done) continue
      const next = binding.track.advance(delta)
      binding.value.set(next)
      if (!binding.track.done) allDone = false
    }
    if (allDone) this.complete(true)
  }

  private complete(finished: boolean): void {
    if (this.ended) return
    this.unsubscribe?.()
    this.unsubscribe = null
    for (const binding of this.bindings) binding.value.clearAnimation()
    this.settle(finished)
  }

  pause(): void {
    if (!this.playing || this.ended) return
    this.paused = true
    this.unsubscribe?.()
    this.unsubscribe = null
  }

  resume(): void {
    if (!this.paused || this.ended) return
    this.paused = false
    this.unsubscribe = this.scheduler.add((_time, delta) => this.tick(delta))
  }

  stop(): void {
    if (this.ended) return
    for (const binding of this.bindings) binding.track.stop()
    this.complete(false)
  }

  finish(): void {
    if (this.ended) return
    for (const binding of this.bindings) binding.value.set(binding.track.finish())
    this.complete(true)
  }
}

export function createRunner(bindings: BoundTrack[], options?: RunnerOptions): AnimationRunner {
  return new AnimationRunner(bindings, options)
}

export interface SequenceStep {
  bindings: BoundTrack[]
  delay?: number
}

/** Plays steps back-to-back, honouring per-step delays. */
export class AnimationSequence extends PlaybackBase {
  private index = -1
  private current: AnimationRunner | null = null
  private timer: TimerHandle | null = null
  private readonly clock: Clock

  constructor(
    private readonly steps: SequenceStep[],
    private readonly options: RunnerOptions = {},
  ) {
    super()
    this.clock = options.clock ?? createHostClock()
  }

  get duration(): number {
    let total = 0
    for (const step of this.steps) {
      total += step.delay ?? 0
      total += new AnimationRunner(step.bindings, this.options).duration
    }
    return total
  }

  get currentTime(): number {
    return this.current?.currentTime ?? 0
  }

  get stepIndex(): number {
    return this.index
  }

  play(): Promise<{ finished: boolean }> {
    if (this.ended) return Promise.resolve({ finished: this.finished })
    const promise = new Promise<{ finished: boolean }>((resolve) => this.pending.push(resolve))
    if (this.playing) return promise
    this.playing = true
    this.finished = false
    this.ended = false
    this.index = -1
    this.runStep(0)
    return promise
  }

  private runStep(index: number): void {
    if (index >= this.steps.length) {
      this.settle(true)
      return
    }
    this.index = index
    const step = this.steps[index]!
    const start = (): void => {
      this.timer = null
      const runner = new AnimationRunner(step.bindings, this.options)
      this.current = runner
      runner.onComplete((result) => {
        if (!result.finished) {
          this.settle(false)
          return
        }
        this.runStep(index + 1)
      })
      void runner.play()
    }
    if (step.delay && step.delay > 0) this.timer = this.clock.setTimeout(start, step.delay)
    else start()
  }

  pause(): void {
    this.current?.pause()
  }

  resume(): void {
    this.current?.resume()
  }

  stop(): void {
    if (this.timer) this.clock.clearTimeout(this.timer)
    this.timer = null
    this.current?.stop()
    this.current = null
    this.settle(false)
  }

  finish(): void {
    if (this.timer) this.clock.clearTimeout(this.timer)
    this.timer = null
    this.current?.finish()
    this.current = null
    this.settle(true)
  }
}
