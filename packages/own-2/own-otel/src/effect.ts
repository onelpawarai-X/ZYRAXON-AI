// Copyright (c) 2026 onelpawarai. All rights reserved.

/** Effect bridge: adapts own-effect tracers/effects onto the OTel tracer. */

import { makeEffect, type Effect as EffectType, type Exit, type RuntimeContext, type Tracer as EffectTracer, type Span as EffectSpan } from "@zyraxon-ai/own-effect"
import type { Span, Tracer } from "./tracer.ts"

/** An own-effect `Tracer` implementation backed by the OTel tracer. */
export function effectTracerFromOtel(tracer: Tracer): EffectTracer {
  const finished: EffectSpan[] = []
  return {
    get finishedSpans() {
      return finished
    },
    span(name: string, attributes: Record<string, unknown> = {}): EffectSpan {
      const span = tracer.startSpan(name, {
        attributes: Object.fromEntries(
          Object.entries(attributes).filter(([, value]) =>
            ["string", "number", "boolean"].includes(typeof value) || value === null,
          ),
        ) as Record<string, string | number | boolean | null>,
      })
      const events: Array<{ name: string; at: number; attributes?: Record<string, unknown> }> = []
      let status: { code: "unset" | "ok" | "error"; message?: string } = { code: "unset" }
      const effectSpan: EffectSpan = {
        name,
        traceId: span.traceId,
        spanId: span.spanId,
        startTime: Date.now(),
        attributes,
        events,
        get status() {
          return status
        },
        setAttribute(key, value) {
          attributes[key] = value
          span.setAttribute(key, value as string | number | boolean | null)
        },
        addEvent(eventName, eventAttributes) {
          events.push({ name: eventName, at: Date.now(), attributes: eventAttributes })
          span.addEvent(
            eventName,
            Object.fromEntries(
              Object.entries(eventAttributes ?? {}).filter(([, value]) => ["string", "number", "boolean"].includes(typeof value)),
            ) as Record<string, string | number | boolean>,
          )
        },
        setStatus(next, message) {
          status = message ? { code: next, message } : { code: next }
          span.setStatus(next, message)
        },
        end() {
          span.end()
          finished.push(effectSpan)
        },
      }
      return effectSpan
    },
  }
}

/**
 * Wraps an own-effect effect in an OTel span, recording failures on both sides.
 * The returned effect keeps the original error channel intact.
 */
export function withOtelSpan<A, E, R>(
  tracer: Tracer,
  name: string,
  effect: EffectType<A, E, R>,
  attributes: Record<string, string | number | boolean> = {},
): EffectType<A, E, R> {
  return makeEffect<A, E, R>(async (ctx: RuntimeContext): Promise<Exit<A, E>> => {
    const span = tracer.startSpan(name, { attributes })
    try {
      const exit = await effect.run(ctx)
      if (exit._tag === "Success") span.setStatus("ok")
      else span.setStatus("error", "effect failed")
      return exit
    } catch (error) {
      span.recordException(error)
      span.setStatus("error", error instanceof Error ? error.message : String(error))
      throw error
    } finally {
      span.end()
    }
  })
}

/** Runs a promise-returning function inside a span and returns its result. */
export function traced<A>(tracer: Tracer, name: string, fn: (span: Span) => Promise<A> | A, attributes: Record<string, string | number | boolean> = {}): Promise<A> {
  return tracer.withSpan(name, fn, { attributes })
}
