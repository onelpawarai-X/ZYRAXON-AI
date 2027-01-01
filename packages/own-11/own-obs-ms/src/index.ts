// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Duration parsing and formatting.
 *
 * The parser accepts the short (`1.5h`) and long (`1 hour 30 minutes`) forms,
 * numbers, numeric strings and clock strings (`01:02:03.500`). Formatting picks
 * the largest unit that keeps the value readable and never loses the sign.
 */

export type Unit = 'y' | 'w' | 'd' | 'h' | 'm' | 's' | 'ms'

interface UnitSpec {
  readonly unit: Unit
  readonly ms: number
  readonly short: string
  readonly long: string
  readonly plurals: readonly string[]
}

const YEAR = 365.25 * 24 * 60 * 60 * 1000
const WEEK = 7 * 24 * 60 * 60 * 1000

/** Ordered from the largest unit to the smallest. */
export const UNITS: readonly UnitSpec[] = [
  { unit: 'y', ms: YEAR, short: 'y', long: 'year', plurals: ['years', 'yr', 'yrs', 'year', 'years'] },
  { unit: 'w', ms: WEEK, short: 'w', long: 'week', plurals: ['weeks', 'week', 'wks', 'wk'] },
  { unit: 'd', ms: 24 * 60 * 60 * 1000, short: 'd', long: 'day', plurals: ['days', 'day'] },
  { unit: 'h', ms: 60 * 60 * 1000, short: 'h', long: 'hour', plurals: ['hours', 'hour', 'hrs', 'hr', 'h'] },
  { unit: 'm', ms: 60 * 1000, short: 'm', long: 'minute', plurals: ['minutes', 'minute', 'mins', 'min', 'm'] },
  { unit: 's', ms: 1000, short: 's', long: 'second', plurals: ['seconds', 'second', 'secs', 'sec', 's'] },
  {
    unit: 'ms',
    ms: 1,
    short: 'ms',
    long: 'millisecond',
    plurals: ['milliseconds', 'millisecond', 'msecs', 'msec', 'ms'],
  },
]

const UNIT_BY_ALIAS = new Map<string, UnitSpec>()
for (const spec of UNITS) {
  UNIT_BY_ALIAS.set(spec.short.toLowerCase(), spec)
  UNIT_BY_ALIAS.set(spec.long.toLowerCase(), spec)
  UNIT_BY_ALIAS.set(spec.long.toLowerCase() + 's', spec)
  for (const plural of spec.plurals) UNIT_BY_ALIAS.set(plural.toLowerCase(), spec)
}
UNIT_BY_ALIAS.set('msec', UNIT_BY_ALIAS.get('ms')!)
UNIT_BY_ALIAS.set('msecs', UNIT_BY_ALIAS.get('ms')!)

export class DurationParseError extends Error {
  override readonly name = 'DurationParseError'
  constructor(
    readonly input: unknown,
    readonly reason: string,
  ) {
    super(`invalid duration ${JSON.stringify(input)}: ${reason}`)
  }
}

export interface ParseOptions {
  /** Unit applied to bare numbers (default `ms`). */
  unit?: Unit
}

