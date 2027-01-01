// Copyright (c) 2027 onelpawarai. All rights reserved.

import { Virtualizer, type VirtualizerOptions, type VirtualizerSnapshot } from "./virtualizer.ts"

export interface ScrollHost {
  getScrollOffset(): number
  getViewportSize(): number
  scrollTo(offset: number): void
  subscribeScroll(listener: (offset: number) => void): () => void
  subscribeResize(listener: (size: number) => void): () => void
}

export interface ResizeObserverPort {
  observe(target: unknown, listener: (size: { width: number; height: number }) => void): () => void
}

export interface ElementRectPort {
  getBoundingClientRect(): { top: number; left: number; width: number; height: number }
}

export interface VirtualizerAdapter {
  readonly virtualizer: Virtualizer
  start(): void
  stop(): void
  measure(index: number, size: number): number
  getSnapshot(): VirtualizerSnapshot
  subscribe(listener: (snapshot: VirtualizerSnapshot) => void): () => void
}

/** Binds a virtualizer to a scroll host and keeps offsets/sizes in sync. */
export function createVirtualizerAdapter(host: ScrollHost, options: VirtualizerOptions): VirtualizerAdapter {
  const virtualizer = new Virtualizer({ ...options, viewportSize: options.viewportSize ?? host.getViewportSize() })
  let teardown: Array<() => void> = []
  let running = false

  // Scroll handlers fire at most once per frame in browsers; syncing inline keeps
  // server-side and test environments deterministic and avoids an extra rAF hop.
  const sync = (): void => {
    virtualizer.setViewportSize(host.getViewportSize())
    virtualizer.setScrollOffset(host.getScrollOffset())
  }

  const offAdjustment = virtualizer.onScrollAdjustment((_delta, nextOffset) => {
    host.scrollTo(nextOffset)
  })

  return {
    virtualizer,
    start() {
      if (running) return
      running = true
      teardown.push(host.subscribeScroll(sync))
      teardown.push(host.subscribeResize(sync))
      sync()
    },
    stop() {
      if (!running) return
      running = false
      for (const dispose of teardown) dispose()
      teardown = []
      offAdjustment()
    },
    measure(index, size) {
      return virtualizer.measureItem(index, size)
    },
    getSnapshot: () => virtualizer.getSnapshot(),
    subscribe: (listener) => virtualizer.subscribe(listener),
  }
}

/** Resize observer helper that reports content-box sizes through a port. */
export function createResizeObserverPort(
  observerFactory: (
    callback: (entries: Array<{ target: unknown; contentRect: { width: number; height: number } }>) => void,
  ) => {
    observe(target: unknown): void
    disconnect(): void
  },
): ResizeObserverPort {
  return {
    observe(target, listener) {
      const observer = observerFactory((entries) => {
        for (const entry of entries) listener({ width: entry.contentRect.width, height: entry.contentRect.height })
      })
      observer.observe(target)
      return () => observer.disconnect()
    },
  }
}

export interface WindowLike {
  scrollY: number
  innerHeight: number
  addEventListener(type: string, listener: () => void, options?: { passive?: boolean }): void
  removeEventListener(type: string, listener: () => void): void
  scrollTo(options: { top: number }): void
  requestAnimationFrame?(callback: () => void): number
}

/** Window-backed scroll host; only construct this in a browser. */
export function createWindowScrollHost(win: WindowLike): ScrollHost {
  return {
    getScrollOffset: () => win.scrollY,
    getViewportSize: () => win.innerHeight,
    scrollTo: (offset) => win.scrollTo({ top: offset }),
    subscribeScroll(listener) {
      const handler = (): void => listener(win.scrollY)
      win.addEventListener("scroll", handler, { passive: true })
      return () => win.removeEventListener("scroll", handler)
    },
    subscribeResize(listener) {
      const handler = (): void => listener(win.innerHeight)
      win.addEventListener("resize", handler, { passive: true })
      return () => win.removeEventListener("resize", handler)
    },
  }
}

export interface ScrollElementLike {
  scrollTop: number
  clientHeight: number
  scrollTo?(options: { top: number }): void
  addEventListener(type: string, listener: () => void, options?: { passive?: boolean }): void
  removeEventListener(type: string, listener: () => void): void
}

/** Element-backed scroll host for nested scroll containers. */
export function createElementScrollHost(element: ScrollElementLike): ScrollHost {
  return {
    getScrollOffset: () => element.scrollTop,
    getViewportSize: () => element.clientHeight,
    scrollTo: (offset) => {
      if (element.scrollTo) element.scrollTo({ top: offset })
      else element.scrollTop = offset
    },
    subscribeScroll(listener) {
      const handler = (): void => listener(element.scrollTop)
      element.addEventListener("scroll", handler, { passive: true })
      return () => element.removeEventListener("scroll", handler)
    },
    subscribeResize(listener) {
      const handler = (): void => listener(element.clientHeight)
      element.addEventListener("resize", handler, { passive: true })
      return () => element.removeEventListener("resize", handler)
    },
  }
}

/** Returns an inert host during SSR so components can render a first paint. */
export function createStaticScrollHost(options: { offset?: number; viewport?: number } = {}): ScrollHost {
  const offset = options.offset ?? 0
  const viewport = options.viewport ?? 600
  return {
    getScrollOffset: () => offset,
    getViewportSize: () => viewport,
    scrollTo: () => undefined,
    subscribeScroll: () => () => undefined,
    subscribeResize: () => () => undefined,
  }
}

export function isBrowserEnvironment(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined"
}
