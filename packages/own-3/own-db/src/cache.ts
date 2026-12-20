// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface LruCacheOptions<V = unknown> {
  max?: number
  ttlMs?: number
  now?: () => number
  onEvict?: (key: string, value: V) => void
}

export interface LruStats {
  hits: number
  misses: number
  evictions: number
  expirations: number
  size: number
}

interface Entry<V> {
  key: string
  value: V
  expiresAt: number
}

/** LRU with per-entry TTL; used for prepared statements and query results. */
export class LruCache<V = unknown> {
  private readonly map = new Map<string, Entry<V>>()
  private readonly max: number
  private readonly ttlMs: number
  private readonly now: () => number
  private hits = 0
  private misses = 0
  private evictions = 0
  private expirations = 0

  constructor(options: LruCacheOptions<V> = {}) {
    this.max = Math.max(1, options.max ?? 500)
    this.ttlMs = options.ttlMs ?? 0
    this.now = options.now ?? Date.now
    this.onEvict = options.onEvict
  }

  private readonly onEvict?: (key: string, value: V) => void

  get size(): number {
    return this.map.size
  }

  get(key: string): V | undefined {
    const entry = this.map.get(key)
    if (!entry) {
      this.misses += 1
      return undefined
    }
    if (entry.expiresAt !== 0 && entry.expiresAt <= this.now()) {
      this.map.delete(key)
      this.expirations += 1
      this.misses += 1
      return undefined
    }
    // Refresh recency.
    this.map.delete(key)
    this.map.set(key, entry)
    this.hits += 1
    return entry.value
  }

  has(key: string): boolean {
    return this.get(key) !== undefined
  }

  set(key: string, value: V, ttlMs = this.ttlMs): this {
    if (this.map.has(key)) this.map.delete(key)
    this.map.set(key, { key, value, expiresAt: ttlMs > 0 ? this.now() + ttlMs : 0 })
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next()
      if (oldest.done) break
      const evicted = this.map.get(oldest.value)
      this.map.delete(oldest.value)
      this.evictions += 1
      if (evicted) this.onEvict?.(evicted.key, evicted.value)
    }
    return this
  }

  delete(key: string): boolean {
    return this.map.delete(key)
  }

  clear(): void {
    this.map.clear()
  }

  stats(): LruStats {
    return {
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      expirations: this.expirations,
      size: this.map.size,
    }
  }
}

/** Collapses concurrent loads for the same key into a single in-flight promise. */
export class SingleFlight<V> {
  private readonly inflight = new Map<string, Promise<V>>()

  run(key: string, loader: () => Promise<V>): Promise<V> {
    const existing = this.inflight.get(key)
    if (existing) return existing
    const promise = (async () => {
      try {
        return await loader()
      } finally {
        this.inflight.delete(key)
      }
    })()
    this.inflight.set(key, promise)
    return promise
  }

  get size(): number {
    return this.inflight.size
  }
}

export interface QueryCacheOptions extends LruCacheOptions<unknown> {
  maxKeyLength?: number
}

/**
 * Caches query results keyed by SQL + parameters. Write statements invalidate
 * the whole cache because table dependency tracking is not attempted.
 */
export class QueryCache {
  private readonly cache: LruCache<unknown>
  private readonly flights = new SingleFlight<unknown>()
  private invalidations = 0

  constructor(options: QueryCacheOptions = {}) {
    this.cache = new LruCache<unknown>({ max: options.max ?? 256, ttlMs: options.ttlMs ?? 1_000, now: options.now })
  }

  static key(sql: string, params: readonly unknown[] = []): string {
    return `${sql}::${stableStringify(params)}`
  }

  async get<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const cached = this.cache.get(key)
    if (cached !== undefined) return cached as T
    return (await this.flights.run(key, async () => {
      const value = await loader()
      this.cache.set(key, value)
      return value
    })) as T
  }

  invalidate(): void {
    this.cache.clear()
    this.invalidations += 1
  }

  stats(): LruStats & { invalidations: number } {
    return { ...this.cache.stats(), invalidations: this.invalidations }
  }
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined"
  if (value instanceof Date) return JSON.stringify(value.toISOString())
  if (value instanceof Uint8Array) return `base64:${Buffer.from(value).toString("base64")}`
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`
}
