// Copyright (c) 2026 onelpawarai. All rights reserved.

import { DbError } from "./errors.ts"
import { Metrics } from "./metrics.ts"

export interface PoolOptions<T> {
  name?: string
  create: (slot: number) => Promise<T> | T
  destroy?: (resource: T) => Promise<void> | void
  validate?: (resource: T) => Promise<boolean> | boolean
  min?: number
  max?: number
  acquireTimeoutMs?: number
  idleTimeoutMs?: number
  maxLifetimeMs?: number
  metrics?: Metrics
  now?: () => number
}

export interface PooledResource<T> {
  readonly resource: T
  readonly id: number
  readonly createdAt: number
  lastUsedAt: number
  inUse: boolean
}

export interface PoolStats {
  size: number
  idle: number
  inUse: number
  waiting: number
  created: number
  destroyed: number
  timedOut: number
  reused: number
}

interface Waiter<T> {
  resolve: (resource: PooledResource<T>) => void
  reject: (error: unknown) => void
  timer?: ReturnType<typeof setTimeout>
}

/**
 * Bounded resource pool with FIFO waiters, idle/lifetime eviction and
 * validation-on-acquire. Drivers wrap sockets in it; tests wrap counters.
 */
export class Pool<T> {
  private readonly idle: PooledResource<T>[] = []
  private readonly all = new Set<PooledResource<T>>()
  private readonly waiters: Waiter<T>[] = []
  private readonly max: number
  private readonly min: number
  private readonly metrics: Metrics
  private readonly now: () => number
  private nextId = 1
  private created = 0
  private destroyed = 0
  private timedOut = 0
  private reused = 0
  private closed = false
  private sweeper: ReturnType<typeof setInterval> | undefined
  private creating = 0

  constructor(private readonly options: PoolOptions<T>) {
    this.max = Math.max(1, options.max ?? 10)
    this.min = Math.max(0, Math.min(this.max, options.min ?? 0))
    this.metrics = options.metrics ?? new Metrics()
    this.now = options.now ?? Date.now
    const idleTimeout = options.idleTimeoutMs ?? 30_000
    if (idleTimeout > 0) {
      this.sweeper = setInterval(() => void this.evictIdle(), Math.max(250, Math.floor(idleTimeout / 2)))
      this.sweeper.unref?.()
    }
  }

  get stats(): PoolStats {
    return {
      size: this.all.size + this.creating,
      idle: this.idle.length,
      inUse: this.all.size - this.idle.length,
      waiting: this.waiters.length,
      created: this.created,
      destroyed: this.destroyed,
      timedOut: this.timedOut,
      reused: this.reused,
    }
  }

  /** Creates `min` resources up front; failures propagate so callers can fail fast. */
  async warm(): Promise<void> {
    const missing = this.min - this.all.size - this.creating
    for (let index = 0; index < missing; index += 1) {
      const resource = await this.create()
      this.idle.push(resource)
    }
    if (missing > 0) this.dispatch()
  }

  async acquire(): Promise<PooledResource<T>> {
    if (this.closed) throw new DbError({ code: "DB_POOL_CLOSED", category: "connection", message: `${this.label} is closed` })
    const idle = this.takeValidIdle()
    if (idle) return this.markUsed(idle)
    if (this.all.size + this.creating < this.max) return this.markUsed(await this.create())
    return this.enqueue()
  }

  async release(entry: PooledResource<T>): Promise<void> {
    if (!entry.inUse) return
    entry.inUse = false
    entry.lastUsedAt = this.now()
    const expired = this.options.maxLifetimeMs ? this.now() - entry.createdAt > this.options.maxLifetimeMs : false
    if (this.closed || expired) {
      await this.destroyResource(entry)
      this.dispatch()
      return
    }
    const waiter = this.waiters.shift()
    if (waiter) {
      this.clearTimer(waiter)
      this.reused += 1
      this.metrics.increment("pool.reused")
      this.markUsed(entry)
      waiter.resolve(entry)
      return
    }
    this.idle.push(entry)
  }

  async use<R>(fn: (resource: T, entry: PooledResource<T>) => Promise<R> | R): Promise<R> {
    const entry = await this.acquire()
    try {
      return await fn(entry.resource, entry)
    } finally {
      await this.release(entry)
    }
  }

