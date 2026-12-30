// Copyright (c) 2026 onelpawarai. All rights reserved.

import { randomSpanId, randomTraceId } from '@zyraxon-ai/own-otel-api'
import type { Clock, IdGenerator } from './types.ts'

/** Wall clock with monotonic-ish high resolution pairs. */
export const systemClock: Clock = {
  now: () => Date.now(),
  hrTime: () => {
    const ms = performance.timeOrigin + performance.now()
    const seconds = Math.floor(ms / 1000)
    const nanos = Math.round((ms - seconds * 1000) * 1e6)
    return [seconds, nanos]
  },
}

export function hrTimeToMillis(hrTime: [number, number]): number {
  return hrTime[0] * 1000 + hrTime[1] / 1e6
}

export function millisToHrTime(millis: number): [number, number] {
  const seconds = Math.floor(millis / 1000)
  const nanos = Math.round((millis - seconds * 1000) * 1e6)
  return [seconds, nanos]
}

export const defaultIdGenerator: IdGenerator = {
  generateTraceId: randomTraceId,
  generateSpanId: randomSpanId,
}

/** Deterministic generator for tests and replay. */
export function sequentialIdGenerator(start = 1): IdGenerator {
  let counter = start
  return {
    generateTraceId: () => counter.toString(16).padStart(32, '0'),
    generateSpanId: () => (counter++).toString(16).padStart(16, '0'),
  }
}

export interface ManualClock extends Clock {
  advance(millis: number): void
  set(millis: number): void
}

/** Clock you can move by hand; used by batch processors and tests. */
export function manualClock(start = 0): ManualClock {
  let current = start
  return {
    now: () => current,
    hrTime: () => millisToHrTime(current),
    advance: (millis) => {
      current += millis
    },
    set: (millis) => {
      current = millis
    },
  }
}
