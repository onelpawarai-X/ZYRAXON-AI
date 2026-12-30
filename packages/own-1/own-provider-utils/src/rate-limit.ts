// Copyright (c) 2026 onelpawarai. All rights reserved.

import { sleep } from "./retry.ts"

/** Token bucket: `capacity` requests per `refillIntervalMs`. */
export class TokenBucketRateLimiter {
  private tokens: number
  private lastRefill: number
  readonly capacity: number
  readonly refillIntervalMs: number
  private queue: Array<() => void> = []

  constructor(options: { capacity: number; refillIntervalMs: number; now?: () => number }) {
    this.capacity = Math.max(1, options.capacity)
    this.refillIntervalMs = Math.max(1, options.refillIntervalMs)
    this.tokens = this.capacity
    this.lastRefill = (options.now ?? Date.now)()
    this.now = options.now ?? Date.now
  }

  private readonly now: () => number

  private refill(): void {
    const now = this.now()
    const elapsed = now - this.lastRefill
    if (elapsed < this.refillIntervalMs) return
    const refills = Math.floor(elapsed / this.refillIntervalMs)
    this.tokens = Math.min(this.capacity, this.tokens + refills)
    this.lastRefill += refills * this.refillIntervalMs
  }

  tryAcquire(): boolean {
    this.refill()
    if (this.tokens > 0) {
      this.tokens--
      return true
    }
    return false
  }

  async acquire(signal?: AbortSignal): Promise<void> {
    while (!this.tryAcquire()) {
      await sleep(Math.min(this.refillIntervalMs, 250), signal)
    }
  }

  release(): void {
    this.tokens = Math.min(this.capacity, this.tokens + 1)
    const next = this.queue.shift()
    next?.()
  }

  get available(): number {
    this.refill()
    return this.tokens
  }
}

/** Sliding-window limiter over the last `windowMs`. */
export class SlidingWindowRateLimiter {
  private readonly timestamps: number[] = []
  readonly limit: number
  readonly windowMs: number
  private readonly now: () => number

  constructor(options: { limit: number; windowMs: number; now?: () => number }) {
    this.limit = Math.max(1, options.limit)
    this.windowMs = Math.max(1, options.windowMs)
    this.now = options.now ?? Date.now
  }

  private prune(): void {
    const cutoff = this.now() - this.windowMs
    while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) this.timestamps.shift()
  }

  tryAcquire(): boolean {
    this.prune()
    if (this.timestamps.length < this.limit) {
      this.timestamps.push(this.now())
      return true
    }
    return false
  }

  async acquire(signal?: AbortSignal): Promise<void> {
    while (!this.tryAcquire()) {
      this.prune()
      const waitMs = this.timestamps.length > 0 ? this.timestamps[0] + this.windowMs - this.now() : 10
      await sleep(Math.max(5, Math.min(waitMs, 250)), signal)
    }
  }

  get available(): number {
    this.prune()
    return Math.max(0, this.limit - this.timestamps.length)
  }
}

export interface RateLimiter {
  acquire(signal?: AbortSignal): Promise<void>
  tryAcquire?(): boolean
}

/** Simple async semaphore used to bound parallel calls (embeddings, batches). */
export class Semaphore {
  private active = 0
  private readonly waiters: Array<() => void> = []
  readonly limit: number

  constructor(limit: number) {
    this.limit = Math.max(1, limit)
  }

  async acquire(): Promise<() => void> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiters.push(resolve))
    this.active++
    let released = false
    return () => {
      if (released) return
      released = true
      this.active--
      const next = this.waiters.shift()
      next?.()
    }
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    const release = await this.acquire()
    try {
      return await fn()
    } finally {
      release()
    }
  }
}

/**
 * Adaptive limiter that reacts to provider rate-limit headers: it slows down
 * when `remaining` is low and pauses until `resetAt` after a 429.
 */
export class AdaptiveRateLimiter implements RateLimiter {
  private delayMs = 0
  private pauseUntil = 0
  private consecutiveErrors = 0
  private readonly now: () => number
  readonly minDelayMs: number
  readonly maxDelayMs: number

  constructor(options: { minDelayMs?: number; maxDelayMs?: number; now?: () => number } = {}) {
    this.minDelayMs = options.minDelayMs ?? 0
    this.maxDelayMs = options.maxDelayMs ?? 30_000
    this.now = options.now ?? Date.now
  }

  updateFromHeaders(headers: { remaining?: number; limit?: number; resetAt?: Date; retryAfterMs?: number }): void {
    if (headers.retryAfterMs !== undefined && headers.retryAfterMs > 0) {
      this.pauseUntil = Math.max(this.pauseUntil, this.now() + headers.retryAfterMs)
    }
    if (headers.resetAt && headers.remaining !== undefined && headers.remaining <= 0) {
      this.pauseUntil = Math.max(this.pauseUntil, headers.resetAt.getTime())
    }
    if (headers.limit && headers.remaining !== undefined && headers.limit > 0) {
      const ratio = headers.remaining / headers.limit
      if (ratio < 0.1) this.delayMs = Math.min(this.maxDelayMs, Math.max(this.delayMs, 500))
      else if (ratio > 0.5) this.delayMs = Math.max(this.minDelayMs, Math.floor(this.delayMs / 2))
    }
  }

  onRateLimited(retryAfterMs?: number): void {
    this.consecutiveErrors++
    const backoff = Math.min(this.maxDelayMs, 250 * 2 ** this.consecutiveErrors)
    this.pauseUntil = Math.max(this.pauseUntil, this.now() + (retryAfterMs ?? backoff))
  }

  onSuccess(): void {
    this.consecutiveErrors = 0
    this.delayMs = Math.max(this.minDelayMs, Math.floor(this.delayMs * 0.8))
  }

  async acquire(signal?: AbortSignal): Promise<void> {
    const pause = this.pauseUntil - this.now()
    if (pause > 0) await sleep(pause, signal)
    if (this.delayMs > 0) await sleep(this.delayMs, signal)
  }

  get currentDelayMs(): number {
    return this.delayMs
  }

  get pausedForMs(): number {
    return Math.max(0, this.pauseUntil - this.now())
  }
}
