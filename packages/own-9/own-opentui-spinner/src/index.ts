// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Spinner frames and a deterministic animation controller.
 *
 * Frames are pure data so they can be rendered by any surface (TUI renderable,
 * plain stdout, progress bar). Timing is driven by the caller (`tick(ms)`), which
 * makes animations testable and lets a single render loop drive many spinners.
 */

export interface SpinnerPreset {
  name: string
  frames: string[]
  /** Milliseconds per frame. */
  interval: number
}

export const spinnerPresets = {
  dots: { name: 'dots', frames: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'], interval: 80 },
  line: { name: 'line', frames: ['-', '\\', '|', '/'], interval: 130 },
  arc: { name: 'arc', frames: ['◜', '◝', '◞', '◟'], interval: 100 },
  circle: { name: 'circle', frames: ['◐', '◓', '◑', '◒'], interval: 120 },
  bounce: { name: 'bounce', frames: ['⠁', '⠂', '⠄', '⠂'], interval: 120 },
  clock: { name: 'clock', frames: ['🕐', '🕑', '🕒', '🕓', '🕔', '🕕', '🕖', '🕗', '🕘', '🕙', '🕚', '🕛'], interval: 100 },
  moon: { name: 'moon', frames: ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'], interval: 120 },
  square: { name: 'square', frames: ['◰', '◳', '◲', '◱'], interval: 120 },
  triangle: { name: 'triangle', frames: ['◢', '◣', '◤', '◥'], interval: 100 },
  pipe: { name: 'pipe', frames: ['┤', '┘', '┴', '└', '├', '┌', '┬', '┐'], interval: 100 },
  grow: { name: 'grow', frames: ['▁', '▃', '▄', '▅', '▆', '▇', '▆', '▅', '▄', '▃'], interval: 120 },
  ascii: { name: 'ascii', frames: ['.', 'o', 'O', 'o'], interval: 200 },
  simple: { name: 'simple', frames: ['⣾', '⣽', '⣻', '⢿', '⡿', '⣟', '⣯', '⣷'], interval: 80 },
} as const satisfies Record<string, SpinnerPreset>

export type SpinnerPresetName = keyof typeof spinnerPresets

export interface SpinnerOptions {
  /** Preset name or explicit frame list. */
  preset?: SpinnerPresetName | SpinnerPreset
  frames?: string[]
  interval?: number
  /** Text appended after the frame. */
  text?: string
  /** Static frame used when animations are disabled. */
  staticFrame?: string
  /** Start paused (default `false`). */
  paused?: boolean
}

export interface SpinnerState {
  frame: string
  index: number
  text: string
  elapsed: number
  running: boolean
}

/** Resolve options into a preset, tolerating partial overrides. */
export function resolvePreset(options: SpinnerOptions = {}): SpinnerPreset {
  const preset =
    typeof options.preset === 'object'
      ? options.preset
      : options.preset
        ? spinnerPresets[options.preset]
        : spinnerPresets.dots
  const frames = options.frames ?? preset.frames
  if (frames.length === 0) throw new RangeError('spinner: frames must not be empty')
  return { name: preset.name, frames: [...frames], interval: options.interval ?? preset.interval }
}

/** Frame for a given elapsed time. */
export function frameAt(elapsedMs: number, preset: SpinnerPreset): string {
  const index = Math.floor(Math.max(0, elapsedMs) / Math.max(1, preset.interval)) % preset.frames.length
  return preset.frames[index]!
}

/** Deterministic spinner driven by explicit ticks. */
export class Spinner {
  readonly preset: SpinnerPreset
  text: string
  elapsed = 0
  running: boolean
  private readonly staticFrame: string
  private readonly reducedMotion: boolean

  constructor(options: SpinnerOptions & { reducedMotion?: boolean } = {}) {
    this.preset = resolvePreset(options)
    this.text = options.text ?? ''
    this.running = !(options.paused ?? false)
    this.staticFrame = options.staticFrame ?? this.preset.frames[0]!
    this.reducedMotion = options.reducedMotion ?? false
  }

  get index(): number {
    return Math.floor(this.elapsed / Math.max(1, this.preset.interval)) % this.preset.frames.length
  }

  get frame(): string {
    if (this.reducedMotion) return this.staticFrame
    return this.preset.frames[this.index]!
  }

  get state(): SpinnerState {
    return { frame: this.frame, index: this.index, text: this.text, elapsed: this.elapsed, running: this.running }
  }

  /** Advance the animation; returns true when the frame changed. */
  tick(deltaMs: number): boolean {
    if (!this.running) return false
    const before = this.index
    this.elapsed += Math.max(0, deltaMs)
    return this.index !== before
  }

  start(): this {
    this.running = true
    return this
  }

  pause(): this {
    this.running = false
    return this
  }

  reset(): this {
    this.elapsed = 0
    return this
  }

  setText(text: string): this {
    this.text = text
    return this
  }

  /** Rendered frame plus optional text. */
  render(): string {
    return this.text === '' ? this.frame : `${this.frame} ${this.text}`
  }
}

export interface RenderOptions {
  /** ANSI SGR prefix applied to the frame. */
  color?: string
  /** ANSI reset suffix (default `\u001b[0m` when a color is set). */
  reset?: string
}

/** Render a single frame with optional colour. */
export function renderSpinner(frame: string, text = '', options: RenderOptions = {}): string {
  const body = text === '' ? frame : `${frame} ${text}`
  if (!options.color) return body
  return `${options.color}${body}${options.reset ?? '\u001b[0m'}`
}

export function createSpinner(options: SpinnerOptions = {}): Spinner {
  return new Spinner(options)
}

/** All preset names, useful for documentation and `--spinner` flags. */
export const spinnerNames = Object.keys(spinnerPresets) as SpinnerPresetName[]
