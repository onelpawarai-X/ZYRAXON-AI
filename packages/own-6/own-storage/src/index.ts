// Copyright (c) 2027 onelpawarai. All rights reserved.

import { createSignal, getOwner, onCleanup, untrack, type Accessor, type Setter } from '@zyraxon-ai/own-reactive'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
  readonly length?: number
  key?(index: number): string | null
}

export interface Serializer<T> {
  stringify: (value: T) => string
  parse: (raw: string) => T
}

const jsonSerializer: Serializer<any> = {
  stringify: (value) => JSON.stringify(value),
  parse: (raw) => JSON.parse(raw),
}

/** In-memory adapter — the SSR default and the test transport. */
export function memoryStorage(initial?: Record<string, string>): StorageLike & { readonly size: number } {
  const map = new Map<string, string>(Object.entries(initial ?? {}))
  return {
    getItem: (key) => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, value)
    },
    removeItem: (key) => {
      map.delete(key)
    },
    key: (index) => [...map.keys()][index] ?? null,
    get length() {
      return map.size
    },
    get size() {
      return map.size
    },
  }
}

export function localStorageAdapter(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

export function sessionStorageAdapter(): StorageLike | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null
  } catch {
    return null
  }
}

export interface StorageStats {
  reads: number
  writes: number
  removals: number
  errors: number
  evictions: number
  syncs: number
}

const stats: StorageStats = { reads: 0, writes: 0, removals: 0, errors: 0, evictions: 0, syncs: 0 }

export function storageStats(): StorageStats {
  return { ...stats }
}

export function resetStorageStats(): void {
  Object.assign(stats, { reads: 0, writes: 0, removals: 0, errors: 0, evictions: 0, syncs: 0 })
}

interface Envelope<T> {
  v: T
  exp?: number
}

export interface StorageOptions<T> {
  /** Key in the underlying storage. */
  key: string
  /** Storage backend (defaults to localStorage, then an in-memory store). */
  api?: StorageLike | null
  /** Serialization strategy (defaults to JSON). */
  serializer?: Serializer<T>
  /** Value returned when nothing is stored (or on parse failure). */
  fallback?: T
  /** Namespace prefix applied to `key`. */
  prefix?: string
  /** Optional TTL in milliseconds. */
  ttl?: number
  /** Called for every storage failure (quota, parse, security). */
  onError?: (error: unknown) => void
}

export interface StorageControls {
  remove: () => void
  reload: () => void
  readonly key: string
  readonly size: number
}

export type StorageValue<T> = [Accessor<T | undefined>, Setter<T | undefined>, StorageControls]

let fallbackStorage: StorageLike | null = null

function defaultStorage(): StorageLike {
  const local = localStorageAdapter()
  if (local) return local
  if (!fallbackStorage) fallbackStorage = memoryStorage()
  return fallbackStorage
}

/**
 * Reactive, TTL-aware storage signal with quota-safe writes and an explicit
 * reload/remove API. Survives SSR by falling back to an in-memory store.
 */
export function createStorage<T>(options: StorageOptions<T>): StorageValue<T> {
  const serializer = options.serializer ?? (jsonSerializer as Serializer<T>)
  const api = options.api ?? defaultStorage()
  const key = options.prefix ? `${options.prefix}:${options.key}` : options.key
  let lastError: unknown = null

  const read = (): T | undefined => {
    if (!api) return options.fallback
    stats.reads++
    try {
      const raw = api.getItem(key)
      if (raw === null) return options.fallback
      const parsed = serializer.parse(raw)
      if (parsed && typeof parsed === 'object' && 'v' in (parsed as object) && 'exp' in (parsed as object)) {
        const envelope = parsed as unknown as Envelope<T>
        if (envelope.exp !== undefined && envelope.exp <= Date.now()) {
          stats.evictions++
          api.removeItem(key)
          return options.fallback
        }
        return envelope.v
      }
      return parsed as T
    } catch (error) {
      stats.errors++
      lastError = error
      options.onError?.(error)
      return options.fallback
    }
  }

  const [value, setValue] = createSignal<T | undefined>(read())

  const persist = (next: T | undefined) => {
    if (!api) return
    try {
      if (next === undefined) {
        api.removeItem(key)
        stats.removals++
        return
      }
      const payload: Envelope<T> | T = options.ttl ? { v: next, exp: Date.now() + options.ttl } : next
      api.setItem(key, serializer.stringify(payload as T))
      stats.writes++
    } catch (error) {
      stats.errors++
      lastError = error
      options.onError?.(error)
    }
  }

  const write: Setter<T | undefined> = (next) => {
    const resolved =
      typeof next === 'function' ? (next as (prev: T | undefined) => T | undefined)(untrack(value)) : next
    setValue(() => resolved)
    persist(resolved)
    return resolved
  }

  const controls: StorageControls = {
    key,
    get size() {
      try {
        return api?.length ?? 0
      } catch {
        return 0
      }
    },
    remove: () => {
      if (api) {
        try {
          api.removeItem(key)
          stats.removals++
        } catch (error) {
          stats.errors++
          options.onError?.(error)
        }
      }
      setValue(() => options.fallback)
    },
    reload: () => setValue(() => read()),
  }

  return [value, write, controls]
}