const SINGLE = /^(-?(?:\d+)?\.?\d+)\s*([a-z]+)?$/i
const CLOCK = /^(-)?(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/
const SEGMENT = /(-?(?:\d+)?\.?\d+)\s*([a-z]+)/gi

function unitFromAlias(alias: string | undefined): UnitSpec | undefined {
  if (!alias) return undefined
  return UNIT_BY_ALIAS.get(alias.toLowerCase())
}

/** Parse a clock string (`hh:mm:ss.SSS`, `mm:ss`, `ss`) into milliseconds. */
export function parseClock(value: string): number {
  const match = CLOCK.exec(value.trim())
  if (!match) throw new DurationParseError(value, 'not a clock string')
  const sign = match[1] === '-' ? -1 : 1
  const hours = match[2] ? Number(match[2]) : 0
  const minutes = Number(match[3])
  const seconds = Number(match[4])
  const millis = match[5] ? Number(match[5].padEnd(3, '0')) : 0
  if (minutes > 59 || seconds > 59) throw new DurationParseError(value, 'minutes and seconds must be < 60')
  return sign * ((hours * 60 + minutes) * 60 * 1000 + seconds * 1000 + millis)
}

/** Parse a duration into milliseconds. Throws `DurationParseError` on bad input. */
export function parse(value: string | number, options: ParseOptions = {}): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new DurationParseError(value, 'not a finite number')
    return value
  }
  if (typeof value !== 'string') throw new DurationParseError(value, 'expected string or number')
  const input = value.trim()
  if (input === '') throw new DurationParseError(value, 'empty string')

  if (input.includes(':')) return parseClock(input)

  const single = SINGLE.exec(input)
  if (!single) {
    const total = parseSegments(input)
    if (total === undefined) throw new DurationParseError(value, 'unrecognised format')
    return total
  }
  const amount = Number(single[1])
  if (!Number.isFinite(amount)) throw new DurationParseError(value, 'not a finite number')
  const spec = unitFromAlias(single[2])
  if (single[2] && !spec) throw new DurationParseError(value, `unknown unit "${single[2]}"`)
  return amount * (spec?.ms ?? UNIT_BY_ALIAS.get(options.unit ?? 'ms')!.ms)
}

function parseSegments(input: string): number | undefined {
  let total = 0
  let consumed = 0
  let matched = false
  SEGMENT.lastIndex = 0
  for (let match = SEGMENT.exec(input); match; match = SEGMENT.exec(input)) {
    const spec = unitFromAlias(match[2])
    if (!spec) return undefined
    total += Number(match[1]) * spec.ms
    consumed += match[0].length
    matched = true
    while (input[consumed] === ' ' || input[consumed] === ',') consumed++
  }
  if (!matched) return undefined
  return consumed >= input.length - 1 ? total : undefined
}

/** Like {@link parse} but returns `fallback` instead of throwing. */
export function parseSafe(value: unknown, fallback = 0): number {
  try {
    if (typeof value === 'string' || typeof value === 'number') return parse(value)
    return fallback
  } catch {
    return fallback
  }
}

function pluralize(amount: number, spec: UnitSpec, long: boolean): string {
  const rounded = round(amount)
  if (!long) return `${rounded}${spec.short}`
  const word = Math.abs(rounded) === 1 ? spec.long : spec.long + 's'
  return `${rounded} ${word}`
}

function round(value: number): number {
  const abs = Math.abs(value)
  if (abs >= 100) return Math.round(value)
  if (abs >= 10) return Math.round(value * 10) / 10
  return Math.round(value * 100) / 100
}

export interface FormatOptions {
  /** Use long unit names (`1 second` instead of `1s`). */
  long?: boolean
  /** Force a specific unit instead of picking the largest one. */
  unit?: Unit
  /** Round to whole numbers only. */
  integer?: boolean
}

/** Format milliseconds using the largest unit that yields a value >= 1. */
export function format(value: number, options: FormatOptions = {}): string {
  if (!Number.isFinite(value)) throw new DurationParseError(value, 'not a finite number')
  const forced = options.unit ? UNITS.find((spec) => spec.unit === options.unit) : undefined
  if (forced) {
    const amount = value / forced.ms
    return pluralize(options.integer ? Math.round(amount) : amount, forced, options.long ?? false)
  }
  const abs = Math.abs(value)
  for (const spec of UNITS) {
    if (abs >= spec.ms || spec.unit === 'ms') {
      const amount = value / spec.ms
      return pluralize(options.integer ? Math.round(amount) : amount, spec, options.long ?? false)
    }
  }
  return pluralize(value, UNITS[UNITS.length - 1]!, options.long ?? false)
}

