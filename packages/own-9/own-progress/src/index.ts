// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Progress bars.
 *
 * Rendering is pure: `render()` returns the bar string for the current state and
 * the caller decides where it goes. Timing is injectable (`now`) so ETA and rate
 * calculations are deterministic in tests.
 */
import { stringWidth } from '@zyraxon-ai/own-string-width'

export interface ProgressOptions {
  total?: number
  /** Width of the `:bar` token in cells (default `40`). */
  width?: number
  /** Format string (default `':bar :percent :current/:total'`). */
  format?: string
  /** Character used for the completed portion (default `█`). */
  complete?: string
  /** Character used for the incomplete portion (default `░`). */
  incomplete?: string
  /** Character used for the head of the bar (default `''`). */
  head?: string
  clear?: boolean
  /** Clock used for rate/ETA calculations. */
  now?: () => number
  /** Smoothing factor for the rate (0–1, default `0.2`). */
  smoothing?: number
  /** Text shown after the bar. */
  suffix?: string
}

export interface ProgressSnapshot {
  current: number
  total: number
  percent: number
  elapsed: number
  rate: number
  eta: number
  complete: boolean
}

const DEFAULT_FORMAT = ':bar :percent :current/:total'

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--'
  const total = Math.round(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const pad = (value: number) => String(value).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${pad(minutes)}:${pad(secs)}`
}

export class ProgressBar {
  total: number
  current = 0
  readonly width: number
  format: string
  private readonly completeChar: string
  private readonly incompleteChar: string
  private readonly headChar: string
  private readonly clock: () => number
  private readonly smoothing: number
  private startedAt: number
  private lastTickAt: number
  private smoothedRate = 0
  private finished = false
  suffix: string
  readonly metrics = { renders: 0, ticks: 0, resets: 0 }

  constructor(options: ProgressOptions = {}) {
    this.total = options.total ?? 100
    if (this.total <= 0) throw new RangeError('progress: total must be positive')
    this.width = Math.max(1, options.width ?? 40)
    this.format = options.format ?? DEFAULT_FORMAT
    this.completeChar = options.complete ?? '█'
    this.incompleteChar = options.incomplete ?? '░'
    this.headChar = options.head ?? ''
    this.clock = options.now ?? (() => performance.now())
    this.smoothing = Math.min(1, Math.max(0, options.smoothing ?? 0.2))
    this.suffix = options.suffix ?? ''
    this.startedAt = this.clock()
    this.lastTickAt = this.startedAt
  }

  get percent(): number {
    return Math.min(1, this.current / this.total)
  }

  get complete(): boolean {
    return this.current >= this.total
  }

  get elapsedMs(): number {
    return Math.max(0, this.clock() - this.startedAt)
  }

  /** Items per second, exponentially smoothed. */
  get rate(): number {
    return this.smoothedRate
  }

  /** Seconds remaining, or `Infinity` when unknown. */
  get eta(): number {
    if (this.complete) return 0
    if (this.smoothedRate <= 0) return Number.POSITIVE_INFINITY
    return (this.total - this.current) / this.smoothedRate
  }

  /** Advance by `delta` (default `1`). */
  tick(delta = 1): this {
    this.update(this.current + delta)
    return this
  }

  update(value: number): this {
    const now = this.clock()
    const previous = this.current
    this.current = Math.min(this.total, Math.max(0, value))
    const deltaItems = this.current - previous
    const deltaSeconds = Math.max(1e-6, (now - this.lastTickAt) / 1000)
    this.lastTickAt = now
    if (deltaItems > 0) {
      const instant = deltaItems / deltaSeconds
      this.smoothedRate = this.smoothedRate === 0 ? instant : this.smoothedRate * (1 - this.smoothing) + instant * this.smoothing
    }
    this.metrics.ticks++
    if (this.current >= this.total) this.finished = true
    return this
  }

  /** Restart the bar with a new total. */
  reset(total = this.total): this {
    this.total = total
    this.current = 0
    this.finished = false
    this.smoothedRate = 0
    this.startedAt = this.clock()
    this.lastTickAt = this.startedAt
    this.metrics.resets++
    return this
  }

  snapshot(): ProgressSnapshot {
    return {
      current: this.current,
      total: this.total,
      percent: this.percent,
      elapsed: this.elapsedMs / 1000,
      rate: this.smoothedRate,
      eta: this.eta,
      complete: this.complete,
    }
  }

  /** The `:bar` token. */
  bar(): string {
    const filled = Math.round(this.percent * this.width)
    const head = this.headChar && filled < this.width ? this.headChar : ''
    const headWidth = stringWidth(head)
    const completeWidth = Math.max(0, filled - headWidth)
    return this.completeChar.repeat(completeWidth) + head + this.incompleteChar.repeat(Math.max(0, this.width - completeWidth - headWidth))
  }

  /** Render the bar using the current format. */
  render(): string {
    this.metrics.renders++
    const tokens: Record<string, string> = {
      bar: this.bar(),
      percent: `${Math.floor(this.percent * 100)}%`,
      current: String(this.current),
      total: String(this.total),
      elapsed: formatDuration(this.elapsedMs / 1000),
      eta: formatDuration(this.eta),
      rate: this.smoothedRate > 0 ? this.smoothedRate.toFixed(1) : '0.0',
      suffix: this.suffix,
    }
    return this.format.replace(/:\{?([a-z]+)\}?/g, (match, token: string) => tokens[token] ?? match)
  }

  /** True once the bar reached its total. */
  get isComplete(): boolean {
    return this.finished
  }
}

/** Coordinates several bars rendered as a block. */
export class MultiBar {
  private readonly bars: Array<{ name: string; bar: ProgressBar }> = []

  add(name: string, options: ProgressOptions = {}): ProgressBar {
    const bar = new ProgressBar(options)
    this.bars.push({ name, bar })
    return bar
  }

  get(name: string): ProgressBar | undefined {
    return this.bars.find((entry) => entry.name === name)?.bar
  }

  tick(name: string, delta = 1): void {
    this.get(name)?.tick(delta)
  }

  /** Render every bar on its own line. */
  render(): string {
    return this.bars.map(({ name, bar }) => `${name} ${bar.render()}`).join('\n')
  }

  /** Progress across all bars, weighted by total. */
  overall(): ProgressSnapshot {
    const total = this.bars.reduce((sum, entry) => sum + entry.bar.total, 0)
    const current = this.bars.reduce((sum, entry) => sum + entry.bar.current, 0)
    const elapsed = Math.max(0, ...this.bars.map((entry) => entry.bar.snapshot().elapsed))
    return {
      current,
      total,
      percent: total === 0 ? 0 : current / total,
      elapsed,
      rate: 0,
      eta: Number.POSITIVE_INFINITY,
      complete: this.bars.every((entry) => entry.bar.isComplete),
    }
  }

  get complete(): boolean {
    return this.bars.length > 0 && this.bars.every((entry) => entry.bar.isComplete)
  }
}

/** A single-line "spinner-free" progress writer for piped output. */
export class StreamProgress {
  private readonly bar: ProgressBar
  private readonly write: (text: string) => void
  private readonly intervalMs: number
  private lastWrite = Number.NEGATIVE_INFINITY
  private readonly clock: () => number

  constructor(
    options: ProgressOptions & { write?: (text: string) => void; intervalMs?: number; now?: () => number } = {},
  ) {
    this.bar = new ProgressBar(options)
    this.write = options.write ?? ((text) => process.stderr.write(text))
    this.intervalMs = options.intervalMs ?? 100
    this.clock = options.now ?? (() => performance.now())
  }

  tick(delta = 1): void {
    this.bar.tick(delta)
    this.flush()
  }

  flush(force = false): void {
    const now = this.clock()
    if (!force && now - this.lastWrite < this.intervalMs && !this.bar.complete) return
    this.lastWrite = now
    this.write(`\r${this.bar.render()}`)
    if (this.bar.complete) this.write('\n')
  }

  get progress(): ProgressBar {
    return this.bar
  }
}

export function createProgress(options: ProgressOptions = {}): ProgressBar {
  return new ProgressBar(options)
}

export function formatDurationSeconds(seconds: number): string {
  return formatDuration(seconds)
}
