// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Window geometry persistence.
 *
 * Replaces `electron-window-state`: stores bounds, maximised/fullscreen flags and
 * the owning display, re-validates against the currently connected displays and
 * debounces writes so dragging a window does not hammer the disk.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

export interface DisplayLike {
  id: number
  bounds: Bounds
  workArea: Bounds
  scaleFactor?: number
}

export interface WindowStateData extends Bounds {
  isMaximized: boolean
  isFullScreen: boolean
  displayId?: number
}

export interface WindowLike {
  getBounds(): Bounds
  setBounds(bounds: Bounds): void
  isMaximized(): boolean
  isFullScreen(): boolean
  maximize?(): void
  setFullScreen?(value: boolean): void
  on(event: string, listener: () => void): unknown
  removeListener?(event: string, listener: () => void): unknown
}

export interface WindowStateOptions {
  /** File used to persist state. */
  file?: string
  defaultWidth?: number
  defaultHeight?: number
  /** Restore maximised state (default true). */
  maximize?: boolean
  /** Restore fullscreen state (default false). */
  fullscreen?: boolean
  /** Minimum width/height kept when clamping to a display. */
  minWidth?: number
  minHeight?: number
  /** Debounce window in ms for save operations (default 250). */
  debounceMs?: number
  /** Displays to validate against (defaults to a single 1920x1080 display). */
  displays?: () => DisplayLike[]
  /** Injectable timer used for debouncing. */
  setTimeout?: (handler: () => void, ms: number) => unknown
  clearTimeout?: (handle: unknown) => void
}

const FALLBACK_DISPLAY: DisplayLike = {
  id: 1,
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1080 },
}

export class WindowStateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WindowStateError'
  }
}

/** True when at least 100x100 of the window is visible on the display work area. */
export function isVisibleOn(bounds: Bounds, display: DisplayLike): boolean {
  const area = display.workArea
  const overlapWidth = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
  const overlapHeight = Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y)
  return overlapWidth >= 100 && overlapHeight >= 100
}

export function nearestDisplay(bounds: Bounds, displays: readonly DisplayLike[]): DisplayLike {
  const centerX = bounds.x + bounds.width / 2
  const centerY = bounds.y + bounds.height / 2
  let best = displays[0] ?? FALLBACK_DISPLAY
  let bestDistance = Number.POSITIVE_INFINITY
  for (const display of displays) {
    const dx = centerX - (display.bounds.x + display.bounds.width / 2)
    const dy = centerY - (display.bounds.y + display.bounds.height / 2)
    const distance = dx * dx + dy * dy
    if (distance < bestDistance) {
      bestDistance = distance
      best = display
    }
  }
  return best
}

/** Clamp a bounds object into a display work area. */
export function clampToDisplay(bounds: Bounds, display: DisplayLike, minWidth = 400, minHeight = 300): Bounds {
  const area = display.workArea
  const width = Math.max(minWidth, Math.min(bounds.width, area.width))
  const height = Math.max(minHeight, Math.min(bounds.height, area.height))
  const x = Math.max(area.x, Math.min(bounds.x, area.x + area.width - width))
  const y = Math.max(area.y, Math.min(bounds.y, area.y + area.height - height))
  return { x, y, width, height }
}

export class WindowStateKeeper {
  state: WindowStateData
  readonly metrics = { saves: 0, restores: 0, clamps: 0, debounced: 0 }
  private window?: WindowLike
  private readonly listeners = new Map<string, () => void>()
  private timer: unknown
  private readonly options: WindowStateOptions & {
    defaultWidth: number
    defaultHeight: number
    minWidth: number
    minHeight: number
    debounceMs: number
  }

  constructor(options: WindowStateOptions = {}) {
    this.options = {
      defaultWidth: 1024,
      defaultHeight: 768,
      minWidth: 400,
      minHeight: 300,
      debounceMs: 250,
      ...options,
    }
    this.state = this.load()
  }

  get file(): string | undefined {
    return this.options.file
  }

