// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  applySpecifier,
  bandScale,
  createTickFormatter,
  formatNumber,
  formatPercent,
  formatSI,
  linearScale,
  logScale,
  niceDomain,
  ordinalScale,
  pointScale,
  powScale,
  quantizeScale,
  sqrtScale,
  symlogScale,
  thresholdScale,
  tickIncrement,
  tickStep,
  ticks,
  timeScale,
  timeTicks,
} from "../src/index.ts"

describe("ticks", () => {
  test("computes human friendly steps", () => {
    expect(ticks(0, 10, 5)).toEqual([0, 2, 4, 6, 8, 10])
    expect(ticks(0, 1, 10).length).toBe(11)
    expect(tickStep(0, 100, 4)).toBe(20)
    expect(tickStep(0, 1, 5)).toBeCloseTo(0.2, 10)
    expect(tickIncrement(0, 1, 5)).toBeCloseTo(0.2, 10)
    expect(tickIncrement(0, 1, 0)).toBe(1)
    expect(ticks(10, 0, 5)).toEqual([10, 8, 6, 4, 2, 0])
    expect(ticks(5, 5)).toEqual([5])
    expect(ticks(0, 10, 0)).toEqual([])
    expect(niceDomain([0.13, 0.87], 5)).toEqual([0, 1])
    expect(niceDomain([0.13, 0.87], 20)).toEqual([0.1, 0.9])
  })

  test("time ticks use calendar intervals", () => {
    const start = new Date("2024-01-01T00:00:00Z")
    const end = new Date("2024-01-01T00:05:00Z")
    const values = timeTicks(start, end, 5)
    expect(values.length).toBeGreaterThan(1)
    expect(values[0]).toBeInstanceOf(Date)
    expect(timeTicks(start, start, 5)).toEqual([start])
  })
})

describe("linearScale", () => {
  test("maps domain to range with invert", () => {
    const scale = linearScale([0, 10], [0, 100])
    expect(scale(0)).toBe(0)
    expect(scale(5)).toBe(50)
    expect(scale(10)).toBe(100)
    expect(scale.invert(25)).toBe(2.5)
    expect(scale.domain()).toEqual([0, 10])
    expect(scale.range()).toEqual([0, 100])
  })

  test("clamp limits extrapolation", () => {
    const scale = linearScale([0, 10], [0, 100], { clamp: true })
    expect(scale(20)).toBe(100)
    expect(scale(-5)).toBe(0)
    expect(scale.invert(200)).toBe(10)
    const unclamped = linearScale([0, 10], [0, 100])
    expect(unclamped(20)).toBe(200)
    unclamped.clamp()
    expect(unclamped(20)).toBe(100)
  })

  test("ticks, tickFormat and nice", () => {
    const scale = linearScale([0.13, 0.87], [0, 1], { nice: true })
    expect(scale.domain()[0]).toBeCloseTo(0.1, 10)
    expect(scale.ticks(5).length).toBeGreaterThan(2)
    const formatter = scale.tickFormat(5)
    expect(formatter(0.5)).toContain("0.")
    const fixed = createTickFormatter([0, 1000], ",.2f")
    expect(fixed(1234.5678)).toBe("1,234.57")
    expect(createTickFormatter([], ".2f")(1.234)).toBe("1.23")
  })

  test("domain and range setters are chainable and copied", () => {
    const scale = linearScale([0, 1], [0, 1])
    scale.domain([10, 20]).range([0, 200])
    expect(scale(15)).toBe(100)
    const copy = scale.copy()
    copy.domain([0, 10])
    expect(scale.domain()).toEqual([10, 20])
    expect(copy.domain()).toEqual([0, 10])
    expect(() => scale.domain([1])).toThrow()
    expect(() => scale.range([1])).toThrow()
    expect(linearScale([5, 5], [0, 100])(5)).toBe(50)
  })

  test("round and custom interpolation", () => {
    const rounded = linearScale([0, 3], [0, 10], { round: true })
    expect(rounded(1)).toBe(3)
    const inverted = linearScale([0, 1], [0, 1], { interpolate: (t) => 1 - t })
    expect(inverted(0)).toBe(1)
    expect(inverted(1)).toBe(0)
  })
})

