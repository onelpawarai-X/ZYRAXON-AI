// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import ms, { format, fromParts, isValid, parse, toMinutes, toParts, toSeconds } from "../src/index.ts"

describe("parse", () => {
  test("parses short and long units", () => {
    expect(parse("1s")).toBe(1000)
    expect(parse("2m")).toBe(120_000)
    expect(parse("3h")).toBe(10_800_000)
    expect(parse("4d")).toBe(345_600_000)
    expect(parse("1w")).toBe(604_800_000)
    expect(parse("1y")).toBe(31_557_600_000)
    expect(parse("2 seconds")).toBe(2000)
    expect(parse("2 secs")).toBe(2000)
    expect(parse("5 minutes")).toBe(300_000)
    expect(parse("1 millisecond")).toBe(1)
  })

  test("handles decimals, signs and plain numbers", () => {
    expect(parse("1.5h")).toBe(5_400_000)
    expect(parse("-2m")).toBe(-120_000)
    expect(parse("+2m")).toBe(120_000)
    expect(parse("100")).toBe(100)
    expect(parse("1e3")).toBe(1000)
    expect(parse(42)).toBe(42)
  })

  test("supports compound durations", () => {
    expect(parse("1h30m")).toBe(5_400_000)
    expect(parse("1d 2h 3m 4s 5ms")).toBe(93_784_005)
    expect(parse("-1h30m")).toBe(-5_400_000)
  })

  test("rejects invalid input", () => {
    expect(parse("")).toBeUndefined()
    expect(parse("   ")).toBeUndefined()
    expect(parse("nope")).toBeUndefined()
    expect(parse("1x")).toBeUndefined()
    expect(parse("1h junk")).toBeUndefined()
    expect(parse(null)).toBeUndefined()
    expect(parse(undefined)).toBeUndefined()
    expect(parse(Number.NaN)).toBeUndefined()
    expect(parse(Infinity)).toBeUndefined()
  })

  test("guards overflow", () => {
    expect(parse("999999999999999999999 years")).toBe(Infinity)
    expect(parse("-999999999999999999999 years")).toBe(-Infinity)
  })
})

describe("format", () => {
  test("formats short units", () => {
    expect(format(1000)).toBe("1s")
    expect(format(60_000)).toBe("1m")
    expect(format(3_600_000)).toBe("1h")
    expect(format(86_400_000)).toBe("1d")
    expect(format(604_800_000)).toBe("1w")
    expect(format(500)).toBe("500ms")
    expect(format(0)).toBe("0ms")
    expect(format(-120_000)).toBe("-2m")
  })

  test("formats long units with pluralisation", () => {
    expect(format(60_000, { long: true })).toBe("1 minute")
    expect(format(120_000, { long: true })).toBe("2 minutes")
    expect(format(-86_400_000, { long: true })).toBe("-1 day")
    expect(format(1, { long: true })).toBe("1 millisecond")
  })

  test("returns undefined for invalid input", () => {
    expect(format(Number.NaN)).toBeUndefined()
    expect(format(Infinity)).toBeUndefined()
  })
})

describe("dual-mode default export", () => {
  test("strings parse, numbers format", () => {
    expect(ms("1h")).toBe(3_600_000)
    expect(ms(3_600_000)).toBe("1h")
    expect(ms(3_600_000, { long: true })).toBe("1 hour")
    expect(ms("bad")).toBeUndefined()
  })

  test("exposes helpers", () => {
    expect(ms.parse("1m")).toBe(60_000)
    expect(ms.format(60_000)).toBe("1m")
    expect(ms.UNITS.s).toBe(1000)
  })
})

describe("parts and helpers", () => {
  test("decomposes durations", () => {
    const parts = toParts("1d2h3m4s5ms")!
    expect(parts).toMatchObject({ days: 1, hours: 2, minutes: 3, seconds: 4, milliseconds: 5 })
    expect(parts.total).toBe(93_784_005)
    expect(parts.negative).toBe(false)
    expect(toParts(-1000)!.negative).toBe(true)
    expect(toParts("nope")).toBeUndefined()
  })

  test("round-trips through fromParts", () => {
    expect(fromParts(toParts("1h30m")!)).toBe("1h 30m")
    expect(fromParts({})).toBe("0ms")
    expect(fromParts({ hours: 1, minutes: 30, negative: true })).toBe("-1h 30m")
  })

  test("unit conversions and validation", () => {
    expect(toSeconds("2m")).toBe(120)
    expect(toMinutes("2h")).toBe(120)
    expect(isValid("1h")).toBe(true)
    expect(isValid("1 lightyear")).toBe(false)
  })
})
