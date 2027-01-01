// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Exit and signal hooks.
 *
 * `signal-exit` fires callbacks when the process exits or receives a fatal
 * signal. This implementation adds per-signal filters, ordering guarantees
 * (`alwaysLast`), async listeners with a drain deadline, once-only listeners,
 * isolated emitters for tests/embedded hosts and counters for every transition.
 */

export const EXIT_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT', 'SIGBREAK', 'SIGUSR2'] as const

export type ExitSignal = (typeof EXIT_SIGNALS)[number]

export interface ExitInfo {
  code: number | null
  signal: ExitSignal | null
  /** Number of async listeners that exceeded the drain deadline. */
  timedOut: number
  /** Listener callbacks invoked for this emission. */
  listeners: number
}

export type ExitCallback = (code: number | null, signal: ExitSignal | null, info: ExitInfo) => void | Promise<void>

export interface HookOptions {
  /** Run after all normal listeners (for flush/shutdown work). */
  alwaysLast?: boolean
  /** Only run for this signal (and never for a plain `exit`). */
  signal?: ExitSignal | null
  /** Remove the listener after the first invocation. */
  once?: boolean
  /** Deadline for async listeners in ms (default `1000`). */
  timeout?: number
}

interface Registration {
  callback: ExitCallback
  alwaysLast: boolean
  signal: ExitSignal | null | undefined
  once: boolean
  timeout: number
  active: boolean
}

export interface EmitterMetrics {
  emissions: number
  invocations: number
  errors: number
  timeouts: number
  registered: number
}

export interface Emitter {
  onExit(callback: ExitCallback, options?: HookOptions): () => void
  /** Run every listener. Exposed for hosts and tests; never kills the process. */
  emit(code: number | null, signal: ExitSignal | null): Promise<ExitInfo>
  load(): void
  unload(): void
  reset(): void
  count(): number
  signals(): readonly ExitSignal[]
  metrics(): EmitterMetrics
}

export function createEmitter(options: { signals?: readonly ExitSignal[]; timeout?: number } = {}): Emitter {
  const signals = options.signals ?? EXIT_SIGNALS
  const defaultTimeout = options.timeout ?? 1000
  let registrations: Registration[] = []
  let loaded = false
  let emitting = false
  let lastInfo: ExitInfo = { code: null, signal: null, timedOut: 0, listeners: 0 }
  const counters: EmitterMetrics = { emissions: 0, invocations: 0, errors: 0, timeouts: 0, registered: 0 }
  const handlers = new Map<string, (...args: unknown[]) => void>()

  const onExit = (callback: ExitCallback, hookOptions: HookOptions = {}) => {
    const registration: Registration = {
      callback,
      alwaysLast: hookOptions.alwaysLast ?? false,
      signal: hookOptions.signal,
      once: hookOptions.once ?? false,
      timeout: hookOptions.timeout ?? defaultTimeout,
      active: true,
    }
    registrations.push(registration)
    counters.registered++
    return () => {
      if (!registration.active) return
      registration.active = false
      registrations = registrations.filter((entry) => entry !== registration)
    }
  }

  const emit = async (code: number | null, signal: ExitSignal | null): Promise<ExitInfo> => {
    if (emitting) return lastInfo
    emitting = true
    counters.emissions++
    const snapshot = registrations.filter((entry) => entry.active)
    const ordered = [
      ...snapshot.filter((entry) => !entry.alwaysLast),
      ...snapshot.filter((entry) => entry.alwaysLast),
    ]
    let timedOut = 0
    let invoked = 0
    const info: ExitInfo = { code, signal, timedOut: 0, listeners: 0 }
    lastInfo = info

    for (const entry of ordered) {
      if (!entry.active) continue
      if (entry.signal !== undefined && entry.signal !== signal) continue
      invoked++
      if (entry.once) {
        entry.active = false
        registrations = registrations.filter((candidate) => candidate !== entry)
      }
      try {
        const result = entry.callback(code, signal, info)
        if (result && typeof (result as Promise<void>).then === 'function') {
          let timer: ReturnType<typeof setTimeout> | undefined
          const deadline = new Promise<'timeout'>((resolve) => {
            timer = setTimeout(() => resolve('timeout'), entry.timeout)
            ;(timer as { unref?: () => void }).unref?.()
          })
          const outcome = await Promise.race([result.then(() => 'done' as const), deadline])
          if (timer) clearTimeout(timer)
          if (outcome === 'timeout') {
            timedOut++
            counters.timeouts++
          }
        }
        counters.invocations++
      } catch {
        counters.errors++
      }
    }

    info.timedOut = timedOut
    info.listeners = invoked
    lastInfo = info
    emitting = false
    return info
  }

  const load = () => {
    if (loaded) return
    loaded = true
    const exitHandler = (code: number) => {
      void emit(code ?? 0, null)
    }
    handlers.set('exit', exitHandler as (...args: unknown[]) => void)
    process.on('exit', exitHandler)
    for (const signal of signals) {
      const handler = () => {
        void emit(null, signal).then(() => {
          if (handlers.get('reraise') === undefined) return
          process.removeListener(signal, handler)
          try {
            process.kill(process.pid, signal)
          } catch {
            process.exitCode = 128
          }
        })
      }
      handlers.set(signal, handler)
      process.on(signal, handler)
    }
    handlers.set('reraise', () => {})
  }

  const unload = () => {
    if (!loaded) return
    loaded = false
    const exitHandler = handlers.get('exit')
    if (exitHandler) process.removeListener('exit', exitHandler as (code: number) => void)
    for (const signal of signals) {
      const handler = handlers.get(signal)
      if (handler) process.removeListener(signal, handler as () => void)
    }
    handlers.clear()
  }

  const reset = () => {
    registrations = []
    lastInfo = { code: null, signal: null, timedOut: 0, listeners: 0 }
    counters.emissions = 0
    counters.invocations = 0
    counters.errors = 0
    counters.timeouts = 0
    counters.registered = 0
  }

  return {
    onExit,
    emit,
    load,
    unload,
    reset,
    count: () => registrations.filter((entry) => entry.active).length,
    signals: () => signals,
    metrics: () => ({ ...counters }),
  }
}

const global = createEmitter()

/** Register a hook on the process-wide emitter. Returns an unsubscribe function. */
export const onExit = (callback: ExitCallback, options?: HookOptions): (() => void) => global.onExit(callback, options)

/** Install `exit`/signal handlers on the process. Idempotent. */
export const load = (): void => global.load()

/** Remove the process handlers (listeners are kept). */
export const unload = (): void => global.unload()

/** Drop every listener and counter. Handlers stay installed if `load()` ran. */
export const reset = (): void => global.reset()

/** Number of active listeners. */
export const count = (): number => global.count()

/** Signals handled by the global emitter. */
export const signals = (): readonly ExitSignal[] => global.signals()

export const metrics = (): EmitterMetrics => global.metrics()

/** Invoke the global listeners without touching the process. */
export const emitExit = (code: number | null = 0, signal: ExitSignal | null = null): Promise<ExitInfo> =>
  global.emit(code, signal)
