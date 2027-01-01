// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createSignal, getOwner, onCleanup, untrack, type Accessor } from '@zyraxon-ai/own-reactive'

export type EventMap = Record<string, unknown>

export interface BusEvent<K extends PropertyKey = PropertyKey, V = unknown> {
  type: K
  payload: V
  timestamp: number
  id: number
}

export type EventHandler<V> = (payload: V, event: BusEvent<PropertyKey, V>) => void

export interface EventBusOptions {
  /** Keep the last N events for replay/debugging (default 0 = disabled). */
  historyLimit?: number
  /** Isolate handler errors instead of rethrowing (default true). */
  isolateErrors?: boolean
  onError?: (error: unknown, event: BusEvent) => void
  /** Dispose the bus with the current owner. */
  disposeOnCleanup?: boolean
}

export interface EventBus<M extends EventMap> {
  emit<K extends keyof M & string>(type: K, payload: M[K]): void
  emitAsync<K extends keyof M & string>(type: K, payload: M[K]): Promise<void>
  on<K extends keyof M & string>(type: K, handler: EventHandler<M[K]>): () => void
  once<K extends keyof M & string>(type: K, handler: EventHandler<M[K]>): () => void
  onAny(handler: EventHandler<unknown>): () => void
  off<K extends keyof M & string>(type: K, handler: EventHandler<M[K]>): void
  clear(type?: keyof M & string): void
  history(type?: keyof M & string, limit?: number): BusEvent[]
  scope(prefix: string): EventBus<M>
  readonly size: number
  dispose(): void
}

interface Entry {
  handler: EventHandler<any>
  once: boolean
}

/**
 * Typed, owner-aware event bus. Handlers are copied before dispatch so
 * unsubscribing during an emit cannot corrupt the iteration.
 */
