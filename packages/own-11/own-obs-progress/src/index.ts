// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Progress bars.
 *
 * Rendering is a pure function of state: `render()` never writes, so bars can
 * be embedded in TUIs, tests or streams. Timing is injected, the rate is an
 * exponential moving average and stream writes are throttled.
 */
import { formatClock, humanize } from '@zyraxon-ai/own-obs-ms'

export interface ProgressStream {
  write(chunk: string): unknown
  isTTY?: boolean
  columns?: number
}

export interface ProgressSnapshot {
  current: number
  total: number
  percent: number
  elapsed: number
  rate: number
  eta: number
  complete: boolean
  width: number
}

export type TokenResolver = (snapshot: ProgressSnapshot, bar: ProgressBar) => string

export interface ProgressOptions {
  total?: number
  /** Width of `:bar` in cells (default `40`). */
  width?: number
  /** Template using `:token` placeholders. */
  format?: string
  complete?: string
  incomplete?: string
  head?: string
  /** Clock used for rate/ETA (default `Date.now`). */
  now?: () => number
  /** EMA factor for the rate, 0–1 (default `0.2`). */
  smoothing?: number
  /** Extra tokens, merged over the built-ins. */
  tokens?: Record<string, TokenResolver>
  /** Text for `:suffix`. */
  suffix?: string
  /** Called after every successful render. */
  onRender?: (line: string, snapshot: ProgressSnapshot) => void
  /** Called once when the bar reaches 100%. */
  onComplete?: (snapshot: ProgressSnapshot) => void
}

const DEFAULT_FORMAT = ':bar :percent :current/:total :eta'

export interface ProgressMetrics {
  ticks: number
  updates: number
  renders: number
  completions: number
}

export class ProgressBar {
  total: number
  current = 0
  readonly width: number
  format: string
  suffix: string
  private readonly completeChar: string
  private readonly incompleteChar: string
  private readonly headChar: string
  private readonly now: () => number
  private readonly smoothing: number
  private readonly startedAt: number
  private lastTickAt: number
  rate = 0
  private completedEmitted = false
  private readonly options: ProgressOptions
  readonly metrics: ProgressMetrics = { ticks: 0, updates: 0, renders: 0, completions: 0 }

  constructor(options: ProgressOptions = {}) {
    this.options = options
    this.total = Math.max(0, options.total ?? 100)
    this.width = Math.max(1, options.width ?? 40)
    this.format = options.format ?? DEFAULT_FORMAT
    this.suffix = options.suffix ?? ''
    this.completeChar = options.complete ?? '█'
    this.incompleteChar = options.incomplete ?? '░'
    this.headChar = options.head ?? ''
    this.now = options.now ?? Date.now
    this.smoothing = Math.min(1, Math.max(0, options.smoothing ?? 0.2))
    this.startedAt = this.now()
    this.lastTickAt = this.startedAt
  }

  get percent(): number {
    return this.total === 0 ? 1 : Math.min(1, this.current / this.total)
  }

  get complete(): boolean {
    return this.current >= this.total
  }

  get isComplete(): boolean {
    return this.complete
  }

  get elapsed(): number {
    return Math.max(0, this.now() - this.startedAt)
  }

  /** Current throughput in units per millisecond. */
  get currentRate(): number {
    return this.rate
  }

  get eta(): number {
    if (this.rate <= 0) return Number.POSITIVE_INFINITY
    return Math.max(0, (this.total - this.current) / this.rate)
  }

  update(value: number): this {
    const next = Math.min(this.total, Math.max(0, value))
    const delta = next - this.current
    const timestamp = this.now()
    const elapsed = timestamp - this.lastTickAt
    if (delta > 0 && elapsed > 0) {
      const instantaneous = delta / elapsed
      this.rate = this.rate === 0 ? instantaneous : this.rate * (1 - this.smoothing) + instantaneous * this.smoothing
    }
    this.lastTickAt = timestamp
    this.current = next
    this.metrics.updates++
    if (this.complete && !this.completedEmitted) {
      this.completedEmitted = true
      this.metrics.completions++
      this.options.onComplete?.(this.snapshot())
    }
    return this
  }

  tick(delta = 1): this {
    this.metrics.ticks++
    return this.update(this.current + delta)
  }

  reset(): this {
    this.current = 0
    this.rate = 0
    this.completedEmitted = false
    this.lastTickAt = this.now()
    return this
  }

  snapshot(): ProgressSnapshot {
    return {
      current: this.current,
      total: this.total,
      percent: this.percent,
      elapsed: this.elapsed,
      rate: this.rate,
      eta: this.eta,
      complete: this.complete,
      width: this.width,
    }
  }

  private renderBar(percent: number, width: number): string {
    const filled = Math.round(percent * width)
    const head = filled > 0 && filled < width && this.headChar ? this.headChar : ''
    const body = this.completeChar.repeat(Math.max(0, filled - head.length))
    const empty = this.incompleteChar.repeat(Math.max(0, width - filled))
    return body + head + empty
  }

