// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  DateTime,
  Duration,
  FixedOffsetZone,
  IANAZone,
  Interval,
  InvalidDateTimeError,
  Settings,
  SystemZone,
  formatOffsetMinutes,
  normalizeZone,
  tokenizeFormat,
} from "../src/index"

const NY = "America/New_York"

describe("zones", () => {
  test("IANA offsets follow daylight saving", () => {
    const zone = new IANAZone(NY)
    expect(zone.isValid).toBe(true)
    expect(zone.offsetAt(Date.UTC(2024, 0, 15))).toBe(-300)
    expect(zone.offsetAt(Date.UTC(2024, 6, 15))).toBe(-240)
    expect(zone.formatOffset(Date.UTC(2024, 6, 15))).toBe("-04:00")
  })

  test("invalid IANA names are rejected", () => {
    expect(new IANAZone("Mars/Olympus").isValid).toBe(false)
    expect(() => normalizeZone("Mars/Olympus")).toThrow()
  })

  test("fixed offsets parse and format", () => {
    const plus530 = FixedOffsetZone.parseSpecifier("UTC+05:30")!
    expect(plus530.offsetAt(0)).toBe(330)
    expect(plus530.formatOffset(0)).toBe("+05:30")
    expect(FixedOffsetZone.parseSpecifier("UTC")!.offsetAt(0)).toBe(0)
    expect(FixedOffsetZone.parseSpecifier("nonsense")).toBeUndefined()
    expect(formatOffsetMinutes(-90)).toBe("-01:30")
  })

  test("zone equality", () => {
    expect(new IANAZone(NY).equals(new IANAZone(NY))).toBe(true)
    expect(new IANAZone(NY).equals(new SystemZone())).toBe(false)
    expect(FixedOffsetZone.instance(0).equals(FixedOffsetZone.utcInstance)).toBe(true)
  })
})

describe("parsing", () => {
  test("fromISO handles date-only, Z and offsets", () => {
    const zulu = DateTime.fromISO("2024-03-09T12:30:15.250Z")
    expect(zulu.toMillis()).toBe(Date.UTC(2024, 2, 9, 12, 30, 15, 250))
    expect(zulu.zoneName).toBe("UTC")

    const offset = DateTime.fromISO("2024-03-09T12:30:15+02:00")
    expect(offset.toMillis()).toBe(Date.UTC(2024, 2, 9, 10, 30, 15))

    const dateOnly = DateTime.fromISO("2024-03-09", { zone: "utc" })
    expect(dateOnly.toISODate()).toBe("2024-03-09")
  })

  test("fromISO setZone converts into the target zone", () => {
    const dt = DateTime.fromISO("2024-03-09T12:00:00Z", { zone: NY, setZone: true })
    expect(dt.hour).toBe(7)
    expect(dt.zoneName).toBe(NY)
  })

  test("invalid ISO strings report a reason", () => {
    const dt = DateTime.fromISO("not a date")
    expect(dt.isValid).toBe(false)
    expect(dt.invalidReason).toContain("Unparsable")
    expect(dt.toISO()).toBe("Invalid DateTime")
  })

  test("fromObject validates ranges", () => {
    expect(DateTime.fromObject({ year: 2024, month: 2, day: 30 }, { zone: "utc" }).isValid).toBe(false)
    expect(DateTime.fromObject({ year: 2024, month: 13 }, { zone: "utc" }).isValid).toBe(false)
    expect(DateTime.fromObject({ year: 2024, month: 2, day: 29 }, { zone: "utc" }).isValid).toBe(true)
  })

  test("fromFormat parses tokens", () => {
    const dt = DateTime.fromFormat("09/03/2024 12:30", "dd/MM/yyyy HH:mm", { zone: "utc" })
    expect(dt.toISO()).toBe("2024-03-09T12:30:00.000+00:00")
  })

  test("fromSQL and fromHTTP", () => {
    const sql = DateTime.fromSQL("2024-03-09 12:30:15.500", { zone: "utc" })
    expect(sql.millisecond).toBe(500)
    expect(sql.toSQL()).toBe("2024-03-09 12:30:15.500")

    const http = DateTime.fromHTTP("Sat, 09 Mar 2024 12:30:15 GMT")
    expect(http.toMillis()).toBe(Date.UTC(2024, 2, 9, 12, 30, 15))
  })

  test("throwOnInvalid can be enabled", () => {
    Settings.throwOnInvalid = true
    try {
      expect(() => DateTime.fromMillis(Number.NaN)).toThrow(InvalidDateTimeError)
    } finally {
      Settings.throwOnInvalid = false
    }
  })
})