export interface PersistOptions<T> extends Omit<StorageOptions<T>, 'fallback'> {
  /** Merge strategy when the stored value differs from the initial one. */
  merge?: (stored: T, initial: T) => T
}

/**
 * Persist an existing signal pair. Returns the same pair for chaining plus the
 * storage controls.
 */
export function makePersisted<T>(
  signal: [Accessor<T>, Setter<T>],
  options: PersistOptions<T>,
): [Accessor<T>, Setter<T>, StorageControls] {
  const [read, write] = signal
  const [stored, setStored, controls] = createStorage<T>(options)
  const initial = untrack(stored)
  if (initial !== undefined) {
    const current = untrack(read)
    write(() => (options.merge ? options.merge(initial, current) : initial))
  } else {
    setStored(() => untrack(read))
  }
  const persistedWrite: Setter<T> = (next) => {
    const resolved = typeof next === 'function' ? (next as (prev: T) => T)(untrack(read)) : next
    write(() => resolved)
    setStored(() => resolved)
    return resolved
  }
  return [read, persistedWrite, controls]
}

export interface BroadcastChannelLike {
  postMessage(message: any): void
  close(): void
  onmessage: ((event: { data: any }) => void) | null
}

export interface SyncOptions {
  key: string
  /** Channel factory (defaults to BroadcastChannel when available). */
  channel?: BroadcastChannelLike | null
  api?: StorageLike | null
}

/**
 * Mirror a storage key across tabs. Writes are broadcast; incoming messages
 * update the local backend and notify subscribers.
 */
export function storageSync(options: SyncOptions): {
  send: (value: unknown) => void
  subscribe: (listener: (value: unknown) => void) => () => void
  close: () => void
} {
  const listeners = new Set<(value: unknown) => void>()
  const api = options.api ?? defaultStorage()
  let channel = options.channel ?? null
  if (channel === null && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(`own-storage:${options.key}`) as unknown as BroadcastChannelLike
  }
  if (channel) {
    channel.onmessage = (event) => {
      stats.syncs++
      const data = event.data
      if (data && typeof data === 'object' && 'key' in data && data.key === options.key) {
        if (data.value === null) api?.removeItem(options.key)
        else api?.setItem(options.key, data.value)
        for (const listener of [...listeners]) listener(data.value)
      }
    }
  }
  const close = () => {
    channel?.close()
    channel = null
    listeners.clear()
  }
  if (getOwner()) onCleanup(close)
  return {
    send: (value) => {
      const payload = { key: options.key, value: value === null ? null : String(value) }
      channel?.postMessage(payload)
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    close,
  }
}

/** Reactive cookie storage (client and server friendly). */
export function cookieStorage(options?: { document?: { cookie: string } | null }): StorageLike | null {
  const doc = options?.document ?? (typeof document !== 'undefined' ? document : null)
  if (!doc) return null
  return {
    getItem(key) {
      const match = doc.cookie.match(new RegExp(`(?:^|; )${encodeURIComponent(key)}=([^;]*)`))
      return match ? decodeURIComponent(match[1]!) : null
    },
    setItem(key, value) {
      doc.cookie = `${encodeURIComponent(key)}=${encodeURIComponent(value)}; path=/; SameSite=Lax`
    },
    removeItem(key) {
      doc.cookie = `${encodeURIComponent(key)}=; path=/; max-age=0`
    },
  }
}

export function createStorageSignal<T>(options: StorageOptions<T>): StorageValue<T> {
  return createStorage(options)
}
