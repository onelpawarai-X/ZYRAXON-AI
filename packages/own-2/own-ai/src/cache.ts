// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Deterministic LRU + TTL cache for model responses. */

export interface CacheEntry<V> {
  value: V
  expiresAt: number
  hits: number
}

export class ResponseCache<V = unknown> {
  private readonly entries = new Map<string, CacheEntry<V>>()
  private readonly capacity: number
  private readonly ttlMs: number
  hits = 0
  misses = 0

  constructor(options: { capacity?: number; ttlMs?: number } = {}) {
    this.capacity = options.capacity ?? 100
    this.ttlMs = options.ttlMs ?? 60_000
  }

  get size(): number {
    return this.entries.size
  }

  get(key: string): V | undefined {
    const entry = this.entries.get(key)
    if (!entry) {
      this.misses++
      return undefined
    }
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key)
      this.misses++
      return undefined
    }
    entry.hits++
    this.hits++
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry.value
  }

  set(key: string, value: V, ttlMs = this.ttlMs): void {
    if (this.entries.has(key)) this.entries.delete(key)
    this.entries.set(key, { value, expiresAt: Date.now() + ttlMs, hits: 0 })
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next()
      if (oldest.done) break
      this.entries.delete(oldest.value)
    }
  }

  delete(key: string): boolean {
    return this.entries.delete(key)
  }

  clear(): void {
    this.entries.clear()
  }

  stats() {
    return { size: this.entries.size, hits: this.hits, misses: this.misses, capacity: this.capacity }
  }
}

/** Stable cache key for a request: sorted JSON with functions/prototypes dropped. */
export function cacheKeyFor(value: unknown): string {
  return JSON.stringify(sortKeys(value))
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value && typeof value === "object" && !(value instanceof Date) && !(value instanceof Uint8Array)) {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const entry = (value as Record<string, unknown>)[key]
      if (entry === undefined || typeof entry === "function") continue
      out[key] = sortKeys(entry)
    }
    return out
  }
  if (value instanceof Date) return value.toISOString()
  return value
}