describe("formatting", () => {
  const dt = DateTime.fromISO("2024-03-09T07:05:06.078Z", { zone: NY, setZone: true })

  test("toISO and toISODate", () => {
    expect(dt.toISO()).toBe("2024-03-09T02:05:06.078-05:00")
    expect(dt.toISODate()).toBe("2024-03-09")
    expect(dt.toISO({ suppressMilliseconds: true })).toBe("2024-03-09T02:05:06-05:00")
  })

  test("toFormat supports the common token set", () => {
    expect(dt.toFormat("yyyy-MM-dd HH:mm:ss.SSS")).toBe("2024-03-09 02:05:06.078")
    expect(dt.toFormat("dd/MM/yyyy")).toBe("09/03/2024")
    expect(dt.toFormat("EEEE")).toBe("Saturday")
    expect(dt.toFormat("hh:mm a")).toBe("02:05 AM")
    expect(dt.toFormat("Z")).toBe("-05:00")
    expect(dt.toFormat("'week' W q")).toBe("week 10 1")
  })

  test("tokenizeFormat treats quoted text as literal", () => {
    expect(tokenizeFormat("yyyy'year'MM").map((token) => token.literal ?? token.token)).toEqual(["yyyy", "year", "MM"])
  })

  test("toLocaleString uses the configured locale", () => {
    const formatted = dt.setLocale("en-GB").toLocaleString({ year: "numeric", month: "long", day: "numeric" })
    expect(formatted).toContain("March")
  })
})

describe("field accessors", () => {
  test("exposes calendar fields", () => {
    const dt = DateTime.fromISO("2024-12-31T23:59:59.999Z", { zone: "utc" })
    expect(dt.year).toBe(2024)
    expect(dt.month).toBe(12)
    expect(dt.day).toBe(31)
    expect(dt.weekday).toBe(2)
    expect(dt.ordinal).toBe(366)
    expect(dt.quarter).toBe(4)
    expect(dt.daysInMonth).toBe(31)
    expect(dt.daysInYear).toBe(366)
    expect(dt.isInLeapYear).toBe(true)
    expect(dt.weekNumber).toBe(1)
    expect(dt.weekYear).toBe(2025)
  })
})

describe("arithmetic", () => {
  test("plus days preserves wall time across DST", () => {
    const before = DateTime.fromISO("2024-03-09T12:00:00", { zone: NY })
    const after = before.plus({ days: 1 })
    expect(after.hour).toBe(12)
    expect(after.toISO()).toBe("2024-03-10T12:00:00.000-04:00")
    expect(after.diff(before, "hours")).toBe(23)
  })

  test("month arithmetic clamps the day", () => {
    const jan31 = DateTime.fromISO("2024-01-31T10:00:00Z")
    expect(jan31.plus({ months: 1 }).toISODate()).toBe("2024-02-29")
    expect(jan31.plus({ months: 2 }).toISODate()).toBe("2024-03-31")
  })

  test("minus and set", () => {
    const dt = DateTime.fromISO("2024-03-09T12:00:00Z")
    expect(dt.minus({ hours: 13 }).toISO()).toBe("2024-03-08T23:00:00.000+00:00")
    expect(dt.set({ hour: 6, minute: 30 }).toISO()).toBe("2024-03-09T06:30:00.000+00:00")
  })

  test("setZone keeps the instant and can keep local time", () => {
    const dt = DateTime.fromISO("2024-03-09T12:00:00Z")
    const ny = dt.setZone(NY)
    expect(ny.hour).toBe(7)
    expect(ny.toMillis()).toBe(dt.toMillis())
    const kept = dt.setZone(NY, { keepLocalTime: true })
    expect(kept.hour).toBe(12)
    expect(kept.toMillis()).not.toBe(dt.toMillis())
  })

  test("startOf and endOf", () => {
    const dt = DateTime.fromISO("2024-03-09T12:34:56.789Z")
    expect(dt.startOf("day").toISO()).toBe("2024-03-09T00:00:00.000+00:00")
    expect(dt.startOf("month").toISODate()).toBe("2024-03-01")
    expect(dt.startOf("year").toISODate()).toBe("2024-01-01")
    expect(dt.startOf("hour").toISO()).toBe("2024-03-09T12:00:00.000+00:00")
    expect(dt.endOf("day").toISO()).toBe("2024-03-09T23:59:59.999+00:00")
    expect(dt.startOf("week").toISODate()).toBe("2024-03-04")
  })

  test("diff supports calendar and fixed units", () => {
    const a = DateTime.fromISO("2024-01-01T00:00:00Z")
    const b = DateTime.fromISO("2024-03-15T06:30:00Z")
    expect(a.diff(b, "months")).toBe(-2)
    expect(b.diff(a, "days")).toBe(74)
    expect(b.diff(a, "hours")).toBe(1782)
    expect(b.diff(a, "minutes")).toBe(106950)
    expect(a.diff(b, "years")).toBe(0)
  })

  test("hasSame compares at a granularity", () => {
    const a = DateTime.fromISO("2024-03-09T01:00:00Z")
    const b = DateTime.fromISO("2024-03-09T23:00:00Z")
    expect(a.hasSame(b, "day")).toBe(true)
    expect(a.hasSame(b, "hour")).toBe(false)
  })

  test("isInDST reflects the zone rules", () => {
    expect(DateTime.fromISO("2024-07-01T12:00:00", { zone: NY }).isInDST).toBe(true)
    expect(DateTime.fromISO("2024-01-01T12:00:00", { zone: NY }).isInDST).toBe(false)
  })
})

