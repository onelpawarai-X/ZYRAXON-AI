// Copyright (c) 2027 onelpawarai. All rights reserved.

import { BatchNotifier, deepEqual } from "@zyraxon-ai/own-motion-utils"

export interface EventPort {
  addEventListener(type: string, listener: () => void): void
  removeEventListener?(type: string, listener: () => void): void
}

export interface DocumentPort extends EventPort {
  visibilityState?: string
}

/** Tracks window focus/visibility so queries can refetch when the user returns. */
export class FocusManager {
  private focused = true
  private listeners = new Set<(focused: boolean) => void>()

  constructor(private readonly port?: DocumentPort) {
    if (port) {
      port.addEventListener("visibilitychange", this.handleVisibility)
      port.addEventListener("focus", () => this.setFocused(true))
      port.addEventListener("blur", () => this.setFocused(false))
    }
  }

  private handleVisibility = (): void => {
    const state = this.port?.visibilityState
    if (state) this.setFocused(state === "visible")
  }

  isFocused(): boolean {
    return this.focused
  }

  setFocused(focused: boolean): void {
    if (this.focused === focused) return
    this.focused = focused
    for (const listener of [...this.listeners]) listener(focused)
  }

  subscribe(listener: (focused: boolean) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

export interface NetworkPort {
  onOnline(listener: () => void): void
  onOffline(listener: () => void): void
}

/** Tracks connectivity; queries pause when offline and resume on reconnect. */
export class OnlineManager {
  private online = true
  private listeners = new Set<(online: boolean) => void>()

  constructor(port?: NetworkPort) {
    port?.onOnline(() => this.setOnline(true))
    port?.onOffline(() => this.setOnline(false))
  }

  isOnline(): boolean {
    return this.online
  }

  setOnline(online: boolean): void {
    if (this.online === online) return
    this.online = online
    for (const listener of [...this.listeners]) listener(online)
  }

  subscribe(listener: (online: boolean) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}

export interface AtomOptions<T> {
  equals?: (a: T, b: T) => boolean
  notifyManager?: BatchNotifier
}

export interface Atom<T> {
  get(): T
  set(value: T | ((previous: T) => T)): void
  subscribe(listener: (value: T) => void): () => void
  readonly listenerCount: number
}

/** Minimal reactive atom; adapters can bridge it into Solid, React or plain callbacks. */
export function createAtom<T>(initial: T, options: AtomOptions<T> = {}): Atom<T> {
  let value = initial
  const equals = options.equals ?? Object.is
  const listeners = new Set<(value: T) => void>()
  const notify = options.notifyManager

  const flush = (): void => {
    for (const listener of [...listeners]) listener(value)
  }

  return {
    get: () => value,
    set(next) {
      const resolved = typeof next === "function" ? (next as (previous: T) => T)(value) : next
      if (equals(resolved, value)) return
      value = resolved
      if (notify) notify.batch(flush)
      else flush()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    get listenerCount() {
      return listeners.size
    },
  }
}

export interface DerivedAtom<T> extends Pick<Atom<T>, "get" | "subscribe"> {}

/** Derived atom that recomputes lazily and only notifies on changed values. */
export function deriveAtom<T>(
  sources: ReadonlyArray<Atom<any>>,
  compute: () => T,
  equals: (a: T, b: T) => boolean = deepEqual,
): DerivedAtom<T> {
  let cached = compute()
  const listeners = new Set<(value: T) => void>()
  let unsubscribers: Array<() => void> = []

  const recompute = (): void => {
    const next = compute()
    if (equals(cached, next)) return
    cached = next
    for (const listener of [...listeners]) listener(cached)
  }

  const attach = (): void => {
    if (unsubscribers.length > 0) return
    unsubscribers = sources.map((source) => source.subscribe(recompute))
  }

  return {
    get: () => cached,
    subscribe(listener) {
      listeners.add(listener)
      attach()
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          for (const unsubscribe of unsubscribers) unsubscribe()
          unsubscribers = []
        }
      }
    },
  }
}

export interface NotifyStats {
  batches: number
  notifications: number
}

/** BatchNotifier with counters, handy for devtools and perf assertions. */
export class ObservableBatchNotifier extends BatchNotifier {
  private stats: NotifyStats = { batches: 0, notifications: 0 }

  override batch<T>(fn: () => T): T {
    this.stats.batches += 1
    return super.batch(fn)
  }

  override notify(callback: () => void): void {
    this.stats.notifications += 1
    super.notify(callback)
  }

  getStats(): NotifyStats {
    return { ...this.stats }
  }

  resetStats(): void {
    this.stats = { batches: 0, notifications: 0 }
  }
}
