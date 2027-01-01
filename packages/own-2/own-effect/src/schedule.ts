// Copyright (c) 2027 onelpawarai. All rights reserved.

import { Exit } from "./core.ts"
import { makeEffect } from "./effect.ts"
import type { Effect, RetryOptions } from "./types.ts"

export interface ScheduleStep<Out> {
  delay: number
  output: Out
}

/** Recurrence policy: returns the next delay/output, or undefined to stop. */
export interface Schedule<Out = number, In = unknown> {
  readonly _Out: (_: never) => Out
  step(attempt: number, input: In): ScheduleStep<Out> | undefined
}

export function makeSchedule<Out = number, In = unknown>(
  step: (attempt: number, input: In) => ScheduleStep<Out> | undefined,
): Schedule<Out, In> {
  return { _Out: () => undefined as unknown as Out, step }
}

export const Schedule = {
  /** Exponential backoff: `base * factor^attempt`, capped at `max`. */
  exponential(options: { baseMs?: number; factor?: number; maxMs?: number; jitter?: boolean } = {}): Schedule<number> {
    const base = options.baseMs ?? 50
    const factor = options.factor ?? 2
    const max = options.maxMs ?? 30_000
    return makeSchedule((attempt) => {
      const raw = Math.min(base * factor ** attempt, max)
      const delay = options.jitter ? Math.round(raw / 2 + Math.random() * (raw / 2)) : raw
      return { delay, output: delay }
    })
  },

  spaced(ms: number): Schedule<number> {
    return makeSchedule((attempt) => ({ delay: ms, output: attempt }))
  },

  recurs(times: number): Schedule<number> {
    return makeSchedule((attempt) => (attempt >= times ? undefined : { delay: 0, output: attempt }))
  },

  /** Stops once the output exceeds `max`. */
  upTo<Out extends number>(schedule: Schedule<Out>, max: number): Schedule<Out> {
    return makeSchedule((attempt, input) => {
      const next = schedule.step(attempt, input)
      return next && next.output <= max ? next : undefined
    })
  },

  /** Stops when the predicate rejects the output. */
  whileOutput<Out>(schedule: Schedule<Out>, predicate: (output: Out) => boolean): Schedule<Out> {
    return makeSchedule((attempt, input) => {
      const next = schedule.step(attempt, input)
      return next && predicate(next.output) ? next : undefined
    })
  },

  /** Stops when the predicate rejects the failure input. */
  whileInput<In>(schedule: Schedule<number, In>, predicate: (input: In) => boolean): Schedule<number, In> {
    return makeSchedule((attempt, input) => (predicate(input) ? schedule.step(attempt, input) : undefined))
  },

  /** Intersects two schedules: both must continue, delay is the maximum. */
  both<A, B, In>(left: Schedule<A, In>, right: Schedule<B, In>): Schedule<[A, B], In> {
    return makeSchedule((attempt, input) => {
      const l = left.step(attempt, input)
      const r = right.step(attempt, input)
      if (!l || !r) return undefined
      return { delay: Math.max(l.delay, r.delay), output: [l.output, r.output] }
    })
  },

  /** Union of two schedules: continues while either continues, minimum delay. */
  either<A, B, In>(left: Schedule<A, In>, right: Schedule<B, In>): Schedule<A | B, In> {
    return makeSchedule((attempt, input) => {
      const l = left.step(attempt, input)
      const r = right.step(attempt, input)
      if (!l && !r) return undefined
      if (!l) return r as ScheduleStep<A | B>
      if (!r) return l as ScheduleStep<A | B>
      return (l.delay <= r.delay ? l : r) as ScheduleStep<A | B>
    })
  },
}

/** Retries `self` following `schedule`, feeding each failure into the schedule. */
export const retryWithSchedule = <A, E, R>(self: Effect<A, E, R>, schedule: Schedule<number, E>): Effect<A, E, R> =>
  makeEffect(async (ctx) => {
    let attempt = 0
    for (;;) {
      const exit = await self.run(ctx)
      if (Exit.isSuccess(exit)) return exit
      const failure = Exit.isFailure(exit) ? exit.cause : undefined
      const error = failure && failure._tag === "Fail" ? failure.error : undefined
      const next = schedule.step(attempt, error as E)
      if (!next) return exit
      if (next.delay > 0) {
        try {
          await ctx.clock.sleep(next.delay, ctx.signal)
        } catch {
          return Exit.interrupt(ctx.fiberId)
        }
      }
      if (ctx.signal?.aborted) return Exit.interrupt(ctx.fiberId)
      attempt++
    }
  })

/** Repeats `self` following `schedule`, returning the last successful value. */
export const repeatWithSchedule = <A, E, R>(self: Effect<A, E, R>, schedule: Schedule<number, A>): Effect<A, E, R> =>
  makeEffect(async (ctx) => {
    let attempt = 0
    for (;;) {
      const exit = await self.run(ctx)
      if (!Exit.isSuccess(exit)) return exit
      const next = schedule.step(attempt, exit.value)
      if (!next) return exit
      if (next.delay > 0) {
        try {
          await ctx.clock.sleep(next.delay, ctx.signal)
        } catch {
          return Exit.interrupt(ctx.fiberId)
        }
      }
      attempt++
    }
  })

/** Retry options derived from a Schedule, for `Effect.retry`. */
export function scheduleToRetryOptions(schedule: Schedule<number, unknown>, maxAttempts = 10): RetryOptions {
  return {
    times: maxAttempts,
    delayMs: schedule.step(0, undefined)?.delay ?? 0,
    factor: 2,
  }
}