describe("relative formatting", () => {
  test("toRelative uses Intl.RelativeTimeFormat", () => {
    const base = DateTime.fromISO("2024-03-09T12:00:00Z")
    expect(DateTime.fromISO("2024-03-09T14:00:00Z").toRelative({ base })).toBe("in 2 hours")
    expect(DateTime.fromISO("2024-03-08T12:00:00Z").toRelative({ base })).toBe("yesterday")
  })

  test("toRelativeCalendar", () => {
    const base = DateTime.fromISO("2024-03-09T12:00:00Z")
    expect(DateTime.fromISO("2024-03-10T12:00:00Z").toRelativeCalendar({ base })).toBe("tomorrow")
  })
})

describe("Duration", () => {
  test("fromObject/as/toISO", () => {
    const duration = Duration.fromObject({ hours: 1, minutes: 30 })
    expect(duration.as("minutes")).toBe(90)
    expect(duration.toISO()).toBe("PT1H30M")
    expect(Duration.fromISO("P1DT2H").as("hours")).toBe(26)
  })

  test("plus/minus/negate", () => {
    const duration = Duration.fromObject({ days: 2 }).plus({ hours: 6 }).minus({ hours: 1 })
    expect(duration.toObject().days).toBe(2)
    expect(duration.hours).toBe(5)
    expect(duration.negate().hours).toBe(-5)
  })

  test("shiftTo rebalances units", () => {
    const shifted = Duration.fromMillis(90_000).shiftTo("minutes", "seconds")
    expect(shifted.minutes).toBe(1)
    expect(shifted.seconds).toBe(30)
  })

  test("invalid durations", () => {
    expect(Duration.fromISO("nope").isValid).toBe(false)
    expect(Duration.fromMillis(Number.NaN).isValid).toBe(false)
  })
})

describe("Interval", () => {
  const start = DateTime.fromISO("2024-03-09T00:00:00Z")
  const end = DateTime.fromISO("2024-03-09T12:00:00Z")

  test("fromDateTimes validates order", () => {
    const interval = Interval.fromDateTimes(start, end)
    expect(interval.isValid).toBe(true)
    expect(interval.length("hours")).toBe(12)
    expect(Interval.fromDateTimes(end, start).isValid).toBe(false)
  })

  test("contains/length/toDuration", () => {
    const interval = Interval.fromDateTimes(start, end)
    expect(interval.contains(DateTime.fromISO("2024-03-09T06:00:00Z"))).toBe(true)
    expect(interval.contains(end)).toBe(false)
    expect(interval.toDuration("hours").hours).toBe(12)
  })

  test("splitBy returns contiguous intervals", () => {
    const interval = Interval.fromDateTimes(start, end)
    const parts = interval.splitBy({ hours: 5 })
    expect(parts).toHaveLength(3)
    expect(parts[2]!.length("hours")).toBe(2)
    expect(parts[0]!.end.toMillis()).toBe(parts[1]!.start.toMillis())
  })

  test("intersection and union", () => {
    const a = Interval.fromDateTimes(start, end)
    const b = Interval.fromDateTimes(DateTime.fromISO("2024-03-09T06:00:00Z"), DateTime.fromISO("2024-03-09T18:00:00Z"))
    expect(a.intersection(b)?.length("hours")).toBe(6)
    expect(a.union(b).length("hours")).toBe(18)
    expect(a.intersection(Interval.fromDateTimes(DateTime.fromISO("2024-03-10T00:00:00Z"), DateTime.fromISO("2024-03-10T01:00:00Z")))).toBeNull()
  })

  test("ISO round trip", () => {
    const interval = Interval.fromDateTimes(start, end)
    const parsed = Interval.fromISO(interval.toISO())
    expect(parsed.start.toMillis()).toBe(start.toMillis())
    expect(parsed.end.toMillis()).toBe(end.toMillis())
    expect(Interval.after(start, { hours: 2 }).length("hours")).toBe(2)
    expect(Interval.before(end, { hours: 2 }).start.toISO()).toBe("2024-03-09T10:00:00.000+00:00")
  })
})

describe("Settings", () => {
  test("defaultZone controls zone-less construction", () => {
    Settings.defaultZone = FixedOffsetZone.instance(120)
    try {
      expect(DateTime.fromISO("2024-03-09T12:00:00").offset).toBe(120)
    } finally {
      Settings.reset()
    }
    expect(Settings.defaultZone.type).toBe("system")
  })
})