/** `hh:mm:ss` (with `mm:ss` below an hour and `-` for negative durations). */
export function formatClock(value: number): string {
  const sign = value < 0 ? '-' : ''
  const total = Math.abs(Math.round(value))
  const hours = Math.floor(total / 3_600_000)
  const minutes = Math.floor((total % 3_600_000) / 60_000)
  const seconds = Math.floor((total % 60_000) / 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return hours > 0 ? `${sign}${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${sign}${pad(minutes)}:${pad(seconds)}`
}

export interface HumanizeOptions {
  /** Maximum number of units emitted (default `2`). */
  maxUnits?: number
  /** Separator between units (default `' '`). */
  separator?: string
  /** Long unit names. */
  long?: boolean
  /** Keep trailing zero units (default `false`). */
  keepZero?: boolean
}

/** Compose a duration from its largest units: `90061000` → `1d 1h`. */
export function humanize(value: number, options: HumanizeOptions = {}): string {
  if (!Number.isFinite(value)) throw new DurationParseError(value, 'not a finite number')
  if (value === 0) return options.long ? '0 milliseconds' : '0ms'
  const maxUnits = Math.max(1, options.maxUnits ?? 2)
  const separator = options.separator ?? ' '
  const negative = value < 0
  let remaining = Math.abs(value)
  const parts: string[] = []
  for (const spec of UNITS) {
    if (parts.length >= maxUnits) break
    const amount = Math.floor(remaining / spec.ms)
    if (amount === 0 && !(parts.length === 0 && spec.unit === 'ms')) continue
    if (amount === 0 && parts.length === 0) continue
    remaining -= amount * spec.ms
    parts.push(pluralize(amount, spec, options.long ?? false))
  }
  if (parts.length === 0) parts.push(pluralize(0, UNITS[UNITS.length - 1]!, options.long ?? false))
  return (negative ? '-' : '') + parts.join(separator)
}

/** Sum any mix of durations (`'1h'`, `30 * 60_000`, ...). */
export function sum(...values: Array<string | number>): number {
  let total = 0
  for (const value of values) total += parse(value)
  return total
}

/** Convert milliseconds into a specific unit. */
export function toUnit(value: number, unit: Unit): number {
  const spec = UNITS.find((entry) => entry.unit === unit)
  if (!spec) throw new DurationParseError(unit, 'unknown unit')
  return value / spec.ms
}

export interface DurationParts {
  years: number
  weeks: number
  days: number
  hours: number
  minutes: number
  seconds: number
  milliseconds: number
}

/** Decompose a duration into calendar-ish parts. */
export function parts(value: number): DurationParts {
  let remaining = Math.abs(Math.round(value))
  const take = (size: number) => {
    const amount = Math.floor(remaining / size)
    remaining -= amount * size
    return amount
  }
  return {
    years: take(YEAR),
    weeks: take(WEEK),
    days: take(24 * 60 * 60 * 1000),
    hours: take(60 * 60 * 1000),
    minutes: take(60 * 1000),
    seconds: take(1000),
    milliseconds: remaining,
  }
}

/** Callable facade mirroring the `ms` package: `ms('1h')`, `ms(1000)`. */
export interface MsFunction {
  (value: string | number, options?: ParseOptions & FormatOptions): number | string
  parse: typeof parse
  parseSafe: typeof parseSafe
  format: typeof format
  formatClock: typeof formatClock
  humanize: typeof humanize
  parseClock: typeof parseClock
  sum: typeof sum
  toUnit: typeof toUnit
  parts: typeof parts
  units: typeof UNITS
}

const ms = ((value: string | number, options: ParseOptions & FormatOptions = {}) =>
  typeof value === 'number' ? format(value, options) : parse(value, options)) as MsFunction

ms.parse = parse
ms.parseSafe = parseSafe
ms.format = format
ms.formatClock = formatClock
ms.humanize = humanize
ms.parseClock = parseClock
ms.sum = sum
ms.toUnit = toUnit
ms.parts = parts
ms.units = UNITS

export default ms
