// Copyright (c) 2027 onelpawarai. All rights reserved.

export interface KeyState {
  key: string
  label: string
  requests: number
  failures: number
  consecutiveFailures: number
  totalLatencyMs: number
  cooldownUntil: number
  disabled: boolean
  lastUsedAt?: number
}

export type KeySelectionStrategy = "round-robin" | "least-recently-used" | "least-failures" | "random"

export interface KeyPoolOptions {
  /** Cooldown applied after a rate limit, doubled per consecutive failure. */
  baseCooldownMs?: number
  maxCooldownMs?: number
  /** Failures before a key is disabled for the rest of the pool's lifetime. */
  maxConsecutiveFailures?: number
  strategy?: KeySelectionStrategy
  now?: () => number
  random?: () => number
}

/**
 * Multi-key rotation with health tracking. Providers that accept several API
 * keys can spread load and transparently fail over on 401/429.
 */
export class KeyPool {
  private readonly states: KeyState[]
  private cursor = 0
  private readonly now: () => number
  private readonly random: () => number
  readonly strategy: KeySelectionStrategy
  readonly baseCooldownMs: number
  readonly maxCooldownMs: number
  readonly maxConsecutiveFailures: number

  constructor(keys: string[] | Array<{ key: string; label?: string }>, options: KeyPoolOptions = {}) {
    const normalized = keys.map((entry, index) =>
      typeof entry === "string" ? { key: entry, label: `key-${index + 1}` } : { key: entry.key, label: entry.label ?? `key-${index + 1}` },
    )
    if (normalized.length === 0) throw new Error("KeyPool requires at least one key")
    this.states = normalized.map(({ key, label }) => ({
      key,
      label,
      requests: 0,
      failures: 0,
      consecutiveFailures: 0,
      totalLatencyMs: 0,
      cooldownUntil: 0,
      disabled: false,
    }))
    this.strategy = options.strategy ?? "round-robin"
    this.baseCooldownMs = options.baseCooldownMs ?? 1_000
    this.maxCooldownMs = options.maxCooldownMs ?? 60_000
    this.maxConsecutiveFailures = options.maxConsecutiveFailures ?? 5
    this.now = options.now ?? Date.now
    this.random = options.random ?? Math.random
  }

  get size(): number {
    return this.states.length
  }

  private eligible(): KeyState[] {
    const now = this.now()
    return this.states.filter((state) => !state.disabled && state.cooldownUntil <= now)
  }

  /** Returns the next usable key, or the least-cooled-down key if all are cooling. */
  next(): KeyState {
    const eligible = this.eligible()
    if (eligible.length === 0) {
      const soonest = [...this.states]
        .filter((state) => !state.disabled)
        .sort((a, b) => a.cooldownUntil - b.cooldownUntil)[0]
      if (!soonest) throw new Error("All API keys are disabled")
      return soonest
    }
    let chosen: KeyState
    switch (this.strategy) {
      case "least-recently-used":
        chosen = eligible.reduce((best, state) => ((state.lastUsedAt ?? 0) < (best.lastUsedAt ?? 0) ? state : best))
        break
      case "least-failures":
        chosen = eligible.reduce((best, state) => (state.failures < best.failures ? state : best))
        break
      case "random":
        chosen = eligible[Math.floor(this.random() * eligible.length)] ?? eligible[0]
        break
      default:
        chosen = eligible[this.cursor % eligible.length] ?? eligible[0]
        this.cursor = (this.cursor + 1) % Math.max(1, eligible.length)
    }
    chosen.lastUsedAt = this.now()
    return chosen
  }

  recordSuccess(state: KeyState, latencyMs = 0): void {
    state.requests++
    state.totalLatencyMs += latencyMs
    state.consecutiveFailures = 0
    state.cooldownUntil = 0
  }

  recordFailure(state: KeyState, options: { rateLimited?: boolean; unauthorized?: boolean; latencyMs?: number } = {}): void {
    state.requests++
    state.failures++
    state.consecutiveFailures++
    if (options.latencyMs) state.totalLatencyMs += options.latencyMs
    if (options.unauthorized) {
      state.disabled = true
      return
    }
    const backoff = Math.min(this.maxCooldownMs, this.baseCooldownMs * 2 ** (state.consecutiveFailures - 1))
    state.cooldownUntil = this.now() + backoff
    if (state.consecutiveFailures >= this.maxConsecutiveFailures && options.rateLimited !== true) state.disabled = true
  }

  revive(): void {
    for (const state of this.states) {
      state.disabled = false
      state.cooldownUntil = 0
      state.consecutiveFailures = 0
    }
  }

  stats(): Array<Omit<KeyState, "key"> & { keyPreview: string }> {
    return this.states.map(({ key, ...rest }) => ({
      ...rest,
      keyPreview: `${key.slice(0, 4)}…${key.slice(-2)}`,
    }))
  }

  keys(): string[] {
    return this.states.map((state) => state.key)
  }
}
