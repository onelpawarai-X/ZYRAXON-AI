// Copyright (c) 2027 onelpawarai. All rights reserved.

export const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value)

export function clamp(value: number, min: number, max: number): number {
  if (min > max) return clamp(value, max, min)
  return value < min ? min : value > max ? max : value
}

export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t
}

export function inverseLerp(from: number, to: number, value: number): number {
  if (from === to) return value < from ? 0 : 1
  return (value - from) / (to - from)
}

export function remap(
  value: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number,
  shouldClamp = false,
): number {
  const t = inverseLerp(inMin, inMax, value)
  const mapped = lerp(outMin, outMax, t)
  return shouldClamp ? clamp(mapped, Math.min(outMin, outMax), Math.max(outMin, outMax)) : mapped
}

/** Maps `value` into [0, 1] across the inclusive range, with a hold at both edges. */
export function progress(min: number, max: number, value: number): number {
  return clamp01(inverseLerp(min, max, value))
}

export function wrap(min: number, max: number, value: number): number {
  const range = max - min
  if (range <= 0) return min
  return ((((value - min) % range) + range) % range) + min
}

export function snap(value: number, points: readonly number[], maxDistance = Infinity): number {
  let best = value
  let bestDistance = maxDistance
  for (const point of points) {
    const distance = Math.abs(point - value)
    if (distance <= bestDistance) {
      best = point
      bestDistance = distance
    }
  }
  return best
}

export function distance1d(a: number, b: number): number {
  return Math.abs(a - b)
}

export function round(value: number, precision = 0): number {
  const factor = 10 ** precision
  return Math.round(value * factor) / factor
}

export function isNumber(value: unknown): value is number {
  return typeof value === "number" && !Number.isNaN(value)
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

export function sign(value: number): number {
  return value < 0 ? -1 : value > 0 ? 1 : 0
}

export function sum(values: readonly number[]): number {
  let total = 0
  for (const value of values) total += value
  return total
}

export function average(values: readonly number[]): number {
  return values.length === 0 ? 0 : sum(values) / values.length
}

export function safeMin(values: readonly number[]): number {
  let result = Infinity
  for (const value of values) if (value < result) result = value
  return result
}

export function safeMax(values: readonly number[]): number {
  let result = -Infinity
  for (const value of values) if (value > result) result = value
  return result
}

export function delta(a: number, b: number): number {
  return b - a
}

export function velocity(previous: number, next: number, elapsedMs: number): number {
  if (elapsedMs <= 0) return 0
  return ((next - previous) / elapsedMs) * 1000
}

export function interpolateNumbers(from: number, to: number, t: number): number {
  return lerp(from, to, t)
}

/** Newton-Raphson helper used by spring and bezier solvers. */
export function newtonRaphson(
  solve: (x: number) => number,
  derivative: (x: number) => number,
  initial: number,
  iterations = 8,
  epsilon = 1e-7,
): number {
  let x = initial
  for (let i = 0; i < iterations; i++) {
    const error = solve(x) - initial
    if (Math.abs(error) < epsilon) break
    const slope = derivative(x)
    if (Math.abs(slope) < epsilon) break
    x -= error / slope
  }
  return x
}

export function bisectRight(values: readonly number[], target: number, lo = 0, hi = values.length): number {
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (target < values[mid]!) hi = mid
    else lo = mid + 1
  }
  return lo
}

export function bisectLeft(values: readonly number[], target: number, lo = 0, hi = values.length): number {
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (values[mid]! < target) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function ascComparator(a: number | string, b: number | string): number {
  return a < b ? -1 : a > b ? 1 : 0
}
