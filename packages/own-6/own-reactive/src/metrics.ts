// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Runtime counters used for devtools and performance assertions. */
export interface ReactiveMetrics {
  signals: number
  computations: number
  memos: number
  effects: number
  updates: number
  runs: number
  batches: number
  flushes: number
  dirtyMarks: number
  disposals: number
  errors: number
  maxQueue: number
  lastFlushSize: number
  flushTimeMs: number
  maxRunTimeMs: number
}

const zero = (): ReactiveMetrics => ({
  signals: 0,
  computations: 0,
  memos: 0,
  effects: 0,
  updates: 0,
  runs: 0,
  batches: 0,
  flushes: 0,
  dirtyMarks: 0,
  disposals: 0,
  errors: 0,
  maxQueue: 0,
  lastFlushSize: 0,
  flushTimeMs: 0,
  maxRunTimeMs: 0,
})

const counters: ReactiveMetrics = zero()

/** Live counter object. Mutated in place by the runtime; never exposed directly. */
export const metrics = counters

/** Point-in-time copy of every counter. */
export function reactiveMetrics(): ReactiveMetrics {
  return { ...counters }
}

/** Zero every counter (useful between test cases and measurement windows). */
export function resetReactiveMetrics(): void {
  Object.assign(counters, zero())
}

export type ReactiveEventType = 'create' | 'update' | 'run' | 'dispose' | 'error' | 'flush'

export interface ReactiveEvent {
  type: ReactiveEventType
  id: number
  kind?: string
  name?: string | undefined
  value?: unknown
  error?: unknown
  size?: number
}

export type DevtoolsHook = (event: ReactiveEvent) => void

let hook: DevtoolsHook | null = null

/** Install (or clear) a devtools listener. Hook failures never break the runtime. */
export function setDevtoolsHook(fn: DevtoolsHook | null): void {
  hook = fn
}

export function emit(event: ReactiveEvent): void {
  if (!hook) return
  try {
    hook(event)
  } catch {
    // A misbehaving devtools hook must not corrupt the graph.
  }
}
