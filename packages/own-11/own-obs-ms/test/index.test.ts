// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import ms, {
  DurationParseError,
  format,
  formatClock,
  humanize,
  parse,
  parseClock,
  parseSafe,
  parts,
  sum,
  toUnit,
  UNITS,
} from '../src/index.ts'

describe('parse', () => {
  test('parses short units', () => {
    expect(parse('1h')).toBe(3_600_000)
    expect(parse('1.5h')).toBe(5_400_000)
    expect(parse('2d')).toBe(172_800_000)
    expect(parse('500ms')).toBe(500)
    expect(parse('1y')).toBe(31_557_600_000)
    expect(parse('1w')).toBe(604_800_000)
  })

  test('parses long and plural units', () => {
    expect(parse('1 hour')).toBe(3_600_000)
    expect(parse('2 hours')).toBe(7_200_000)
    expect(parse('3 secs')).toBe(3000)
    expect(parse('1 year')).toBe(31_557_600_000)
    expect(parse('1 MILLISECOND')).toBe(1)
  })

  test('parses multi-segment durations', () => {
    expect(parse('1h 30m')).toBe(5_400_000)
    expect(parse('1 hour, 30 minutes')).toBe(5_400_000)
    expect(parse('1d 2h 3m 4s')).toBe(93_784_000)
  })

  test('parses numbers, numeric strings and a default unit', () => {
    expect(parse(2500)).toBe(2500)
    expect(parse('2500')).toBe(2500)
    expect(parse('2', { unit: 's' })).toBe(2000)
    expect(parse('-1h')).toBe(-3_600_000)
  })

  test('parses clock strings', () => {
    expect(parseClock('01:02:03')).toBe(3_723_000)
    expect(parseClock('02:03')).toBe(123_000)
    expect(parseClock('00:00:01.500')).toBe(1500)
    expect(parseClock('-00:01')).toBe(-1000)
    expect(parse('12:34')).toBe(754_000)
  })

  test('rejects invalid input with a typed error', () => {
    expect(() => parse('soon')).toThrow(DurationParseError)
    expect(() => parse('1 fortnight')).toThrow(DurationParseError)
    expect(() => parse('')).toThrow(DurationParseError)
    expect(() => parse(Number.NaN)).toThrow(DurationParseError)
    expect(() => parseClock('99:99')).toThrow(DurationParseError)
    try {
      parse('1 fortnight')
    } catch (error) {
      expect(error).toBeInstanceOf(DurationParseError)
      expect((error as DurationParseError).reason).toContain('fortnight')
    }
  })

  test('parseSafe never throws', () => {
    expect(parseSafe('nope', 42)).toBe(42)
    expect(parseSafe(undefined, 7)).toBe(7)
    expect(parseSafe('1s')).toBe(1000)
  })
})

describe('format', () => {
  test('picks the largest readable unit', () => {
    expect(format(500)).toBe('500ms')
    expect(format(1000)).toBe('1s')
    expect(format(1500)).toBe('1.5s')
    expect(format(90_000)).toBe('1.5m')
    expect(format(3_600_000)).toBe('1h')
    expect(format(172_800_000)).toBe('2d')
    expect(format(-1500)).toBe('-1.5s')
  })

  test('supports long form and forced units', () => {
    expect(format(1000, { long: true })).toBe('1 second')
    expect(format(2000, { long: true })).toBe('2 seconds')
    expect(format(1500, { unit: 'ms' })).toBe('1500ms')
    expect(format(90_000, { unit: 'm' })).toBe('1.5m')
    expect(format(1999, { integer: true, unit: 's' })).toBe('2s')
  })

  test('formats clocks', () => {
    expect(formatClock(3_723_000)).toBe('01:02:03')
    expect(formatClock(123_000)).toBe('02:03')
    expect(formatClock(-1000)).toBe('-00:01')
  })

  test('humanizes composite durations', () => {
    expect(humanize(90_061_000)).toBe('1d 1h')
    expect(humanize(90_061_000, { maxUnits: 4 })).toBe('1d 1h 1m 1s')
    expect(humanize(3_600_000, { long: true })).toBe('1 hour')
    expect(humanize(0)).toBe('0ms')
    expect(humanize(-90_000)).toBe('-1m 30s')
    expect(humanize(5_400_000, { separator: ', ' })).toBe('1h, 30m')
  })
})

describe('helpers', () => {
  test('sum, toUnit and parts', () => {
    expect(sum('1h', 60_000, '30s')).toBe(3_690_000)
    expect(toUnit(1500, 's')).toBe(1.5)
    expect(parts(90_061_000)).toEqual({
      years: 0,
      weeks: 0,
      days: 1,
      hours: 1,
      minutes: 1,
      seconds: 1,
      milliseconds: 0,
    })
    expect(UNITS.length).toBe(7)
  })

  test('callable facade mirrors ms', () => {
    expect(ms('1h')).toBe(3_600_000)
    expect(ms(1500)).toBe('1.5s')
    expect(ms.parse('2d')).toBe(172_800_000)
    expect(ms.format(2000)).toBe('2s')
    expect(ms.units[0]!.unit).toBe('y')
  })

  test('round-trips a matrix of durations', () => {
    for (const value of [1, 999, 1000, 60_000, 3_600_000, 86_400_000, 604_800_000]) {
      expect(parse(format(value))).toBe(value)
      expect(parse(humanize(value))).toBe(value)
    }
  })
})
