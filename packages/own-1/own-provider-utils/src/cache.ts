// Copyright (c) 2027 onelpawarai. All rights reserved.

export interface CacheEntry<T> {
  value: T
  expiresAt: number
  createdAt: number
}

export interface CacheStore<T = unknown> {
  get(key: string): T | undefined
  set(key: string, value: T, ttlMs?: number): void
  delete(key: string): void
  clear(): void
  readonly size: number
}

/** LRU with optional per-entry TTL; used for model lists and response caching. */
export class LRUCache<T = unknown> implements CacheStore<T> {
  private readonly map = new Map<string, CacheEntry<T>>()
  private readonly now: () => number
  readonly maxSize: number
  readonly defaultTtlMs: number
  hits = 0
  misses = 0

  constructor(options: { maxSize?: number; defaultTtlMs?: number; now?: () => number } = {}) {
    this.maxSize = options.maxSize ?? 500
    this.defaultTtlMs = options.defaultTtlMs ?? 60_000
    this.now = options.now ?? Date.now
  }

  get(key: string): T | undefined {
    const entry = this.map.get(key)
    if (!entry) {
      this.misses++
      return undefined
    }
    if (entry.expiresAt <= this.now()) {
      this.map.delete(key)
      this.misses++
      return undefined
    }
    this.map.delete(key)
    this.map.set(key, entry)
    this.hits++
    return entry.value
  }

  set(key: string, value: T, ttlMs?: number): void {
    const createdAt = this.now()
    this.map.set(key, { value, createdAt, expiresAt: createdAt + (ttlMs ?? this.defaultTtlMs) })
    while (this.map.size > this.maxSize) {
      const oldest = this.map.keys().next()
      if (oldest.done) break
      this.map.delete(oldest.value)
    }
  }

  delete(key: string): void {
    this.map.delete(key)
  }

  clear(): void {
    this.map.clear()
    this.hits = 0
    this.misses = 0
  }

  get size(): number {
    return this.map.size
  }

  get hitRate(): number {
    const total = this.hits + this.misses
    return total === 0 ? 0 : this.hits / total
  }

  prune(): void {
    const now = this.now()
    for (const [key, entry] of this.map) if (entry.expiresAt <= now) this.map.delete(key)
  }
}

/**
 * De-duplicates concurrent work for the same key (single-flight). Prevents
 * thundering herds on identical in-flight model calls.
 */
export class SingleFlight<T = unknown> {
  private readonly inFlight = new Map<string, Promise<T>>()

  run(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.inFlight.get(key)
    if (existing) return existing
    const promise = fn().finally(() => this.inFlight.delete(key))
    this.inFlight.set(key, promise)
    return promise
  }

  get size(): number {
    return this.inFlight.size
  }
}

export interface CachedResponse {
  status: number
  statusText: string
  headers: Record<string, string>
  body: string
  url: string
}

export interface ResponseCacheOptions {
  store?: CacheStore<CachedResponse>
  ttlMs?: number
  maxSize?: number
  /** Only cache responses whose status passes this predicate (default: 2xx). */
  shouldCache?: (status: number) => boolean
}

export class ResponseCache {
  readonly store: CacheStore<CachedResponse>
  readonly ttlMs: number
  private readonly shouldCache: (status: number) => boolean

  constructor(options: ResponseCacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? 30_000
    this.store = options.store ?? new LRUCache<CachedResponse>({ maxSize: options.maxSize ?? 200, defaultTtlMs: this.ttlMs })
    this.shouldCache = options.shouldCache ?? ((status) => status >= 200 && status < 300)
  }

  get(key: string): CachedResponse | undefined {
    return this.store.get(key)
  }

  set(key: string, response: CachedResponse, ttlMs?: number): void {
    if (!this.shouldCache(response.status)) return
    this.store.set(key, response, ttlMs ?? this.ttlMs)
  }

  clear(): void {
    this.store.clear()
  }
}
