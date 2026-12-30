// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Millisecond conversion: parse human durations into milliseconds and format
 * milliseconds back into human durations.
 *
 * Extends the classic `ms` package with compound inputs ("1h 30m"), a
 * structured decomposition API (`toParts`), and explicit validation helpers.
 */

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const WEEK = 7 * DAY
const YEAR = 365.25 * DAY

export const UNITS = { ms: 1, s: SECOND, m: MINUTE, h: HOUR, d: DAY, w: WEEK, y: YEAR } as const

export type Unit = keyof typeof UNITS
export type MsInput = string | number | null | undefined

export interface MsOptions {
  /** Use long unit names ("2 minutes" instead of "2m"). */
  long?: boolean
}

const UNIT_VALUES: Record<string, number> = {
  ms: 1,
  msec: 1,
  msecs: 1,
  millisecond: 1,
  milliseconds: 1,
  s: SECOND,
  sec: SECOND,
  secs: SECOND,
  second: SECOND,
  seconds: SECOND,
  m: MINUTE,
  min: MINUTE,
  mins: MINUTE,
  minute: MINUTE,
  minutes: MINUTE,
  h: HOUR,
  hr: HOUR,
  hrs: HOUR,
  hour: HOUR,
  hours: HOUR,
  d: DAY,
  day: DAY,
  days: DAY,
  w: WEEK,
  week: WEEK,
  weeks: WEEK,
  y: YEAR,
  yr: YEAR,
  yrs: YEAR,
  year: YEAR,
  years: YEAR,
}

const LONG_NAMES: Record<Unit, [string, string]> = {
  y: ["year", "years"],
  w: ["week", "weeks"],
  d: ["day", "days"],
  h: ["hour", "hours"],
  m: ["minute", "minutes"],
  s: ["second", "seconds"],
  ms: ["millisecond", "milliseconds"],
}

const NUMBER_ONLY = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i
const COMPOUND_PART = /(\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?\s*([a-z]+)/gi
const MAGNITUDE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i

function overflow(value: number): number {
  if (!Number.isFinite(value)) return value
  return Math.abs(value) > Number.MAX_SAFE_INTEGER ? (value < 0 ? -Infinity : Infinity) : value
}

function parseCompound(input: string): number | undefined {
  let str = input.trim()
  if (!str) return undefined
  let sign = 1
  if (str[0] === "+" || str[0] === "-") {
    if (str[0] === "-") sign = -1
    str = str.slice(1).trim()
    if (!str) return undefined
  }

  COMPOUND_PART.lastIndex = 0
  let total = 0
  let consumed = 0
  let matched = false
  for (;;) {
    const match = COMPOUND_PART.exec(str)
    if (!match) break
    const between = str.slice(consumed, match.index)
    if (between.trim()) return undefined
    const unit = UNIT_VALUES[match[2]!.toLowerCase()]
    if (unit === undefined) return undefined
    total += Number(match[1]) * unit
    consumed = match.index + match[0].length
    matched = true
  }
  if (!matched || str.slice(consumed).trim()) return undefined
  return overflow(sign * Math.round(total))
}

/** Parses a duration into milliseconds. Returns `undefined` for invalid input. */
export function parse(value: MsInput): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined
  if (typeof value !== "string") return undefined
  const str = value.trim()
  if (!str) return undefined
  if (NUMBER_ONLY.test(str)) {
    const num = Number(str)
    return Number.isFinite(num) ? num : undefined
  }
  return parseCompound(str)
}

/** Formats milliseconds into a human duration. Returns `undefined` for invalid input. */
export function format(value: number, options: MsOptions = {}): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined
  const abs = Math.abs(value)
  const sign = value < 0 ? "-" : ""

  const ordered: Unit[] = ["y", "w", "d", "h", "m", "s", "ms"]
  for (const unit of ordered) {
    const size = UNITS[unit]
    if (abs >= size || unit === "ms") {
      const amount = Math.round(abs / size)
      if (options.long) {
        const [singular, plural] = LONG_NAMES[unit]
        return `${sign}${amount} ${amount === 1 ? singular : plural}`
      }
      return `${sign}${amount}${unit}`
    }
  }
  return undefined
}

export interface DurationParts {
  years: number
  weeks: number
  days: number
  hours: number
  minutes: number
  seconds: number
  milliseconds: number
  total: number
  negative: boolean
}

/** Decomposes milliseconds into calendar-ish parts (years are 365.25 days). */
export function toParts(value: MsInput): DurationParts | undefined {
  const total = parse(value)
  if (total === undefined || !Number.isFinite(total)) return undefined
  let remaining = Math.abs(total)
  const take = (size: number): number => {
    const count = Math.floor(remaining / size)
    remaining -= count * size
    return count
  }
  const years = take(YEAR)
  const weeks = take(WEEK)
  const days = take(DAY)
  const hours = take(HOUR)
  const minutes = take(MINUTE)
  const seconds = take(SECOND)
  return {
    years,
    weeks,
    days,
    hours,
    minutes,
    seconds,
    milliseconds: remaining,
    total,
    negative: total < 0,
  }
}

/** Formats a parts object back into a compact duration ("1h 30m"). */
export function fromParts(parts: Partial<DurationParts>): string {
  const chunks: string[] = []
  const push = (amount: number | undefined, unit: Unit) => {
    if (amount) chunks.push(`${amount}${unit}`)
  }
  push(parts.years, "y")
  push(parts.weeks, "w")
  push(parts.days, "d")
  push(parts.hours, "h")
  push(parts.minutes, "m")
  push(parts.seconds, "s")
  push(parts.milliseconds, "ms")
  if (!chunks.length) return "0ms"
  return `${parts.negative ? "-" : ""}${chunks.join(" ")}`
}

export function isValid(value: MsInput): boolean {
  return parse(value) !== undefined
}

export function toSeconds(value: MsInput): number | undefined {
  const ms = parse(value)
  return ms === undefined ? undefined : ms / SECOND
}

export function toMinutes(value: MsInput): number | undefined {
  const ms = parse(value)
  return ms === undefined ? undefined : ms / MINUTE
}

export interface Ms {
  (value: MsInput, options?: MsOptions): number | string | undefined
  parse: typeof parse
  format: typeof format
  toParts: typeof toParts
  fromParts: typeof fromParts
  isValid: typeof isValid
  toSeconds: typeof toSeconds
  toMinutes: typeof toMinutes
  UNITS: typeof UNITS
}

/**
 * Dual-mode helper: numbers are formatted, strings are parsed — exactly like
 * the original `ms`, with the richer helpers attached as properties.
 */
const ms = ((value: MsInput, options?: MsOptions): number | string | undefined => {
  if (typeof value === "string" && !MAGNITUDE.test(value.trim())) return parse(value)
  if (typeof value === "number" || (typeof value === "string" && MAGNITUDE.test(value.trim()))) {
    const numeric = typeof value === "number" ? value : Number(value.trim())
    return format(numeric, options)
  }
  return parse(value)
}) as Ms

ms.parse = parse
ms.format = format
ms.toParts = toParts
ms.fromParts = fromParts
ms.isValid = isValid
ms.toSeconds = toSeconds
ms.toMinutes = toMinutes
ms.UNITS = UNITS

export default ms
