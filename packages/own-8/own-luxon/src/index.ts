// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Immutable date/time library with IANA zone support.
 *
 * Zone offsets come from `Intl.DateTimeFormat` (no bundled tz database).
 * Calendar arithmetic works on wall-clock fields and resolves the result back
 * to an instant with a two-pass offset lookup, so DST transitions behave like
 * a user expects: `plus({ days: 1 })` keeps the same local time.
 */

export const VERSION = "1.0.0"

const MS_PER_MINUTE = 60_000
const MS_PER_HOUR = 3_600_000
const MS_PER_DAY = 86_400_000

// ---------------------------------------------------------------------------
// Zones
// ---------------------------------------------------------------------------

export interface Zone {
  readonly name: string
  readonly type: "iana" | "fixed" | "system"
  readonly isUniversal: boolean
  offsetAt(ms: number): number
  formatOffset(ms: number): string
  equals(other: Zone): boolean
}

const offsetFormatters = new Map<string, Intl.DateTimeFormat>()

function offsetFormatter(zoneName: string): Intl.DateTimeFormat {
  let formatter = offsetFormatters.get(zoneName)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zoneName,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
    offsetFormatters.set(zoneName, formatter)
  }
  return formatter
}

/** A named IANA zone such as `America/New_York`. */
export class IANAZone implements Zone {
  readonly type = "iana" as const
  readonly name: string
  readonly #valid: boolean

  constructor(name: string) {
    this.name = name
    try {
      offsetFormatter(name).format(0)
      this.#valid = true
    } catch {
      this.#valid = false
    }
  }

  static isValidSpecifier(name: string): boolean {
    return new IANAZone(name).isValid
  }

  get isValid(): boolean {
    return this.#valid
  }

  get isUniversal(): boolean {
    return this.name === "UTC" || this.name === "Etc/UTC"
  }

  offsetAt(ms: number): number {
    if (!this.#valid) return 0
    const parts = offsetFormatter(this.name).formatToParts(new Date(ms))
    const values: Record<string, number> = {}
    for (const part of parts) {
      if (part.type !== "literal") values[part.type] = Number(part.value)
    }
    const asUTC = Date.UTC(
      values.year!,
      values.month! - 1,
      values.day!,
      values.hour === 24 ? 0 : values.hour!,
      values.minute!,
      values.second!,
    )
    return Math.round((asUTC - ms) / MS_PER_MINUTE)
  }

  formatOffset(ms: number): string {
    return formatOffsetMinutes(this.offsetAt(ms))
  }

  equals(other: Zone): boolean {
    return other.type === "iana" && other.name === this.name
  }
}

/** A zone with a constant offset, e.g. `UTC+5:30` or `UTC-8`. */
export class FixedOffsetZone implements Zone {
  readonly type = "fixed" as const
  readonly name: string
  readonly #offset: number

  constructor(name: string, offsetMinutes: number) {
    this.name = name
    this.#offset = offsetMinutes
  }

  static instance(offsetMinutes: number): FixedOffsetZone {
    if (offsetMinutes === 0) return FixedOffsetZone.utcInstance
    return new FixedOffsetZone(`UTC${formatOffsetMinutes(offsetMinutes)}`, offsetMinutes)
  }

  static parseSpecifier(specifier: string): FixedOffsetZone | undefined {
    const match = /^UTC(?:([+-])(\d{1,2})(?::?(\d{2}))?)?$/.exec(specifier)
    if (!match) return undefined
    if (!match[1]) return FixedOffsetZone.utcInstance
    const sign = match[1] === "-" ? -1 : 1
    const hours = Number(match[2])
    const minutes = Number(match[3] ?? 0)
    return FixedOffsetZone.instance(sign * (hours * 60 + minutes))
  }

  static readonly utcInstance = new FixedOffsetZone("UTC", 0)

  get isUniversal(): boolean {
    return true
  }

  offsetAt(_ms?: number): number {
    return this.#offset
  }

  formatOffset(_ms?: number): string {
    return formatOffsetMinutes(this.#offset)
  }

  equals(other: Zone): boolean {
    return other.type === "fixed" && other.offsetAt(0) === this.#offset
  }
}

/** The host's local zone. */
export class SystemZone implements Zone {
  readonly type = "system" as const
  readonly name: string
  readonly isUniversal = false

  constructor() {
    this.name = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC"
  }

  offsetAt(ms: number): number {
    return -Math.round(new Date(ms).getTimezoneOffset())
  }

  formatOffset(ms: number): string {
    return formatOffsetMinutes(this.offsetAt(ms))
  }

  equals(other: Zone): boolean {
    return other.type === "system"
  }
}

export const systemZone = new SystemZone()

/** Normalise -0 to 0 so diff results compare equal to literal 0. */
function normalizeZero(value: number): number {
  return value === 0 ? 0 : value
}

export function formatOffsetMinutes(offset: number): string {
  const sign = offset < 0 ? "-" : "+"
  const absolute = Math.abs(offset)
  const hours = String(Math.floor(absolute / 60)).padStart(2, "0")
  const minutes = String(absolute % 60).padStart(2, "0")
  return `${sign}${hours}:${minutes}`
}

export function normalizeZone(input?: string | Zone): Zone {
  if (input === undefined) return Settings.defaultZone
  if (typeof input === "string") {
    const trimmed = input.trim()
    if (trimmed === "local" || trimmed === "system") return systemZone
    if (trimmed === "utc" || trimmed === "UTC" || trimmed === "gmt") return FixedOffsetZone.utcInstance
    const fixed = FixedOffsetZone.parseSpecifier(trimmed)
    if (fixed) return fixed
    const iana = new IANAZone(trimmed)
    if (iana.isValid) return iana
    throw new InvalidZoneError(trimmed)
  }
  return input
}

export class InvalidZoneError extends Error {
  override name = "InvalidZoneError"
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

class SettingsStore {
  defaultZone: Zone = systemZone
  locale = "en-US"
  now: () => number = () => Date.now()
  throwOnInvalid = false
  twoDigitCutoffYear = 49