  private load(): WindowStateData {
    const fallback: WindowStateData = {
      x: 0,
      y: 0,
      width: this.options.defaultWidth,
      height: this.options.defaultHeight,
      isMaximized: false,
      isFullScreen: false,
    }
    if (!this.options.file || !existsSync(this.options.file)) return fallback
    try {
      const parsed = JSON.parse(readFileSync(this.options.file, 'utf8')) as Partial<WindowStateData>
      const candidate: WindowStateData = {
        x: Number(parsed.x ?? fallback.x),
        y: Number(parsed.y ?? fallback.y),
        width: Number(parsed.width ?? fallback.width),
        height: Number(parsed.height ?? fallback.height),
        isMaximized: this.options.maximize !== false && parsed.isMaximized === true,
        isFullScreen: this.options.fullscreen === true && parsed.isFullScreen === true,
        displayId: typeof parsed.displayId === 'number' ? parsed.displayId : undefined,
      }
      this.metrics.restores++
      return this.validate(candidate)
    } catch {
      return fallback
    }
  }

  /** Clamp stored bounds to a connected display. */
  validate(state: WindowStateData, displays?: readonly DisplayLike[]): WindowStateData {
    const available = displays ?? this.options.displays?.() ?? [FALLBACK_DISPLAY]
    if (available.length === 0) return state
    const known = available.find((display) => display.id === state.displayId)
    const target = known ?? nearestDisplay(state, available)
    if (known && isVisibleOn(state, known)) return state
    this.metrics.clamps++
    return {
      ...state,
      ...clampToDisplay(state, target, this.options.minWidth, this.options.minHeight),
      displayId: target.id,
    }
  }

  /** Attach to a window and start persisting changes. */
  track(window: WindowLike): this {
    this.unmanage()
    this.window = window
    window.setBounds({ x: this.state.x, y: this.state.y, width: this.state.width, height: this.state.height })
    if (this.state.isMaximized) window.maximize?.()
    if (this.state.isFullScreen) window.setFullScreen?.(true)
    const onGeometry = () => this.schedule()
    const onClose = () => this.save(true)
    this.listeners.set('resize', onGeometry)
    this.listeners.set('move', onGeometry)
    this.listeners.set('maximize', onGeometry)
    this.listeners.set('unmaximize', onGeometry)
    this.listeners.set('enter-full-screen', onGeometry)
    this.listeners.set('leave-full-screen', onGeometry)
    this.listeners.set('close', onClose)
    for (const [event, listener] of this.listeners) window.on(event, listener)
    return this
  }

  unmanage(): void {
    if (this.window) {
      for (const [event, listener] of this.listeners) this.window.removeListener?.(event, listener)
    }
    this.listeners.clear()
    this.window = undefined
  }

  /** Debounced save, coalescing rapid geometry events. */
  schedule(): void {
    this.metrics.debounced++
    const timer = this.options.setTimeout ?? ((handler, ms) => setTimeout(handler, ms))
    const clear = this.options.clearTimeout ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
    if (this.timer !== undefined) clear(this.timer)
    this.timer = timer(() => {
      this.timer = undefined
      this.save()
    }, this.options.debounceMs)
  }

  /** Capture the current window geometry into `state`. */
  capture(): WindowStateData {
    if (!this.window) return this.state
    const bounds = this.window.getBounds()
    this.state = {
      ...bounds,
      isMaximized: this.window.isMaximized(),
      isFullScreen: this.window.isFullScreen(),
      displayId: this.state.displayId,
    }
    return this.state
  }

  save(_flush = false): WindowStateData {
    if (this.window) this.capture()
    if (this.options.file) {
      mkdirSync(dirname(this.options.file), { recursive: true })
      writeFileSync(this.options.file, JSON.stringify(this.state, null, 2))
      this.metrics.saves++
    }
    return this.state
  }

  /** Re-validate after a display change (monitor unplugged, resolution change). */
  revalidate(displays?: readonly DisplayLike[]): WindowStateData {
    this.state = this.validate(this.state, displays)
    if (this.window) {
      const { width, height } = this.state
      this.window.setBounds({ x: this.state.x, y: this.state.y, width, height })
    }
    return this.state
  }
}

export function createWindowState(options: WindowStateOptions = {}): WindowStateKeeper {
  return new WindowStateKeeper(options)
}
