// Copyright (c) 2027 onelpawarai. All rights reserved.

export type HeaderInput = Record<string, string | undefined | null> | Array<[string, string]> | Headers

export function normalizeHeaders(input?: HeaderInput): Record<string, string> {
  const out: Record<string, string> = {}
  if (!input) return out
  if (typeof Headers !== "undefined" && input instanceof Headers) {
    input.forEach((value, key) => {
      out[key] = value
    })
    return out
  }
  if (Array.isArray(input)) {
    for (const [key, value] of input) out[key.toLowerCase()] = value
    return out
  }
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined || value === null) continue
    out[key.toLowerCase()] = String(value)
  }
  return out
}

export function getHeader(headers: Record<string, string>, name: string): string | undefined {
  const target = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) if (key.toLowerCase() === target) return value
  return undefined
}

export function mergeHeaders(...sources: Array<HeaderInput | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const source of sources) {
    for (const [key, value] of Object.entries(normalizeHeaders(source))) {
      if (value === "") delete out[key]
      else out[key] = value
    }
  }
  return out
}

export function runtimeVersion(): string {
  const bun = (globalThis as { Bun?: { version: string } }).Bun
  if (bun?.version) return `bun/${bun.version}`
  const proc = (globalThis as { process?: { version?: string; platform?: string; arch?: string } }).process
  if (proc?.version) return `node/${proc.version.replace(/^v/, "")}`
  return "unknown/0"
}

export function buildUserAgent(parts: Array<string | undefined>): string {
  return [...parts.filter((part): part is string => Boolean(part)), `runtime/${runtimeVersion()}`].join(" ")
}

export interface RateLimitHeaders {
  limit?: number
  remaining?: number
  resetAt?: Date
  retryAfterMs?: number
  /** Provider bucket name when the API reports several (Anthropic). */
  scope?: string
}

function toNumber(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

/** Parses Retry-After (seconds or HTTP-date) into milliseconds. */
export function parseRetryAfter(value: string | undefined, now = Date.now()): number | undefined {
  if (!value) return undefined
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(value)
  if (Number.isNaN(date)) return undefined
  return Math.max(0, date - now)
}

export function parseRateLimitHeaders(headers: Record<string, string>, now = Date.now()): RateLimitHeaders {
  const get = (name: string) => getHeader(headers, name)
  const retryAfterMs = parseRetryAfter(get("retry-after"), now)
  const limit = toNumber(get("x-ratelimit-limit-requests") ?? get("ratelimit-limit") ?? get("anthropic-ratelimit-requests-limit") ?? get("x-ratelimit-limit"))
  const remaining = toNumber(
    get("x-ratelimit-remaining-requests") ?? get("ratelimit-remaining") ?? get("anthropic-ratelimit-requests-remaining") ?? get("x-ratelimit-remaining"),
  )
  const resetRaw =
    get("x-ratelimit-reset-requests") ??
    get("ratelimit-reset") ??
    get("anthropic-ratelimit-requests-reset") ??
    get("x-ratelimit-reset")
  let resetAt: Date | undefined
  if (resetRaw) {
    const asNumber = Number(resetRaw)
    if (Number.isFinite(asNumber)) {
      // Values above 1e12 are epoch millis; below are seconds; small ones are durations ("1s", "100ms").
      resetAt = new Date(asNumber > 1e12 ? asNumber : asNumber > 1e9 ? asNumber * 1000 : now + asNumber * 1000)
    } else {
      const duration = /^(\d+(?:\.\d+)?)(ms|s|m|h)$/.exec(resetRaw.trim())
      if (duration) {
        const amount = Number(duration[1])
        const unit = duration[2]
        const factor = unit === "ms" ? 1 : unit === "s" ? 1000 : unit === "m" ? 60_000 : 3_600_000
        resetAt = new Date(now + amount * factor)
      } else {
        const parsed = Date.parse(resetRaw)
        if (!Number.isNaN(parsed)) resetAt = new Date(parsed)
      }
    }
  }
  return { limit, remaining, resetAt, retryAfterMs }
}

export function encodeBasicAuth(username: string, password: string): string {
  const bytes = new TextEncoder().encode(`${username}:${password}`)
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `Basic ${btoa(binary)}`
}

export function encodeBearer(token: string): string {
  return `Bearer ${token}`
}