  reset(): void {
    this.defaultZone = systemZone
    this.locale = "en-US"
    this.now = () => Date.now()
    this.throwOnInvalid = false
    this.twoDigitCutoffYear = 49
  }
}

export const Settings = new SettingsStore()

// ---------------------------------------------------------------------------
// Field helpers
// ---------------------------------------------------------------------------

export interface DateFields {
  year?: number
  month?: number
  day?: number
  hour?: number
  minute?: number
  second?: number
  millisecond?: number
}

export type DurationUnit =
  | "years"
  | "quarters"
  | "months"
  | "weeks"
  | "days"
  | "hours"
  | "minutes"
  | "seconds"
  | "milliseconds"

export type DateTimeUnit = "year" | "quarter" | "month" | "week" | "day" | "hour" | "minute" | "second" | "millisecond"

interface LocalParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  millisecond: number
}

function localParts(ms: number, zone: Zone): LocalParts {
  const shifted = new Date(ms + zone.offsetAt(ms) * MS_PER_MINUTE)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    millisecond: shifted.getUTCMilliseconds(),
  }
}

function localToMillis(parts: LocalParts, zone: Zone): number {
  const naive = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second, parts.millisecond)
  const firstOffset = zone.offsetAt(naive)
  let ms = naive - firstOffset * MS_PER_MINUTE
  const secondOffset = zone.offsetAt(ms)
  if (secondOffset !== firstOffset) ms = naive - secondOffset * MS_PER_MINUTE
  return ms
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function isoWeek(date: Date): { week: number; year: number } {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const dayNumber = (target.getUTCDay() + 6) % 7
  target.setUTCDate(target.getUTCDate() - dayNumber + 3)
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4))
  const firstDayNumber = (firstThursday.getUTCDay() + 6) % 7
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNumber + 3)
  const week = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * MS_PER_DAY))
  return { week, year: target.getUTCFullYear() }
}

function pad(value: number, length = 2): string {
  return String(Math.abs(value)).padStart(length, "0")
}

// ---------------------------------------------------------------------------
// DateTime
// ---------------------------------------------------------------------------

export interface DateTimeOptions {
  readonly zone?: string | Zone
  readonly setZone?: boolean
  readonly locale?: string
}

export interface ToISOOptions {
  readonly includeOffset?: boolean
  readonly suppressMilliseconds?: boolean
  readonly extendedZone?: boolean
}

export class DateTime {
  readonly #ms: number
  readonly zone: Zone
  readonly locale: string
  readonly #invalid: string | null

  private constructor(ms: number, zone: Zone, locale: string, invalid: string | null) {
    this.#ms = ms
    this.zone = zone
    this.locale = locale
    this.#invalid = invalid
    if (invalid && Settings.throwOnInvalid) throw new InvalidDateTimeError(invalid)
  }

  static fromMillis(ms: number, options: DateTimeOptions = {}): DateTime {
    if (!Number.isFinite(ms)) return DateTime.invalid("Invalid milliseconds")
    return new DateTime(ms, normalizeZone(options.zone), options.locale ?? Settings.locale, null)
  }

  static fromJSDate(date: Date, options: DateTimeOptions = {}): DateTime {
    return DateTime.fromMillis(date.getTime(), options)
  }

  static now(): DateTime {
    return DateTime.fromMillis(Settings.now())
  }

  static utc(year?: number, month?: number, day?: number, hour?: number, minute?: number): DateTime {
    if (year === undefined) return DateTime.now().toUTC()
    return DateTime.fromObject(
      { year, month: month ?? 1, day: day ?? 1, hour: hour ?? 0, minute: minute ?? 0 },
      { zone: "utc" },
    )
  }

  static local(year?: number, month?: number, day?: number, hour?: number, minute?: number): DateTime {
    if (year === undefined) return DateTime.now()
    return DateTime.fromObject(
      { year, month: month ?? 1, day: day ?? 1, hour: hour ?? 0, minute: minute ?? 0 },
      { zone: systemZone },
    )
  }

  static fromObject(fields: DateFields, options: DateTimeOptions = {}): DateTime {
    const zone = normalizeZone(options.zone)
    const now = localParts(Settings.now(), zone)
    const parts: LocalParts = {
      year: fields.year ?? now.year,
      month: fields.month ?? (fields.year !== undefined ? 1 : now.month),
      day: fields.day ?? (fields.year !== undefined || fields.month !== undefined ? 1 : now.day),
      hour: fields.hour ?? 0,
      minute: fields.minute ?? 0,
      second: fields.second ?? 0,
      millisecond: fields.millisecond ?? 0,
    }
    if (parts.month < 1 || parts.month > 12) return DateTime.invalid(`Invalid month ${parts.month}`)
    if (parts.day < 1 || parts.day > daysInMonth(parts.year, parts.month)) {
      return DateTime.invalid(`Invalid day ${parts.day} for ${parts.year}-${parts.month}`)
    }
    if (parts.hour < 0 || parts.hour > 23) return DateTime.invalid(`Invalid hour ${parts.hour}`)
    return new DateTime(localToMillis(parts, zone), zone, options.locale ?? Settings.locale, null)
  }