  /** Runs `fn` inside a pooled resource, retrying acquisition on connection failures. */
  async withRetry<R>(fn: (resource: T) => Promise<R>, attempts = 2): Promise<R> {
    let lastError: unknown
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        return await this.use(fn)
      } catch (error) {
        lastError = error
        if (attempt === attempts) break
      }
    }
    throw DbError.from(lastError, { code: "DB_POOL_EXHAUSTED", category: "connection" })
  }

  async drain(): Promise<void> {
    this.closed = true
    if (this.sweeper) clearInterval(this.sweeper)
    for (const waiter of this.waiters.splice(0)) {
      this.clearTimer(waiter)
      waiter.reject(new DbError({ code: "DB_POOL_CLOSED", category: "connection", message: `${this.label} was closed while waiting` }))
    }
    for (const entry of [...this.idle]) await this.destroyResource(entry)
    for (const entry of [...this.all]) if (entry.inUse) await this.destroyResource(entry)
  }

  close(): Promise<void> {
    return this.drain()
  }

  private get label(): string {
    return this.options.name ? `pool(${this.options.name})` : "pool"
  }

  private takeValidIdle(): PooledResource<T> | undefined {
    while (this.idle.length > 0) {
      const entry = this.idle.pop()!
      const idleTimeout = this.options.idleTimeoutMs ?? 30_000
      const expired = idleTimeout > 0 && this.now() - entry.lastUsedAt > idleTimeout
      const tooOld = this.options.maxLifetimeMs ? this.now() - entry.createdAt > this.options.maxLifetimeMs : false
      if (expired || tooOld) {
        void this.destroyResource(entry)
        continue
      }
      if (this.options.validate && !this.options.validate(entry.resource)) {
        void this.destroyResource(entry)
        continue
      }
      this.reused += 1
      this.metrics.increment("pool.reused")
      return entry
    }
    return undefined
  }

  private markUsed(entry: PooledResource<T>): PooledResource<T> {
    entry.inUse = true
    entry.lastUsedAt = this.now()
    return entry
  }

  private async create(): Promise<PooledResource<T>> {
    this.creating += 1
    const slot = this.all.size + this.creating
    const started = this.now()
    try {
      const resource = await this.options.create(slot)
      const entry: PooledResource<T> = {
        resource,
        id: this.nextId++,
        createdAt: this.now(),
        lastUsedAt: this.now(),
        inUse: false,
      }
      this.all.add(entry)
      this.created += 1
      this.metrics.increment("pool.created")
      this.metrics.observe("pool.createMs", this.now() - started)
      this.metrics.gauge("pool.size", this.all.size)
      return entry
    } catch (error) {
      this.metrics.increment("pool.createErrors")
      throw DbError.from(error, { code: "DB_POOL_CREATE", category: "connection" })
    } finally {
      this.creating -= 1
    }
  }

  private async destroyResource(entry: PooledResource<T>): Promise<void> {
    if (!this.all.delete(entry)) return
    this.destroyed += 1
    this.metrics.increment("pool.destroyed")
    this.metrics.gauge("pool.size", this.all.size)
    try {
      await this.options.destroy?.(entry.resource)
    } catch {
      this.metrics.increment("pool.destroyErrors")
    }
  }

  private enqueue(): Promise<PooledResource<T>> {
    const timeoutMs = this.options.acquireTimeoutMs ?? 5_000
    return new Promise<PooledResource<T>>((resolve, reject) => {
      const waiter: Waiter<T> = { resolve, reject }
      if (timeoutMs > 0) {
        waiter.timer = setTimeout(() => {
          const index = this.waiters.indexOf(waiter)
          if (index >= 0) this.waiters.splice(index, 1)
          this.timedOut += 1
          this.metrics.increment("pool.timeouts")
          reject(DbError.timeout(`${this.label} acquire`, timeoutMs))
        }, timeoutMs)
        waiter.timer.unref?.()
      }
      this.waiters.push(waiter)
      this.metrics.gauge("pool.waiting", this.waiters.length)
    })
  }

  private dispatch(): void {
    while (this.waiters.length > 0) {
      const idle = this.takeValidIdle()
      if (!idle) return
      const waiter = this.waiters.shift()!
      this.clearTimer(waiter)
      waiter.resolve(this.markUsed(idle))
    }
    this.metrics.gauge("pool.waiting", this.waiters.length)
  }

  private async evictIdle(): Promise<void> {
    const idleTimeout = this.options.idleTimeoutMs ?? 30_000
    if (idleTimeout <= 0) return
    const now = this.now()
    for (const entry of [...this.idle]) {
      if (this.all.size <= this.min) break
      if (now - entry.lastUsedAt <= idleTimeout) continue
      const index = this.idle.indexOf(entry)
      if (index >= 0) this.idle.splice(index, 1)
      await this.destroyResource(entry)
    }
  }

  private clearTimer(waiter: Waiter<T>): void {
    if (waiter.timer) clearTimeout(waiter.timer)
  }
}
