// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Retry engine: exponential timeout generation, callback-style operations and
 * async/await helpers with jitter, abort signals and structured errors.
 */

export interface TimeoutOptions {
  /** Number of retries after the first attempt. Default 10. */
  retries?: number
  /** Multiplier applied to each successive timeout. Default 2. */
  factor?: number
  /** First timeout in milliseconds. Default 1000. */
  minTimeout?: number
  /** Upper bound for a single timeout. Default Infinity. */
  maxTimeout?: number
  /** Randomise each timeout between 0 and its computed value. Default false. */
  randomize?: boolean
  /** Never stop retrying. Default false. */
  forever?: boolean
  /** Do not keep the event loop alive while waiting. Default false. */
  unref?: boolean
  /** Total wall-clock budget for all retries. Default Infinity. */
  maxRetryTime?: number
}

const DEFAULTS = {
  retries: 10,
  factor: 2,
  minTimeout: 1000,
  maxTimeout: Infinity,
  randomize: false,
  forever: false,
  unref: false,
  maxRetryTime: Infinity,
}

/** Pre-computes the delay schedule used by an operation. */
export function timeouts(options: TimeoutOptions = {}): number[] {
  const retries = options.retries ?? DEFAULTS.retries
  const factor = options.factor ?? DEFAULTS.factor
  const minTimeout = options.minTimeout ?? DEFAULTS.minTimeout
  const maxTimeout = options.maxTimeout ?? DEFAULTS.maxTimeout
  const randomize = options.randomize ?? DEFAULTS.randomize
  const forever = options.forever ?? DEFAULTS.forever
  const list: number[] = []
  if (forever) {
    for (let i = 0; i < 100; i++) list.push(nextTimeout(i))
  } else {
    for (let i = 0; i < retries; i++) list.push(nextTimeout(i))
  }
  return list

  function nextTimeout(index: number): number {
    const random = randomize ? Math.random() + 1 : 1
    const timeout = Math.min(Math.round(random * minTimeout * factor ** index), maxTimeout)
    return Number.isFinite(timeout) ? timeout : maxTimeout
  }
}

export class RetryError extends Error {
  readonly attempts: number
  readonly errors: readonly Error[]

  constructor(message: string, errors: readonly Error[], attempts = errors.length) {
    super(message, { cause: errors.at(-1) })
    this.name = "RetryError"
    this.attempts = attempts
    this.errors = errors
  }
}

export class RetryOperation {
  private readonly _timeouts: number[]
  private readonly _maxRetryTime: number
  private readonly _unref: boolean
  private _errors: Error[] = []
  private _attempts = 0
  private _timer: ReturnType<typeof setTimeout> | null = null
  private _fn: ((attempt: number) => void) | null = null
  private _cancelled = false
  private _startedAt = 0
  private _mainError: Error | null = null

  constructor(options: TimeoutOptions | number[] = {}) {
    if (Array.isArray(options)) {
      this._timeouts = [...options]
      this._maxRetryTime = Infinity
      this._unref = false
    } else {
      this._timeouts = timeouts(options)
      this._maxRetryTime = options.maxRetryTime ?? DEFAULTS.maxRetryTime
      this._unref = options.unref ?? DEFAULTS.unref
    }
  }

  get mainError(): Error | null {
    return this._mainError
  }

  get attemptCount(): number {
    return this._attempts
  }

  get remaining(): number {
    return this._timeouts.length
  }

  errors(): Error[] {
    return [...this._errors]
  }

  /** Starts (or continues) the operation by invoking `fn` with the attempt number. */
  attempt(fn: (attempt: number) => void): void {
    if (this._cancelled) return
    this._fn = fn
    if (!this._startedAt) this._startedAt = Date.now()
    this._run()
  }

  private _run(): void {
    if (this._cancelled) return
    this._attempts++
    this._fn!(this._attempts)
  }