export function createEventBus<M extends EventMap = EventMap>(options?: EventBusOptions): EventBus<M> {
  const listeners = new Map<string, Set<Entry>>()
  const wildcards = new Set<Entry>()
  const buffer: BusEvent[] = []
  const historyLimit = options?.historyLimit ?? 0
  const isolate = options?.isolateErrors ?? true
  let nextId = 0
  let disposed = false

  const record = (event: BusEvent) => {
    if (historyLimit <= 0) return
    buffer.push(event)
    if (buffer.length > historyLimit) buffer.shift()
  }

  const dispatch = (event: BusEvent): void => {
    if (disposed) return
    record(event)
    const entries = listeners.get(String(event.type))
    if (entries) {
      for (const entry of [...entries]) {
        if (entry.once) entries.delete(entry)
        try {
          entry.handler(event.payload, event)
        } catch (error) {
          if (!isolate) throw error
          options?.onError?.(error, event)
        }
      }
    }
    for (const entry of [...wildcards]) {
      if (entry.once) wildcards.delete(entry)
      try {
        entry.handler(event.payload, event)
      } catch (error) {
        if (!isolate) throw error
        options?.onError?.(error, event)
      }
    }
  }

  const bus: EventBus<M> = {
    emit(type, payload) {
      if (disposed) return
      dispatch({ type, payload, timestamp: Date.now(), id: ++nextId })
    },
    async emitAsync(type, payload) {
      if (disposed) return
      const event: BusEvent = { type, payload, timestamp: Date.now(), id: ++nextId }
      const entries = listeners.get(String(type))
      const handlers = entries ? [...entries] : []
      record(event)
      for (const entry of handlers) {
        if (entry.once) entries!.delete(entry)
        await entry.handler(event.payload, event)
      }
      for (const entry of [...wildcards]) {
        await entry.handler(event.payload, event)
      }
    },
    on(type, handler) {
      const key = String(type)
      let set = listeners.get(key)
      if (!set) {
        set = new Set()
        listeners.set(key, set)
      }
      const entry: Entry = { handler: handler as EventHandler<any>, once: false }
      set.add(entry)
      return () => {
        set!.delete(entry)
      }
    },
    once(type, handler) {
      const key = String(type)
      let set = listeners.get(key)
      if (!set) {
        set = new Set()
        listeners.set(key, set)
      }
      const entry: Entry = { handler: handler as EventHandler<any>, once: true }
      set.add(entry)
      return () => {
        set!.delete(entry)
      }
    },
    onAny(handler) {
      const entry: Entry = { handler: handler as EventHandler<any>, once: false }
      wildcards.add(entry)
      return () => {
        wildcards.delete(entry)
      }
    },
    off(type, handler) {
      const set = listeners.get(String(type))
      if (!set) return
      for (const entry of [...set]) {
        if (entry.handler === handler) set.delete(entry)
      }
    },
    clear(type) {
      if (type === undefined) {
        listeners.clear()
        wildcards.clear()
        return
      }
      listeners.delete(String(type))
    },
    history(type, limit) {
      const filtered = type === undefined ? buffer : buffer.filter((event) => event.type === type)
      return limit === undefined ? [...filtered] : filtered.slice(-limit)
    },
    scope(prefix) {
      const forward = (suffix: string) => `${prefix}:${suffix}`
      return {
        emit: (type, payload) => bus.emit(forward(String(type)) as never, payload),
        emitAsync: (type, payload) => bus.emitAsync(forward(String(type)) as never, payload),
        on: (type, handler) => bus.on(forward(String(type)) as never, handler),
        once: (type, handler) => bus.once(forward(String(type)) as never, handler),
        onAny: (handler) => bus.onAny(handler),
        off: (type, handler) => bus.off(forward(String(type)) as never, handler),
        clear: (type) => bus.clear(type === undefined ? undefined : (forward(String(type)) as never)),
        history: (type, limit) =>
          bus.history(type === undefined ? undefined : (forward(String(type)) as never), limit),
        scope: (nested) => bus.scope(`${prefix}:${nested}`),
        get size() {
          return bus.size
        },
        dispose: () => bus.dispose(),
      } as EventBus<M>
    },
    get size() {
      let total = wildcards.size
      for (const set of listeners.values()) total += set.size
      return total
    },
    dispose() {
      disposed = true
      listeners.clear()
      wildcards.clear()
      buffer.length = 0
    },
  }

  if (options?.disposeOnCleanup !== false && getOwner()) onCleanup(() => bus.dispose())
  return bus
}

export interface BusValueOptions<T> {
  initialValue?: T
  /** Keep the value after the last event (default true). */
  retain?: boolean
}

/** Reactive accessor that mirrors the latest payload of one event type. */
export function createEventBusValue<M extends EventMap, K extends keyof M & string>(
  bus: EventBus<M>,
  type: K,
  options?: BusValueOptions<M[K]>,
): Accessor<M[K] | undefined> {
  const [value, setValue] = createSignal<M[K] | undefined>(options?.initialValue)
  bus.on(type, (payload) => setValue(() => payload))
  return value
}

/** Reactive counter of events of a given type (all types when omitted). */
export function createEventBusCounter<M extends EventMap>(
  bus: EventBus<M>,
  type?: keyof M & string,
): Accessor<number> {
  const [count, setCount] = createSignal(0)
  if (type === undefined) bus.onAny(() => setCount((value) => value + 1))
  else bus.on(type, () => setCount((value) => value + 1))
  return count
}

/** Forward events from one bus to another (optionally filtered/renamed). */
export function forwardEvents<M extends EventMap, N extends EventMap>(
  source: EventBus<M>,
  target: EventBus<N>,
  map: (event: BusEvent) => { type: keyof N & string; payload: N[keyof N & string] } | null,
): () => void {
  return source.onAny((payload, event) => {
    const mapped = map({ ...event, payload })
    if (mapped) target.emit(mapped.type, mapped.payload)
  })
}

export function busSnapshot<M extends EventMap>(bus: EventBus<M>): { size: number; disposed: boolean } {
  return { size: untrack(() => bus.size), disposed: false }
}
