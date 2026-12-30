// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface Size {
  width: number
  height: number
}

export interface CellSize {
  width: number
  height: number
}

export interface Padding {
  top?: number
  right?: number
  bottom?: number
  left?: number
}

export interface FitDimensions {
  cols: number
  rows: number
}

export interface ProposeOptions {
  container: Size
  cell: CellSize
  padding?: Padding | number
  scrollbarWidth?: number
  minCols?: number
  minRows?: number
  maxCols?: number
  maxRows?: number
}

export function normalizePadding(padding: Padding | number = 0): Required<Padding> {
  if (typeof padding === "number") return { top: padding, right: padding, bottom: padding, left: padding }
  return { top: padding.top ?? 0, right: padding.right ?? 0, bottom: padding.bottom ?? 0, left: padding.left ?? 0 }
}

/**
 * Computes the grid size that fits a container. Uses floor division so a partially
 * visible cell never overflows the container.
 */
export function proposeDimensions(options: ProposeOptions): FitDimensions {
  const padding = normalizePadding(options.padding)
  const availableWidth = Math.max(
    0,
    options.container.width - padding.left - padding.right - (options.scrollbarWidth ?? 0),
  )
  const availableHeight = Math.max(0, options.container.height - padding.top - padding.bottom)
  const cellWidth = options.cell.width > 0 ? options.cell.width : 1
  const cellHeight = options.cell.height > 0 ? options.cell.height : 1
  const cols = Math.floor(availableWidth / cellWidth)
  const rows = Math.floor(availableHeight / cellHeight)
  return {
    cols: clamp(cols, options.minCols ?? 2, options.maxCols ?? Number.POSITIVE_INFINITY),
    rows: clamp(rows, options.minRows ?? 1, options.maxRows ?? Number.POSITIVE_INFINITY),
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export interface TextMeasurePort {
  measureText(text: string, font: string): { width: number; height?: number }
}

export interface MeasureCellOptions {
  font?: string
  sample?: string
  fallback?: CellSize
  lineHeightRatio?: number
}

const DEFAULT_FONT = '13px "JetBrains Mono", monospace'
const DEFAULT_SAMPLE = "W"

/** Measures a monospace cell using the host text metrics, falling back to estimates. */
export function measureCell(port: TextMeasurePort | null | undefined, options: MeasureCellOptions = {}): CellSize {
  const font = options.font ?? DEFAULT_FONT
  const sample = options.sample ?? DEFAULT_SAMPLE
  if (port) {
    try {
      const metrics = port.measureText(sample, font)
      if (metrics.width > 0) {
        const fontSize = parseFontSize(font)
        const height = metrics.height ?? Math.round(fontSize * (options.lineHeightRatio ?? 1.4))
        return { width: round(metrics.width), height: Math.round(height) }
      }
    } catch {
      // fall through to estimate
    }
  }
  return (
    options.fallback ??
    estimateCellFromFont({ fontSize: parseFontSize(font), lineHeightRatio: options.lineHeightRatio })
  )
}

export interface EstimateOptions {
  fontSize?: number
  fontFamily?: string
  lineHeightRatio?: number
  charWidthRatio?: number
}

/** Rough cell estimate: monospace glyphs are ~0.6em wide. */
export function estimateCellFromFont(options: EstimateOptions = {}): CellSize {
  const fontSize = options.fontSize ?? 13
  return {
    width: round(fontSize * (options.charWidthRatio ?? 0.6)),
    height: Math.round(fontSize * (options.lineHeightRatio ?? 1.4)),
  }
}

function parseFontSize(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font)
  return match ? Number(match[1]) : 13
}

function round(value: number): number {
  return Math.round(value * 100) / 100
}

export interface ScrollbarPort {
  offsetWidth: number
  clientWidth: number
}

export function computeScrollbarWidth(port: ScrollbarPort | null | undefined, fallback = 0): number {
  if (!port) return fallback
  const width = port.offsetWidth - port.clientWidth
  return width > 0 ? width : fallback
}

export interface FitPort {
  getContainerSize(): Size
  getCellSize(): CellSize
  resize(cols: number, rows: number): void
}

export interface ObserverPort {
  observe(callback: () => void): void
  disconnect(): void
}

export interface FitAddonOptions {
  minCols?: number
  minRows?: number
  maxCols?: number
  maxRows?: number
  padding?: Padding | number
  scrollbarWidth?: number
  debounceMs?: number
  /** Only resize when the proposed grid differs. */
  onlyWhenChanged?: boolean
}

export interface FitResult extends FitDimensions {
  changed: boolean
  previous: FitDimensions | null
}

/** Terminal fit addon: proposes and applies grid sizes for a container. */
export class FitAddon {
  private port: FitPort | null = null
  private options: Required<Omit<FitAddonOptions, "padding">> & { padding: Padding | number }
  private previous: FitDimensions | null = null
  private observer: ObserverPort | null = null
  private pending: ReturnType<typeof setTimeout> | null = null

  constructor(options: FitAddonOptions = {}) {
    this.options = {
      minCols: options.minCols ?? 2,
      minRows: options.minRows ?? 1,
      maxCols: options.maxCols ?? Number.POSITIVE_INFINITY,
      maxRows: options.maxRows ?? Number.POSITIVE_INFINITY,
      padding: options.padding ?? 0,
      scrollbarWidth: options.scrollbarWidth ?? 0,
      debounceMs: options.debounceMs ?? 50,
      onlyWhenChanged: options.onlyWhenChanged ?? true,
    }
  }

  attach(port: FitPort): void {
    this.port = port
  }

  detach(): void {
    this.port = null
  }

  get lastDimensions(): FitDimensions | null {
    return this.previous
  }

  propose(): FitDimensions | null {
    if (!this.port) return null
    return proposeDimensions({
      container: this.port.getContainerSize(),
      cell: this.port.getCellSize(),
      padding: this.options.padding,
      scrollbarWidth: this.options.scrollbarWidth,
      minCols: this.options.minCols,
      minRows: this.options.minRows,
      maxCols: this.options.maxCols,
      maxRows: this.options.maxRows,
    })
  }

  fit(): FitResult {
    const proposal = this.propose()
    if (!proposal) throw new Error("FitAddon is not attached to a terminal")
    const changed = !this.previous || this.previous.cols !== proposal.cols || this.previous.rows !== proposal.rows
    if (changed || !this.options.onlyWhenChanged) this.port!.resize(proposal.cols, proposal.rows)
    const result: FitResult = { ...proposal, changed, previous: this.previous }
    this.previous = proposal
    return result
  }

  /** Debounced fit, coalescing bursts of resize events. */
  scheduleFit(): void {
    if (this.pending !== null) clearTimeout(this.pending)
    this.pending = setTimeout(() => {
      this.pending = null
      this.fit()
    }, this.options.debounceMs)
  }

  observe(observer: ObserverPort): void {
    this.disconnect()
    this.observer = observer
    observer.observe(() => this.scheduleFit())
  }

  disconnect(): void {
    if (this.pending !== null) {
      clearTimeout(this.pending)
      this.pending = null
    }
    this.observer?.disconnect()
    this.observer = null
  }

  dispose(): void {
    this.disconnect()
    this.port = null
    this.previous = null
  }
}

export function createFitAddon(options?: FitAddonOptions): FitAddon {
  return new FitAddon(options)
}

/** Creates a debounced function with cancel and flush helpers. */
export function debounce<T extends (...args: any[]) => void>(fn: T, wait = 50): T & { cancel(): void; flush(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastArgs: Parameters<T> | null = null
  const wrapped = ((...args: Parameters<T>) => {
    lastArgs = args
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      if (lastArgs) fn(...lastArgs)
      lastArgs = null
    }, wait)
  }) as T & { cancel(): void; flush(): void }
  wrapped.cancel = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    lastArgs = null
  }
  wrapped.flush = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    if (lastArgs) fn(...lastArgs)
    lastArgs = null
  }
  return wrapped
}