describe("other continuous scales", () => {
  test("log scale", () => {
    const scale = logScale([1, 1000], [0, 3])
    expect(scale(1)).toBeCloseTo(0, 10)
    expect(scale(10)).toBeCloseTo(1, 10)
    expect(scale(1000)).toBeCloseTo(3, 10)
    expect(scale.invert(2)).toBeCloseTo(100, 6)
    expect(scale.ticks().length).toBeGreaterThan(3)
    expect(scale.base).toBe(10)
    const binary = logScale([1, 8], [0, 3], { base: 2 })
    expect(binary(8)).toBeCloseTo(3, 10)
  })

  test("pow and sqrt scales", () => {
    const square = powScale([0, 4], [0, 16], { exponent: 2 })
    expect(square(2)).toBeCloseTo(4, 10)
    expect(square.invert(9)).toBeCloseTo(3, 10)
    const root = sqrtScale([0, 16], [0, 4])
    expect(root(9)).toBeCloseTo(3, 10)
  })

  test("symlog handles negatives and zero", () => {
    const scale = symlogScale([-100, 100], [0, 100])
    expect(scale(0)).toBeCloseTo(50, 6)
    expect(scale(-100)).toBeLessThan(50)
    expect(scale(100)).toBeGreaterThan(50)
  })

  test("time scale", () => {
    const scale = timeScale([new Date("2024-01-01"), new Date("2024-01-11")], [0, 100])
    expect(scale(new Date("2024-01-06"))).toBeCloseTo(50, 6)
    expect(scale(new Date("2024-01-06").getTime())).toBeCloseTo(50, 6)
    const ticks = scale.ticks(5)
    expect(ticks.length).toBeGreaterThan(1)
    expect(ticks[0]).toBeInstanceOf(Date)
    const format = scale.tickFormat(5)
    expect(typeof format(ticks[0]!)).toBe("string")
    expect(scale.domain().length).toBe(2)
  })
})

describe("discrete scales", () => {
  test("band scale positions and bandwidth", () => {
    const scale = bandScale(["a", "b", "c"], [0, 300], { padding: 0.2 })
    const a = scale("a")!
    const b = scale("b")!
    expect(b - a).toBeCloseTo(scale.step, 6)
    expect(scale.bandwidth).toBeCloseTo(scale.step * 0.8, 6)
    expect(scale("missing")).toBeUndefined()
    expect(scale.ticks()).toEqual(["a", "b", "c"])
    expect(scale.invert(b)).toBe("b")
    expect(scale.domain).toEqual(["a", "b", "c"])
  })

  test("band scale alignment and rounding", () => {
    const aligned = bandScale(["a", "b"], [0, 100], { paddingOuter: 0.5, align: 0 })
    expect(aligned("a")).toBeCloseTo(16.6667, 3)
    expect(aligned("b")).toBeCloseTo(50, 6)
    const rounded = bandScale(["a", "b", "c"], [0, 100], { round: true })
    expect(Number.isInteger(rounded("a"))).toBe(true)
    expect(Number.isInteger(rounded.bandwidth)).toBe(true)
  })

  test("point scale", () => {
    const scale = pointScale(["x", "y", "z"], [0, 100])
    expect(scale("x")).toBeCloseTo(0, 6)
    expect(scale("z")).toBeCloseTo(100, 6)
    expect(scale("y")).toBeCloseTo(50, 6)
    expect(scale.step).toBeCloseTo(50, 6)
    expect(scale.invert(50)).toBe("y")
    expect(pointScale([], [0, 100])("x")).toBeUndefined()
  })

  test("ordinal scale extends for unknown domains", () => {
    const scale = ordinalScale(["a", "b"], ["red", "blue"], "gray")
    expect(scale("a")).toBe("red")
    expect(scale("b")).toBe("blue")
    expect(scale("c")).toBe("red")
    expect(scale.domain).toEqual(["a", "b", "c"])
    expect(scale.unknown()).toBe("gray")
    const copy = scale.copy()
    copy.unknown("black")
    expect(scale.unknown()).toBe("gray")
  })

  test("quantize and threshold scales", () => {
    const quantize = quantizeScale([0, 100], [0, 1, 2])
    expect(quantize(-10)).toBe(0)
    expect(quantize(20)).toBe(0)
    expect(quantize(50)).toBe(1)
    expect(quantize(99)).toBe(2)
    expect(quantize.thresholds()).toEqual([33.333333333333336, 66.66666666666667])
    expect(quantize.invertExtent(1)[0]).toBeCloseTo(33.3333, 3)

    const threshold = thresholdScale([30, 70], [0, 1, 2])
    expect(threshold(10)).toBe(0)
    expect(threshold(50)).toBe(1)
    expect(threshold(90)).toBe(2)
    expect(threshold.invertExtent(2)[0]).toBe(70)
  })
})

describe("formatting", () => {
  test("numbers, SI and percent", () => {
    expect(formatNumber(1.23456789)).toBe("1.23457")
    expect(formatNumber(1.5, { precision: 3 })).toBe("1.5")
    expect(formatNumber(1234.5, { grouping: true, precision: 6 })).toBe("1,234.5")
    expect(formatNumber(5, { sign: true })).toBe("+5")
    expect(formatSI(1500)).toBe("1.5k")
    expect(formatSI(2_500_000)).toBe("2.5M")
    expect(formatSI(0.002)).toBe("2m")
    expect(formatSI(0)).toBe("0")
    expect(formatPercent(0.256)).toBe("25.6%")
    expect(applySpecifier(0.5, ".0%")).toBe("50%")
    expect(applySpecifier(1234, ",d")).toBe("1,234")
    expect(applySpecifier(12.345, ".2f")).toBe("12.35")
    expect(applySpecifier(1.23, "+.1f")).toBe("+1.2")
    expect(applySpecifier(3, "unknown")).toBe("3")
  })
})
