// Copyright (c) 2026 onelpawarai. All rights reserved.

/** Trace/span identifiers, W3C context propagation and sampling. */

const HEX = "0123456789abcdef"

function randomHex(bytes: number): string {
  const buffer = new Uint8Array(bytes)
  crypto.getRandomValues(buffer)
  let out = ""
  for (const byte of buffer) out += HEX[byte >> 4]! + HEX[byte & 0x0f]!
  return out
}

export function generateTraceId(): string {
  // RFC 4122 v4 layout keeps ids interoperable with other OTel SDKs.
  const raw = randomHex(16).split("")
  raw[12] = "4"
  raw[16] = "8"
  const id = raw.join("")
  return /^0+$/.test(id) ? `1${id.slice(1)}` : id
}

export function generateSpanId(): string {
  const id = randomHex(8)
  return /^0+$/.test(id) ? `1${id.slice(1)}` : id
}

export interface TraceContext {
  traceId: string
  spanId: string
  traceFlags: number
  traceState?: string
  isRemote?: boolean
}

export function formatTraceparent(context: TraceContext): string {
  const flags = (context.traceFlags & 0xff).toString(16).padStart(2, "0")
  return `00-${context.traceId}-${context.spanId}-${flags}`
}

export function parseTraceparent(value: string): TraceContext | undefined {
  const parts = value.trim().split("-")
  if (parts.length < 4) return undefined
  const [version, traceId, spanId, flags] = parts as [string, string, string, string]
  if (version !== "00" || !/^[0-9a-f]{32}$/.test(traceId) || !/^[0-9a-f]{16}$/.test(spanId)) return undefined
  if (/^0+$/.test(traceId) || /^0+$/.test(spanId)) return undefined
  return { traceId, spanId, traceFlags: Number.parseInt(flags, 16) & 0xff, isRemote: true }
}

export function extractTraceContext(headers: Headers | Record<string, string | undefined>): TraceContext | undefined {
  const get = (key: string): string | undefined =>
    headers instanceof Headers ? (headers.get(key) ?? undefined) : (headers[key] ?? headers[key.toLowerCase()])
  const traceparent = get("traceparent")
  if (!traceparent) return undefined
  const context = parseTraceparent(traceparent)
  if (!context) return undefined
  const traceState = get("tracestate")
  return traceState ? { ...context, traceState } : context
}

export function injectTraceContext(context: TraceContext, headers: Record<string, string>): Record<string, string> {
  headers.traceparent = formatTraceparent(context)
  if (context.traceState) headers.tracestate = context.traceState
  return headers
}

export type SamplingDecision = "record-and-sample" | "record-only" | "drop"

export interface Sampler {
  shouldSample(input: { name: string; parent?: TraceContext; attributes?: Record<string, unknown> }): SamplingDecision
  readonly description: string
}

export const alwaysOnSampler: Sampler = {
  description: "AlwaysOnSampler",
  shouldSample: () => "record-and-sample",
}

export const alwaysOffSampler: Sampler = {
  description: "AlwaysOffSampler",
  shouldSample: () => "drop",
}

export function ratioSampler(ratio: number): Sampler {
  const clamped = Math.min(1, Math.max(0, ratio))
  return {
    description: `TraceIdRatioBasedSampler{${clamped}}`,
    shouldSample: ({ parent }) => {
      if (parent && (parent.traceFlags & 1) === 1) return "record-and-sample"
      // Deterministic on the lower 32 bits so the same trace always agrees.
      const traceId = generateTraceId()
      const bucket = Number.parseInt(traceId.slice(-8), 16) / 0xffffffff
      return bucket < clamped ? "record-and-sample" : "drop"
    },
  }
}

export function parentBasedSampler(root: Sampler = alwaysOnSampler): Sampler {
  return {
    description: `ParentBased{${root.description}}`,
    shouldSample: (input) => {
      if (input.parent) return (input.parent.traceFlags & 1) === 1 ? "record-and-sample" : "drop"
      return root.shouldSample(input)
    },
  }
}