  static fromISO(text: string, options: DateTimeOptions = {}): DateTime {
    const match =
      /^([+-]\d{6}|\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(
        text.trim(),
      )
    if (!match) return DateTime.invalid(`Unparsable ISO string: ${text}`)
    const zone = match[8]
      ? match[8] === "Z"
        ? FixedOffsetZone.utcInstance
        : FixedOffsetZone.parseSpecifier(`UTC${match[8].replace(":", "")}`)!
      : normalizeZone(options.zone)
    const millisecond = match[7] ? Number(`0.${match[7]}`) * 1000 : 0
    const dt = DateTime.fromObject(
      {
        year: Number(match[1]),
        month: match[2] ? Number(match[2]) : 1,
        day: match[3] ? Number(match[3]) : 1,
        hour: match[4] ? Number(match[4]) : 0,
        minute: match[5] ? Number(match[5]) : 0,
        second: match[6] ? Number(match[6]) : 0,
        millisecond: Math.round(millisecond),
      },
      { zone, locale: options.locale },
    )
    if (!dt.isValid) return dt
    if (options.setZone && match[8] && options.zone) return dt.setZone(options.zone)
    return dt
  }

  static fromSQL(text: string, options: DateTimeOptions = {}): DateTime {
    const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/.exec(text.trim())
    if (!match) return DateTime.invalid(`Unparsable SQL string: ${text}`)
    const parsed = DateTime.fromObject(
      {
        year: Number(match[1]),
        month: Number(match[2]),
        day: Number(match[3]),
        hour: Number(match[4]),
        minute: Number(match[5]),
        second: match[6] ? Number(match[6]) : 0,
        millisecond: match[7] ? Math.round(Number(`0.${match[7]}`) * 1000) : 0,
      },
      { zone: "utc", locale: options.locale },
    )
    return parsed.setZone(options.zone ?? Settings.defaultZone)
  }

  static fromHTTP(text: string, options: DateTimeOptions = {}): DateTime {
    const ms = Date.parse(text)
    if (Number.isNaN(ms)) return DateTime.invalid(`Unparsable HTTP date: ${text}`)
    return DateTime.fromMillis(ms, { zone: options.zone ?? "utc", locale: options.locale })
  }

  static fromRFC2822(text: string, options: DateTimeOptions = {}): DateTime {
    return DateTime.fromHTTP(text, options)
  }

  static fromFormat(text: string, format: string, options: DateTimeOptions = {}): DateTime {
    const tokens = tokenizeFormat(format)
    const fields: DateFields = {}
    let cursor = 0
    for (const token of tokens) {
      if (token.literal) {
        if (text.startsWith(token.literal, cursor)) cursor += token.literal.length
        else return DateTime.invalid(`Expected literal ${token.literal} at ${cursor}`)
        continue
      }
      const pattern = tokenPattern(token.token)
      const match = pattern.exec(text.slice(cursor))
      if (!match) return DateTime.invalid(`Expected ${token.token} at ${cursor}`)
      cursor += match[0].length
      switch (token.token) {
        case "yyyy":
          fields.year = Number(match[1])
          break
        case "yy": {
          const two = Number(match[1])
          fields.year = two > Settings.twoDigitCutoffYear ? 1900 + two : 2000 + two
          break
        }
        case "MM":
          fields.month = Number(match[1])
          break
        case "dd":
          fields.day = Number(match[1])
          break
        case "HH":
          fields.hour = Number(match[1])
          break
        case "mm":
          fields.minute = Number(match[1])
          break
        case "ss":
          fields.second = Number(match[1])
          break
        case "SSS":
          fields.millisecond = Number(match[1])
          break
        default:
          break
      }
    }
    return DateTime.fromObject(fields, options)
  }

  static min(...dates: DateTime[]): DateTime | undefined {
    return dates.reduce<DateTime | undefined>((best, date) => (!best || date.toMillis() < best.toMillis() ? date : best), undefined)
  }

  static max(...dates: DateTime[]): DateTime | undefined {
    return dates.reduce<DateTime | undefined>((best, date) => (!best || date.toMillis() > best.toMillis() ? date : best), undefined)
  }

  static invalid(reason: string): DateTime {
    return new DateTime(Number.NaN, Settings.defaultZone, Settings.locale, reason)
  }

  static isDateTime(value: unknown): value is DateTime {
    return value instanceof DateTime
  }

  get isValid(): boolean {
    return this.#invalid === null
  }

  get invalidReason(): string | null {
    return this.#invalid
  }

  #parts(): LocalParts {
    return localParts(this.#ms, this.zone)
  }

  get year(): number {
    return this.#parts().year
  }

  get month(): number {
    return this.#parts().month
  }

  get day(): number {
    return this.#parts().day
  }

  get hour(): number {
    return this.#parts().hour
  }

  get minute(): number {
    return this.#parts().minute
  }

  get second(): number {
    return this.#parts().second
  }

  get millisecond(): number {
    return this.#parts().millisecond
  }

  get weekday(): number {
    return ((new Date(Date.UTC(this.year, this.month - 1, this.day)).getUTCDay() + 6) % 7) + 1
  }

  get weekdayLong(): string {
    return new Intl.DateTimeFormat(this.locale, { weekday: "long", timeZone: "UTC" }).format(
      new Date(Date.UTC(this.year, this.month - 1, this.day)),
    )
  }

  get weekdayShort(): string {
    return new Intl.DateTimeFormat(this.locale, { weekday: "short", timeZone: "UTC" }).format(
      new Date(Date.UTC(this.year, this.month - 1, this.day)),
    )
  }

  get ordinal(): number {
    let total = 0
    for (let month = 1; month < this.month; month++) total += daysInMonth(this.year, month)
    return total + this.day
  }

  get quarter(): number {
    return Math.ceil(this.month / 3)
  }

  get weekNumber(): number {
    return isoWeek(new Date(Date.UTC(this.year, this.month - 1, this.day))).week
  }

  get weekYear(): number {
    return isoWeek(new Date(Date.UTC(this.year, this.month - 1, this.day))).year
  }

  get daysInMonth(): number {
    return daysInMonth(this.year, this.month)
  }

  get daysInYear(): number {
    return isLeapYear(this.year) ? 366 : 365
  }

  get isInLeapYear(): boolean {
    return isLeapYear(this.year)
  }

  get offset(): number {
    return this.zone.offsetAt(this.#ms)
  }

  get zoneName(): string {
    return this.zone.name
  }

  get isInDST(): boolean {
    if (this.zone.type !== "iana") return false
    const january = localToMillis({ year: this.year, month: 1, day: 1, hour: 12, minute: 0, second: 0, millisecond: 0 }, this.zone)
    const july = localToMillis({ year: this.year, month: 7, day: 1, hour: 12, minute: 0, second: 0, millisecond: 0 }, this.zone)
    const standard = Math.min(this.zone.offsetAt(january), this.zone.offsetAt(july))
    return this.offset > standard
  }

  toMillis(): number {
    return this.#ms
  }

  toSeconds(): number {
    return Math.floor(this.#ms / 1000)
  }

  toUnixInteger(): number {
    return Math.floor(this.#ms / 1000)
  }

  toJSDate(): Date {
    return new Date(this.#ms)
  }

  valueOf(): number {
    return this.#ms
  }

  toJSON(): string {
    return this.toISO()
  }

  toString(): string {
    return this.isValid ? this.toISO() : `Invalid DateTime: ${this.#invalid}`
  }

  toISO(options: ToISOOptions = {}): string {
    if (!this.isValid) return "Invalid DateTime"
    const offset = options.includeOffset === false ? "" : this.zone.formatOffset(this.#ms)
    return `${this.toISODate()}T${this.toISOTime({ ...options, includeOffset: false })}${offset}`
  }

  toISODate(): string {
    if (!this.isValid) return "Invalid DateTime"
    return `${String(this.year).padStart(4, "0")}-${pad(this.month)}-${pad(this.day)}`
  }

  toISOTime(options: ToISOOptions = {}): string {
    if (!this.isValid) return "Invalid DateTime"
    const base = `${pad(this.hour)}:${pad(this.minute)}:${pad(this.second)}`
    const millis = options.suppressMilliseconds ? "" : `.${pad(this.millisecond, 3)}`
    const offset = options.includeOffset === false ? "" : this.zone.formatOffset(this.#ms)
    return `${base}${millis}${offset}`
  }

  toSQL(): string {
    if (!this.isValid) return "Invalid DateTime"
    return `${this.toISODate()} ${pad(this.hour)}:${pad(this.minute)}:${pad(this.second)}.${pad(this.millisecond, 3)}`
  }

  toHTTP(): string {
    return this.toJSDate().toUTCString()
  }

  toRFC2822(): string {
    return this.toHTTP().replace("GMT", "+0000")
  }

  toFormat(format: string): string {
    if (!this.isValid) return "Invalid DateTime"
    let out = ""
    for (const token of tokenizeFormat(format)) {
      if (token.literal) {
        out += token.literal
        continue
      }
      out += this.#formatToken(token.token)
    }
    return out
  }

  #formatToken(token: string): string {
    switch (token) {
      case "yyyy":
        return String(this.year).padStart(4, "0")
      case "yy":
        return pad(this.year % 100)
      case "y":
        return String(this.year)
      case "MMMM":
        return new Intl.DateTimeFormat(this.locale, { month: "long", timeZone: "UTC" }).format(
          new Date(Date.UTC(this.year, this.month - 1, 1)),
        )
      case "MMM":
        return new Intl.DateTimeFormat(this.locale, { month: "short", timeZone: "UTC" }).format(
          new Date(Date.UTC(this.year, this.month - 1, 1)),
        )
      case "MM":
        return pad(this.month)
      case "M":
        return String(this.month)
      case "dd":
        return pad(this.day)
      case "d":
        return String(this.day)
      case "EEEE":
        return this.weekdayLong
      case "EEE":
        return this.weekdayShort
      case "E":
        return String(this.weekday)
      case "HH":
        return pad(this.hour)
      case "H":
        return String(this.hour)
      case "hh": {
        const hour = this.hour % 12 === 0 ? 12 : this.hour % 12
        return pad(hour)
      }
      case "h": {
        return String(this.hour % 12 === 0 ? 12 : this.hour % 12)
      }
      case "mm":
        return pad(this.minute)
      case "m":
        return String(this.minute)
      case "ss":
        return pad(this.second)
      case "s":
        return String(this.second)
      case "SSS":
        return pad(this.millisecond, 3)
      case "a":
        return this.hour < 12 ? "AM" : "PM"
      case "Z":
        return this.zone.formatOffset(this.#ms)
      case "ZZ":
        return this.zone.formatOffset(this.#ms).replace(":", "")
      case "o":
        return String(this.ordinal)
      case "q":
        return String(this.quarter)
      case "W":
        return String(this.weekNumber)
      default:
        return token
    }
  }

  toLocaleString(options: Intl.DateTimeFormatOptions = {}): string {
    if (!this.isValid) return "Invalid DateTime"
    return new Intl.DateTimeFormat(this.locale, { ...options, timeZone: this.zone.type === "iana" ? this.zone.name : "UTC" }).format(
      this.toJSDate(),
    )
  }

  set(fields: DateFields): DateTime {
    if (!this.isValid) return this
    return DateTime.fromObject({ ...this.#parts(), ...fields }, { zone: this.zone, locale: this.locale })
  }

  setZone(zone: string | Zone, options: { keepLocalTime?: boolean } = {}): DateTime {
    if (!this.isValid) return this
    const target = normalizeZone(zone)
    if (options.keepLocalTime) {
      return new DateTime(localToMillis(this.#parts(), target), target, this.locale, null)
    }
    return new DateTime(this.#ms, target, this.locale, null)
  }

  setLocale(locale: string): DateTime {
    return new DateTime(this.#ms, this.zone, locale, this.#invalid)
  }

  toUTC(offset = 0): DateTime {
    return this.setZone(FixedOffsetZone.instance(offset))
  }

  toLocal(): DateTime {
    return this.setZone(systemZone)
  }

  plus(duration: Partial<Record<DurationUnit, number>>): DateTime {
    if (!this.isValid) return this
    const parts = this.#parts()
    const calendar = duration.years ?? 0
    const quarters = duration.quarters ?? 0
    const months = duration.months ?? 0
    const weeks = duration.weeks ?? 0
    const days = duration.days ?? 0
    const hasCalendar = calendar !== 0 || quarters !== 0 || months !== 0 || weeks !== 0 || days !== 0
    let ms = this.#ms
    if (hasCalendar) {
      const target = { ...parts }
      target.year += calendar
      target.month += quarters * 3 + months
      target.year += Math.floor((target.month - 1) / 12)
      target.month = ((((target.month - 1) % 12) + 12) % 12) + 1
      target.day = Math.min(target.day, daysInMonth(target.year, target.month))
      const shifted = new Date(Date.UTC(target.year, target.month - 1, target.day + weeks * 7 + days))
      target.year = shifted.getUTCFullYear()
      target.month = shifted.getUTCMonth() + 1
      target.day = shifted.getUTCDate()
      ms = localToMillis(target, this.zone)
    }
    ms +=
      (duration.hours ?? 0) * MS_PER_HOUR +
      (duration.minutes ?? 0) * MS_PER_MINUTE +
      (duration.seconds ?? 0) * 1000 +
      (duration.milliseconds ?? 0)
    return new DateTime(ms, this.zone, this.locale, null)
  }

  minus(duration: Partial<Record<DurationUnit, number>>): DateTime {
    const inverted: Partial<Record<DurationUnit, number>> = {}
    for (const [key, value] of Object.entries(duration)) {
      if (value !== undefined) inverted[key as DurationUnit] = -value
    }
    return this.plus(inverted)
  }

  startOf(unit: DateTimeUnit): DateTime {
    if (!this.isValid) return this
    const parts = this.#parts()
    const next: LocalParts = { ...parts, hour: 0, minute: 0, second: 0, millisecond: 0 }
    switch (unit) {
      case "year":
        next.month = 1
        next.day = 1
        break
      case "quarter":
        next.month = Math.floor((parts.month - 1) / 3) * 3 + 1
        next.day = 1
        break
      case "month":
        next.day = 1
        break
      case "week": {
        const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day - (this.weekday - 1)))
        next.year = shifted.getUTCFullYear()
        next.month = shifted.getUTCMonth() + 1
        next.day = shifted.getUTCDate()
        break
      }
      case "day":
        break
      case "hour":
        next.hour = parts.hour
        break
      case "minute":
        next.hour = parts.hour
        next.minute = parts.minute
        break
      case "second":
        next.hour = parts.hour
        next.minute = parts.minute
        next.second = parts.second
        break
      default:
        return this
    }
    return new DateTime(localToMillis(next, this.zone), this.zone, this.locale, null)
  }

  endOf(unit: DateTimeUnit): DateTime {
    const start = this.startOf(unit)
    return start.plus(unit === "year" ? { years: 1 } : unit === "quarter" ? { quarters: 1 } : unit === "month" ? { months: 1 } : unit === "week" ? { weeks: 1 } : unit === "day" ? { days: 1 } : unit === "hour" ? { hours: 1 } : unit === "minute" ? { minutes: 1 } : unit === "second" ? { seconds: 1 } : { milliseconds: 1 }).minus({ milliseconds: 1 })
  }

  diff(other: DateTime, unit: DateTimeUnit | DurationUnit = "milliseconds"): number {
    if (!this.isValid || !other.isValid) return Number.NaN
    const sign = other.toMillis() >= this.toMillis() ? -1 : 1
    const [start, end] = sign === -1 ? [this, other] : [other, this]
    const raw = end.toMillis() - start.toMillis()
    switch (unit) {
      case "year":
      case "years": {
        let years = end.year - start.year
        const anniversary = start.plus({ years })
        if (anniversary.toMillis() > end.toMillis()) years--
        return normalizeZero(years * sign)
      }
      case "quarter":
      case "quarters": {
        const months = this.#diffMonths(start, end)
        return normalizeZero(Math.trunc(months / 3) * sign)
      }
      case "month":
      case "months":
        return normalizeZero(this.#diffMonths(start, end) * sign)
      case "week":
      case "weeks": {
        const days = this.#diffDays(start, end)
        return normalizeZero(Math.trunc(days / 7) * sign)
      }
      case "day":
      case "days":
        return normalizeZero(this.#diffDays(start, end) * sign)
      case "hour":
      case "hours":
        return normalizeZero(Math.trunc(raw / MS_PER_HOUR) * sign)
      case "minute":
      case "minutes":
        return normalizeZero(Math.trunc(raw / MS_PER_MINUTE) * sign)
      case "second":
      case "seconds":
        return normalizeZero(Math.trunc(raw / 1000) * sign)
      default:
        return normalizeZero(raw * sign)
    }
  }

  #diffMonths(start: DateTime, end: DateTime): number {
    let months = (end.year - start.year) * 12 + (end.month - start.month)
    const anniversary = start.plus({ months })
    if (anniversary.toMillis() > end.toMillis()) months--
    return months
  }

  #diffDays(start: DateTime, end: DateTime): number {
    const raw = end.toMillis() - start.toMillis()
    // Calendar days: add the zone offset delta so a DST day still counts as one.
    const offsetDelta = (end.offset - start.offset) * MS_PER_MINUTE
    return Math.floor((raw + offsetDelta) / MS_PER_DAY)
  }

  hasSame(other: DateTime, unit: DateTimeUnit): boolean {
    if (!this.isValid || !other.isValid) return false
    const a = this.setZone(other.zone)
    switch (unit) {
      case "year":
        return a.year === other.year
      case "quarter":
        return a.year === other.year && a.quarter === other.quarter
      case "month":
        return a.year === other.year && a.month === other.month
      case "week":
        return a.weekNumber === other.weekNumber && a.weekYear === other.weekYear
      case "day":
        return a.year === other.year && a.month === other.month && a.day === other.day
      case "hour":
        return a.hasSame(other, "day") && a.hour === other.hour
      case "minute":
        return a.hasSame(other, "hour") && a.minute === other.minute
      case "second":
        return a.hasSame(other, "minute") && a.second === other.second
      default:
        return a.toMillis() === other.toMillis()
    }
  }

  equals(other: DateTime): boolean {
    return this.isValid && other.isValid && this.toMillis() === other.toMillis() && this.zone.equals(other.zone)
  }

  until(other: DateTime): Interval {
    return Interval.fromDateTimes(this, other)
  }

  toRelative(options: { base?: DateTime; style?: "long" | "short" | "narrow"; numeric?: "always" | "auto" } = {}): string | null {
    if (!this.isValid) return null
    const base = options.base ?? DateTime.now()
    return relativeFrom(base, this, options)
  }

  toRelativeCalendar(options: { base?: DateTime; unit?: DateTimeUnit } = {}): string | null {
    if (!this.isValid) return null
    const base = options.base ?? DateTime.now()
    const unit = options.unit ?? "day"
    const diff = this.startOf(unit).diff(base.startOf(unit), unit === "day" ? "days" : `${unit}s` as DurationUnit)
    const rtf = new Intl.RelativeTimeFormat(this.locale, { numeric: "auto" })
    return rtf.format(diff, unit === "day" ? "day" : unit === "month" ? "month" : unit === "year" ? "year" : (unit as Intl.RelativeTimeFormatUnit))
  }
}

function relativeFrom(
  base: DateTime,
  target: DateTime,
  options: { style?: "long" | "short" | "narrow"; numeric?: "always" | "auto" },
): string {
  const rtf = new Intl.RelativeTimeFormat(base.locale, { style: options.style ?? "long", numeric: options.numeric ?? "auto" })
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 365 * MS_PER_DAY],
    ["month", 30 * MS_PER_DAY],
    ["week", 7 * MS_PER_DAY],
    ["day", MS_PER_DAY],
    ["hour", MS_PER_HOUR],
    ["minute", MS_PER_MINUTE],
    ["second", 1000],
  ]
  const delta = target.toMillis() - base.toMillis()
  for (const [unit, size] of units) {
    if (Math.abs(delta) >= size || unit === "second") {
      return rtf.format(Math.round(delta / size), unit)
    }
  }
  return rtf.format(0, "second")
}

export class InvalidDateTimeError extends Error {
  override name = "InvalidDateTimeError"
}

// ---------------------------------------------------------------------------
// Duration
// ---------------------------------------------------------------------------

const DURATION_UNIT_MS: Record<DurationUnit, number> = {
  years: 365 * MS_PER_DAY,
  quarters: 91 * MS_PER_DAY,
  months: 30 * MS_PER_DAY,
  weeks: 7 * MS_PER_DAY,
  days: MS_PER_DAY,
  hours: MS_PER_HOUR,
  minutes: MS_PER_MINUTE,
  seconds: 1000,
  milliseconds: 1,
}

export interface DurationObject {
  years?: number
  quarters?: number
  months?: number
  weeks?: number
  days?: number
  hours?: number
  minutes?: number
  seconds?: number
  milliseconds?: number
}

export class Duration {
  readonly years: number
  readonly quarters: number
  readonly months: number
  readonly weeks: number
  readonly days: number
  readonly hours: number
  readonly minutes: number
  readonly seconds: number
  readonly milliseconds: number
  readonly #invalid: string | null

  private constructor(values: DurationObject, invalid: string | null = null) {
    this.years = values.years ?? 0
    this.quarters = values.quarters ?? 0
    this.months = values.months ?? 0
    this.weeks = values.weeks ?? 0
    this.days = values.days ?? 0
    this.hours = values.hours ?? 0
    this.minutes = values.minutes ?? 0
    this.seconds = values.seconds ?? 0
    this.milliseconds = values.milliseconds ?? 0
    this.#invalid = invalid
  }

  static fromObject(values: DurationObject): Duration {
    for (const value of Object.values(values)) {
      if (value !== undefined && !Number.isFinite(value)) return Duration.invalid("non-finite duration value")
    }
    return new Duration(values)
  }

  static fromMillis(ms: number): Duration {
    if (!Number.isFinite(ms)) return Duration.invalid("non-finite milliseconds")
    return new Duration({ milliseconds: ms })
  }

  static fromISO(text: string): Duration {
    const match =
      /^(-)?P(?:(\d+(?:\.\d+)?)Y)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)W)?(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(
        text.trim(),
      )
    if (!match) return Duration.invalid(`unparsable duration: ${text}`)
    const sign = match[1] ? -1 : 1
    const value = (group: string | undefined) => (group ? Number(group) * sign : 0)
    return new Duration({
      years: value(match[2]),
      months: value(match[3]),
      weeks: value(match[4]),
      days: value(match[5]),
      hours: value(match[6]),
      minutes: value(match[7]),
      seconds: value(match[8]),
    })
  }

  static invalid(reason: string): Duration {
    return new Duration({}, reason)
  }

  static isDuration(value: unknown): value is Duration {
    return value instanceof Duration
  }

  get isValid(): boolean {
    return this.#invalid === null
  }

  get invalidReason(): string | null {
    return this.#invalid
  }

  plus(other: DurationObject): Duration {
    return new Duration({
      years: this.years + (other.years ?? 0),
      quarters: this.quarters + (other.quarters ?? 0),
      months: this.months + (other.months ?? 0),
      weeks: this.weeks + (other.weeks ?? 0),
      days: this.days + (other.days ?? 0),
      hours: this.hours + (other.hours ?? 0),
      minutes: this.minutes + (other.minutes ?? 0),
      seconds: this.seconds + (other.seconds ?? 0),
      milliseconds: this.milliseconds + (other.milliseconds ?? 0),
    })
  }

  minus(other: DurationObject): Duration {
    const inverted: DurationObject = {}
    for (const [key, value] of Object.entries(other)) inverted[key as keyof DurationObject] = -(value as number)
    return this.plus(inverted)
  }

  negate(): Duration {
    return new Duration({
      years: -this.years,
      quarters: -this.quarters,
      months: -this.months,
      weeks: -this.weeks,
      days: -this.days,
      hours: -this.hours,
      minutes: -this.minutes,
      seconds: -this.seconds,
      milliseconds: -this.milliseconds,
    })
  }

  get(unit: DurationUnit): number {
    return this[unit]
  }

  as(unit: DurationUnit): number {
    const total = this.#totalMillis()
    return total / DURATION_UNIT_MS[unit]
  }

  #totalMillis(): number {
    return (
      this.years * DURATION_UNIT_MS.years +
      this.quarters * DURATION_UNIT_MS.quarters +
      this.months * DURATION_UNIT_MS.months +
      this.weeks * DURATION_UNIT_MS.weeks +
      this.days * DURATION_UNIT_MS.days +
      this.hours * DURATION_UNIT_MS.hours +
      this.minutes * DURATION_UNIT_MS.minutes +
      this.seconds * DURATION_UNIT_MS.seconds +
      this.milliseconds
    )
  }

  toMillis(): number {
    return this.#totalMillis()
  }

  toObject(): Required<DurationObject> {
    return {
      years: this.years,
      quarters: this.quarters,
      months: this.months,
      weeks: this.weeks,
      days: this.days,
      hours: this.hours,
      minutes: this.minutes,
      seconds: this.seconds,
      milliseconds: this.milliseconds,
    }
  }

  toISO(): string {
    if (!this.isValid) return "Invalid Duration"
    const negative = this.#totalMillis() < 0
    const values = this.toObject()
    let out = negative ? "-P" : "P"
    const abs = (value: number) => Math.abs(value)
    if (values.years) out += `${abs(values.years)}Y`
    if (values.months) out += `${abs(values.months)}M`
    if (values.weeks) out += `${abs(values.weeks)}W`
    if (values.days) out += `${abs(values.days)}D`
    const time: string[] = []
    if (values.hours) time.push(`${abs(values.hours)}H`)
    if (values.minutes) time.push(`${abs(values.minutes)}M`)
    if (values.seconds) time.push(`${abs(values.seconds)}S`)
    if (time.length > 0) out += `T${time.join("")}`
    return out === "P" || out === "-P" ? "PT0S" : out
  }

  toFormat(format: string): string {
    return format.replace(/[yqMwdhmsS]+/g, (token) => {
      const map: Record<string, number> = {
        y: this.years,
        q: this.quarters,
        M: this.months,
        w: this.weeks,
        d: this.days,
        h: this.hours,
        m: this.minutes,
        s: this.seconds,
        S: this.milliseconds,
      }
      return String(map[token] ?? 0)
    })
  }

  /** Re-balance into a target unit, spilling the remainder. */
  shiftTo(...units: DurationUnit[]): Duration {
    const ordered: DurationUnit[] = ["years", "quarters", "months", "weeks", "days", "hours", "minutes", "seconds", "milliseconds"]
    const target = units[0] ?? "milliseconds"
    const total = this.#totalMillis()
    const values: DurationObject = {}
    let remaining = total
    const startIndex = ordered.indexOf(target)
    for (let i = startIndex; i < ordered.length; i++) {
      const unit = ordered[i]!
      const size = DURATION_UNIT_MS[unit]
      const whole = Math.trunc(remaining / size)
      values[unit] = whole
      remaining -= whole * size
    }
    return new Duration(values)
  }
}

// ---------------------------------------------------------------------------
// Interval
// ---------------------------------------------------------------------------

export class Interval {
  readonly start: DateTime
  readonly end: DateTime
  readonly #invalid: string | null

  private constructor(start: DateTime, end: DateTime, invalid: string | null = null) {
    this.start = start
    this.end = end
    this.#invalid = invalid
  }

  static fromDateTimes(start: DateTime, end: DateTime): Interval {
    if (!start.isValid || !end.isValid) return Interval.invalid("invalid endpoint")
    if (end.toMillis() < start.toMillis()) return Interval.invalid("end before start")
    return new Interval(start, end)
  }

  static after(start: DateTime, duration: DurationObject): Interval {
    return Interval.fromDateTimes(start, start.plus(duration))
  }

  static before(end: DateTime, duration: DurationObject): Interval {
    return Interval.fromDateTimes(end.minus(duration), end)
  }

  static fromISO(text: string, options: DateTimeOptions = {}): Interval {
    const [from, to] = text.split("/")
    if (!from || !to) return Interval.invalid(`unparsable interval: ${text}`)
    if (from.startsWith("P") || from.startsWith("-P")) {
      const duration = Duration.fromISO(from)
      const end = DateTime.fromISO(to, options)
      return Interval.before(end, duration.toObject())
    }
    if (to.startsWith("P") || to.startsWith("-P")) {
      const start = DateTime.fromISO(from, options)
      return Interval.after(start, Duration.fromISO(to).toObject())
    }
    return Interval.fromDateTimes(DateTime.fromISO(from, options), DateTime.fromISO(to, options))
  }

  static invalid(reason: string): Interval {
    const bad = DateTime.invalid(reason)
    return new Interval(bad, bad, reason)
  }

  static isInterval(value: unknown): value is Interval {
    return value instanceof Interval
  }

  get isValid(): boolean {
    return this.#invalid === null
  }

  get invalidReason(): string | null {
    return this.#invalid
  }

  get isEmpty(): boolean {
    return this.isValid && this.start.toMillis() === this.end.toMillis()
  }

  contains(dateTime: DateTime): boolean {
    return this.isValid && dateTime.toMillis() >= this.start.toMillis() && dateTime.toMillis() < this.end.toMillis()
  }

  length(unit: DateTimeUnit | DurationUnit = "milliseconds"): number {
    return this.end.diff(this.start, unit)
  }

  toDuration(...units: DurationUnit[]): Duration {
    const total = this.end.toMillis() - this.start.toMillis()
    return Duration.fromMillis(total).shiftTo(...units)
  }

  splitBy(duration: DurationObject): Interval[] {
    if (!this.isValid) return []
    const step = Duration.fromObject(duration).toMillis()
    if (step <= 0) throw new RangeError("split duration must be positive")
    const out: Interval[] = []
    let cursor = this.start
    while (cursor.toMillis() < this.end.toMillis()) {
      const next = DateTime.fromMillis(Math.min(cursor.toMillis() + step, this.end.toMillis()), { zone: cursor.zone })
      out.push(Interval.fromDateTimes(cursor, next))
      cursor = next
    }
    return out
  }

  intersection(other: Interval): Interval | null {
    if (!this.isValid || !other.isValid) return null
    const start = this.start.toMillis() >= other.start.toMillis() ? this.start : other.start
    const end = this.end.toMillis() <= other.end.toMillis() ? this.end : other.end
    if (end.toMillis() <= start.toMillis()) return null
    return Interval.fromDateTimes(start, end)
  }

  union(other: Interval): Interval {
    const start = this.start.toMillis() <= other.start.toMillis() ? this.start : other.start
    const end = this.end.toMillis() >= other.end.toMillis() ? this.end : other.end
    return Interval.fromDateTimes(start, end)
  }

  isBefore(dateTime: DateTime): boolean {
    return this.end.toMillis() <= dateTime.toMillis()
  }

  isAfter(dateTime: DateTime): boolean {
    return this.start.toMillis() > dateTime.toMillis()
  }

  equals(other: Interval): boolean {
    return this.start.equals(other.start) && this.end.equals(other.end)
  }

  toISO(): string {
    if (!this.isValid) return "Invalid Interval"
    return `${this.start.toISO()}/${this.end.toISO()}`
  }

  toString(): string {
    return this.isValid ? `[${this.start.toISO()} – ${this.end.toISO()})` : "Invalid Interval"
  }
}

// ---------------------------------------------------------------------------
// Format tokenizer
// ---------------------------------------------------------------------------

interface FormatToken {
  token: string
  literal?: string
}

const TOKENS = [
  "yyyy",
  "yy",
  "y",
  "MMMM",
  "MMM",
  "MM",
  "M",
  "dd",
  "d",
  "EEEE",
  "EEE",
  "E",
  "HH",
  "H",
  "hh",
  "h",
  "mm",
  "m",
  "ss",
  "s",
  "SSS",
  "a",
  "ZZ",
  "Z",
  "o",
  "q",
  "W",
]

export function tokenizeFormat(format: string): FormatToken[] {
  const tokens: FormatToken[] = []
  let index = 0
  let literal = ""
  outer: while (index < format.length) {
    if (format[index] === "'") {
      const end = format.indexOf("'", index + 1)
      const content = end === -1 ? format.slice(index + 1) : format.slice(index + 1, end)
      literal += content
      index = end === -1 ? format.length : end + 1
      continue
    }
    for (const token of TOKENS) {
      if (format.startsWith(token, index)) {
        if (literal) {
          tokens.push({ token: "", literal })
          literal = ""
        }
        tokens.push({ token })
        index += token.length
        continue outer
      }
    }
    literal += format[index]
    index++
  }
  if (literal) tokens.push({ token: "", literal })
  return tokens
}

function tokenPattern(token: string): RegExp {
  switch (token) {
    case "yyyy":
      return /^(\d{4})/
    case "yy":
      return /^(\d{2})/
    case "MM":
      return /^(\d{1,2})/
    case "dd":
      return /^(\d{1,2})/
    case "HH":
      return /^(\d{1,2})/
    case "mm":
      return /^(\d{1,2})/
    case "ss":
      return /^(\d{1,2})/
    case "SSS":
      return /^(\d{3})/
    default:
      return /^(\d+)/
  }
}

/** Parse many formats, returning the first valid result. */
export function parseISO(text: string, options?: DateTimeOptions): DateTime {
  return DateTime.fromISO(text, options)
}

export const DateTimeHelpers = {
  daysInMonth,
  isLeapYear,
  localToMillis,
  localParts,
}
