// Copyright (c) 2026 onelpawarai. All rights reserved.

import { SingleFlight } from "@zyraxon-ai/own-db"
import type { RedisClient } from "./client.ts"
import type { UpstashClient } from "./rest.ts"

export interface RedisCacheOptions {
  /** Default TTL in seconds. */
  ttl?: number
  /** Key prefix, e.g. `app:`. */
  prefix?: string
}

type CacheBackend = Pick<RedisClient, "get" | "set" | "del"> | Pick<UpstashClient, "get" | "set" | "del">

/** JSON cache with TTL and single-flight stampede protection over any Redis backend. */
export class RedisCache {
  private readonly flights = new SingleFlight()

  constructor(
    private readonly backend: CacheBackend,
    private readonly options: RedisCacheOptions = {},
  ) {}

  private key(key: string): string {
    return `${this.options.prefix ?? ""}${key}`
  }

  async get(key: string): Promise<unknown> {
    const raw = await this.backend.get(this.key(key))
    if (raw === null || raw === undefined) return null
    try {
      return JSON.parse(raw)
    } catch {
      return raw
    }
  }

  async set(key: string, value: unknown, ttl = this.options.ttl): Promise<void> {
    const payload = JSON.stringify(value)
    if (ttl && ttl > 0) await this.backend.set(this.key(key), payload, { ex: ttl })
    else await this.backend.set(this.key(key), payload)
  }

  async del(...keys: string[]): Promise<number> {
    return this.backend.del(...keys.map((key) => this.key(key)))
  }

  /** Returns the cached value or computes and stores it (one computation per key). */
  async wrap<T>(key: string, compute: () => Promise<T>, ttl = this.options.ttl): Promise<T> {
    const cached = (await this.get(key)) as T | null
    if (cached !== null) return cached
    return (await this.flights.run(this.key(key), async () => {
      const again = (await this.get(key)) as T | null
      if (again !== null) return again
      const value = await compute()
      await this.set(key, value, ttl)
      return value
    })) as T
  }
}