  /**
   * Records an error and schedules the next attempt. Returns `false` when the
   * retry budget is exhausted (the caller should then give up).
   */
  retry(error?: Error): boolean {
    if (error) this._errors.push(error)
    if (this._cancelled) {
      this._mainError = error ?? null
      return false
    }
    const timeout = this._timeouts.shift()
    if (timeout === undefined) {
      this._mainError = error ?? null
      return false
    }
    if (this._maxRetryTime < Infinity && Date.now() - this._startedAt > this._maxRetryTime) {
      this._mainError = error ?? null
      return false
    }
    this._timer = setTimeout(() => {
      this._timer = null
      this._run()
    }, timeout)
    if (this._unref) (this._timer as { unref?: () => void }).unref?.()
    return true
  }

  stop(): void {
    this._cancelled = true
    if (this._timer) clearTimeout(this._timer)
    this._timer = null
  }
}

export interface RetryOptions extends TimeoutOptions {
  /** Aborts the retry loop. */
  signal?: AbortSignal
  /** Per-error veto, evaluated before scheduling the next attempt. */
  shouldRetry?: (error: unknown, attempt: number) => boolean
  /** Called before each wait. */
  onRetry?: (info: { attempt: number; error: unknown; delayMs: number }) => void
  /** Applies to async helpers only; defaults to `randomize`. */
  jitter?: boolean
}

export class AbortError extends Error {
  constructor(message = "aborted") {
    super(message)
    this.name = "AbortError"
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || (error as { code?: string }).code === "ABORT_ERR")
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new AbortError())
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new AbortError())
    }
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

/**
 * Async retry loop. Retries until the operation succeeds, the budget is spent,
 * `shouldRetry` vetoes the error, or the abort signal fires.
 */
export async function retryAsync<T>(fn: (attempt: number) => Promise<T> | T, options: RetryOptions = {}): Promise<T> {
  const maxRetries = options.forever ? Infinity : (options.retries ?? DEFAULTS.retries)
  const factor = options.factor ?? DEFAULTS.factor
  const minTimeout = options.minTimeout ?? DEFAULTS.minTimeout
  const maxTimeout = options.maxTimeout ?? DEFAULTS.maxTimeout
  const jitter = options.jitter ?? options.randomize ?? false
  const maxRetryTime = options.maxRetryTime ?? Infinity
  const startedAt = Date.now()
  const errors: Error[] = []
  let attempt = 0

  for (;;) {
    if (options.signal?.aborted) throw new AbortError()
    attempt++
    try {
      return await fn(attempt)
    } catch (error) {
      if (isAbortError(error)) throw error
      errors.push(error instanceof Error ? error : new Error(String(error)))
      const exhausted = errors.length > maxRetries
      if (exhausted || options.shouldRetry?.(error, attempt) === false) {
        throw new RetryError(`failed after ${attempt} attempt(s): ${(error as Error)?.message ?? error}`, errors, attempt)
      }
      if (maxRetryTime < Infinity && Date.now() - startedAt > maxRetryTime) {
        throw new RetryError(`retry budget of ${maxRetryTime}ms exhausted`, errors, attempt)
      }
      const base = Math.min(Math.round(minTimeout * factor ** (errors.length - 1)), maxTimeout)
      const delay = jitter ? Math.round(base / 2 + Math.random() * (base / 2)) : base
      options.onRetry?.({ attempt, error, delayMs: delay })
      await sleep(delay, options.signal)
    }
  }
}

/** Wraps callback-style methods on `object` so failures are retried. */
export function wrap<T extends object>(object: T, methods: string[], options: RetryOptions = {}): T {
  for (const method of methods) {
    const original = (object as Record<string, unknown>)[method]
    if (typeof original !== "function") throw new TypeError(`method ${method} is not a function`)
    const fn = original as (...args: unknown[]) => unknown
    ;(object as Record<string, unknown>)[method] = function wrapped(this: unknown, ...args: unknown[]) {
      const callback = args.pop()
      if (typeof callback !== "function") throw new TypeError("expected a callback as the last argument")
      retryAsync(() => new Promise((resolve, reject) => fn.apply(object, [...args, (err: unknown, value: unknown) => (err ? reject(err) : resolve(value))])), options)
        .then((value) => (callback as (err: null, value: unknown) => void)(null, value))
        .catch((err) => (callback as (err: unknown) => void)(err))
    }
  }
  return object
}

export const operation = (options?: TimeoutOptions | number[]): RetryOperation => new RetryOperation(options)

export default { timeouts, operation, wrap, retryAsync, RetryOperation, RetryError }
