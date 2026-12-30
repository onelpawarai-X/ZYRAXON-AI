// Copyright (c) 2026 onelpawarai. All rights reserved.

export type EventMap = Record<string, unknown[]>
export type Listener<T extends unknown[]> = (...args: T) => void

interface Entry {
  listener: Listener<unknown[]>
  once: boolean
}

/**
 * Minimal typed emitter. Listener failures are surfaced to `onListenerError`
 * instead of aborting the emit loop, because a throwing telemetry hook must
 * never take down protocol dispatch.
 */
export class Emitter<Events extends EventMap> {
  #listeners = new Map<keyof Events, Entry[]>()
  onListenerError: (error: unknown, event: keyof Events) => void = () => {}

  on<K extends keyof Events>(event: K, listener: Listener<Events[K]>): () => void {
    const list = this.#listeners.get(event) ?? []
    list.push({ listener: listener as unknown as Listener<unknown[]>, once: false })
    this.#listeners.set(event, list)
    return () => this.off(event, listener)
  }

  once<K extends keyof Events>(event: K, listener: Listener<Events[K]>): () => void {
    const list = this.#listeners.get(event) ?? []
    list.push({ listener: listener as unknown as Listener<unknown[]>, once: true })
    this.#listeners.set(event, list)
    return () => this.off(event, listener)
  }

  off<K extends keyof Events>(event: K, listener: Listener<Events[K]>): void {
    const list = this.#listeners.get(event)
    if (!list) return
    const index = list.findIndex((entry) => (entry.listener as unknown) === listener)
    if (index >= 0) list.splice(index, 1)
    if (list.length === 0) this.#listeners.delete(event)
  }

  emit<K extends keyof Events>(event: K, ...args: Events[K]): void {
    const list = this.#listeners.get(event)
    if (!list) return
    for (const entry of [...list]) {
      if (entry.once) this.off(event, entry.listener as unknown as Listener<Events[K]>)
      try {
        ;(entry.listener as unknown as Listener<Events[K]>)(...args)
      } catch (error) {
        this.onListenerError(error, event)
      }
    }
  }

  listenerCount(event: keyof Events): number {
    return this.#listeners.get(event)?.length ?? 0
  }

  removeAllListeners(): void {
    this.#listeners.clear()
  }

  /** Resolves with the first matching event, or rejects on timeout / abort. */
  waitFor<K extends keyof Events>(
    event: K,
    options: { predicate?: (...args: Events[K]) => boolean; timeoutMs?: number; signal?: AbortSignal } = {},
  ): Promise<Events[K]> {
    const { predicate, timeoutMs = 30_000, signal } = options
    return new Promise<Events[K]>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer)
        off()
        signal?.removeEventListener("abort", onAbort)
      }
      const onAbort = () => {
        cleanup()
        reject(new Error(`aborted while waiting for "${String(event)}"`))
      }
      const timer = setTimeout(() => {
        cleanup()
        reject(new Error(`timed out after ${timeoutMs}ms waiting for "${String(event)}"`))
      }, timeoutMs)
      const off = this.on(event, (...args: Events[K]) => {
        if (predicate && !predicate(...args)) return
        cleanup()
        resolve(args)
      })
      if (signal) {
        if (signal.aborted) return onAbort()
        signal.addEventListener("abort", onAbort, { once: true })
      }
    })
  }
}