  private resolveToken(name: string, snapshot: ProgressSnapshot): string {
    const custom = this.options.tokens?.[name]
    if (custom) return custom(snapshot, this)
    switch (name) {
      case 'bar':
        return this.renderBar(snapshot.percent, snapshot.width)
      case 'percent':
        return `${Math.floor(snapshot.percent * 100)}%`.padStart(4)
      case 'current':
        return String(snapshot.current)
      case 'total':
        return String(snapshot.total)
      case 'elapsed':
        return formatClock(snapshot.elapsed)
      case 'eta':
        return Number.isFinite(snapshot.eta) ? formatClock(snapshot.eta) : '--:--'
      case 'rate':
        return snapshot.rate > 0 ? `${humanize(Math.round(1 / snapshot.rate))}/item` : '--'
      case 'suffix':
        return this.suffix
      case 'spinner':
        return ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'][Math.floor(snapshot.elapsed / 80) % 10]!
      default:
        return `:${name}`
    }
  }

  /** Render the current state without writing anything. */
  render(): string {
    const snapshot = this.snapshot()
    const line = this.format.replace(/:([a-zA-Z]+)/g, (match, name: string) => this.resolveToken(name, snapshot))
    this.metrics.renders++
    this.options.onRender?.(line, snapshot)
    return line
  }

  toString(): string {
    return this.render()
  }
}

export interface StreamProgressOptions extends ProgressOptions {
  stream?: ProgressStream
  /** Minimum interval between writes in ms (default `100`). */
  throttle?: number
  /** Clear the line before each write (default: `stream.isTTY`). */
  clear?: boolean
}

/** A progress bar that owns a stream and throttles writes. */
export class StreamProgress {
  readonly bar: ProgressBar
  private readonly stream: ProgressStream
  private readonly throttle: number
  private readonly clear: boolean
  private lastWrite = 0
  private lastLine = ''
  private finished = false
  readonly metrics = { writes: 0, skipped: 0, bytes: 0 }

  constructor(options: StreamProgressOptions = {}) {
    this.bar = new ProgressBar(options)
    this.stream = options.stream ?? { write: (chunk: string) => void process.stderr.write(chunk), isTTY: false }
    this.throttle = options.throttle ?? 100
    this.clear = options.clear ?? Boolean(this.stream.isTTY)
  }

  tick(delta = 1): this {
    this.bar.tick(delta)
    this.flush()
    return this
  }

  update(value: number): this {
    this.bar.update(value)
    this.flush()
    return this
  }

  /** Write immediately, bypassing the throttle. */
  flush(force = false): this {
    const now = Date.now()
    if (!force && now - this.lastWrite < this.throttle) {
      this.metrics.skipped++
      return this
    }
    const line = this.bar.render()
    const output = this.clear && this.lastLine !== '' ? `\r\u001B[2K${line}` : `\r${line}`
    this.stream.write(output)
    this.metrics.writes++
    this.metrics.bytes += output.length
    this.lastWrite = now
    this.lastLine = line
    return this
  }

  done(): this {
    if (this.finished) return this
    this.finished = true
    this.flush(true)
    this.stream.write('\n')
    return this
  }
}

export interface MultiBarOptions extends ProgressOptions {
  /** Stream used by `render()`/`done()` when provided. */
  stream?: ProgressStream
}

/** Several bars rendered as a block, with aggregate progress. */
export class MultiBar {
  readonly bars: ProgressBar[] = []
  private readonly defaults: MultiBarOptions

  constructor(options: MultiBarOptions = {}) {
    this.defaults = options
  }

  add(options: ProgressOptions = {}): ProgressBar {
    const bar = new ProgressBar({ ...this.defaults, ...options })
    this.bars.push(bar)
    return bar
  }

  overall(): ProgressSnapshot {
    const total = this.bars.reduce((sum, bar) => sum + bar.total, 0)
    const current = this.bars.reduce((sum, bar) => sum + bar.current, 0)
    const elapsed = Math.max(0, ...this.bars.map((bar) => bar.elapsed))
    const rate = this.bars.reduce((sum, bar) => sum + bar.rate, 0)
    return {
      current,
      total,
      percent: total === 0 ? 1 : current / total,
      elapsed,
      rate,
      eta: rate > 0 ? Math.max(0, (total - current) / rate) : Number.POSITIVE_INFINITY,
      complete: this.bars.every((bar) => bar.complete),
      width: this.defaults.width ?? 40,
    }
  }

  render(): string {
    return this.bars.map((bar) => bar.render()).join('\n')
  }

  done(): void {
    this.bars.forEach((bar) => bar.update(bar.total))
  }
}

export function createProgress(options: ProgressOptions = {}): ProgressBar {
  return new ProgressBar(options)
}

export function createStreamProgress(options: StreamProgressOptions = {}): StreamProgress {
  return new StreamProgress(options)
}
