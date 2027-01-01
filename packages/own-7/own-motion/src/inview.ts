// Copyright (c) 2027 onelpawarai. All rights reserved.

export interface IntersectionEntry {
  isIntersecting: boolean
  intersectionRatio: number
  time?: number
}

export interface ObserverPort {
  observe(listener: (entry: IntersectionEntry) => void): () => void
}

export interface InViewOptions {
  once?: boolean
  /** Required intersection ratio before reporting `true` (0–1). */
  amount?: number
  initial?: boolean
}

export interface InViewHandle {
  readonly inView: boolean
  start(): void
  stop(): void
  onChange(listener: (inView: boolean) => void): () => void
}

/** Headless in-view controller driven by an injected intersection observer port. */
export function createInView(port: ObserverPort, options: InViewOptions = {}): InViewHandle {
  let inView = options.initial ?? false
  let unsubscribe: (() => void) | null = null
  const listeners = new Set<(inView: boolean) => void>()
  const amount = options.amount ?? 0

  const set = (next: boolean): void => {
    if (inView === next) return
    inView = next
    for (const listener of [...listeners]) listener(next)
  }

  return {
    get inView() {
      return inView
    },
    start() {
      if (unsubscribe) return
      unsubscribe = port.observe((entry) => {
        const visible = entry.isIntersecting && entry.intersectionRatio >= amount
        set(visible)
        if (visible && options.once) {
          unsubscribe?.()
          unsubscribe = null
        }
      })
    },
    stop() {
      unsubscribe?.()
      unsubscribe = null
    },
    onChange(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export interface ScrollDirectionState {
  direction: "up" | "down"
  y: number
}

/** Tracks scroll direction with hysteresis to avoid jitter around a threshold. */
export class ScrollDirectionTracker {
  private lastY = 0
  private direction: "up" | "down" = "down"
  private readonly threshold: number

  constructor(threshold = 4) {
    this.threshold = threshold
  }

  update(y: number): ScrollDirectionState {
    const delta = y - this.lastY
    if (Math.abs(delta) >= this.threshold) {
      this.direction = delta > 0 ? "down" : "up"
      this.lastY = y
    }
    return { direction: this.direction, y }
  }

  get state(): ScrollDirectionState {
    return { direction: this.direction, y: this.lastY }
  }
}
