// Copyright (c) 2027 onelpawarai. All rights reserved.

export type EasingFunction = (t: number) => number

const PI = Math.PI
const HALF_PI = PI / 2

export const linear: EasingFunction = (t) => t

export const easeIn: EasingFunction = (t) => t * t * t
export const easeOut: EasingFunction = (t) => 1 - (1 - t) ** 3
export const easeInOut: EasingFunction = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

export const quadIn: EasingFunction = (t) => t * t
export const quadOut: EasingFunction = (t) => 1 - (1 - t) * (1 - t)
export const quadInOut: EasingFunction = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)

export const circIn: EasingFunction = (t) => 1 - Math.sqrt(1 - t * t)
export const circOut: EasingFunction = (t) => Math.sqrt(1 - (t - 1) ** 2)
export const circInOut: EasingFunction = (t) =>
  t < 0.5 ? (1 - Math.sqrt(1 - (2 * t) ** 2)) / 2 : (Math.sqrt(1 - (-2 * t + 2) ** 2) + 1) / 2

export const expoIn: EasingFunction = (t) => (t === 0 ? 0 : 2 ** (10 * t - 10))
export const expoOut: EasingFunction = (t) => (t === 1 ? 1 : 1 - 2 ** (-10 * t))
export const expoInOut: EasingFunction = (t) => {
  if (t === 0 || t === 1) return t
  return t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2
}

export const sineIn: EasingFunction = (t) => 1 - Math.cos((t * PI) / 2)
export const sineOut: EasingFunction = (t) => Math.sin((t * PI) / 2)
export const sineInOut: EasingFunction = (t) => -(Math.cos(PI * t) - 1) / 2

const BACK_C1 = 1.70158
const BACK_C2 = BACK_C1 * 1.525
const BACK_C3 = BACK_C1 + 1

export const backIn: EasingFunction = (t) => BACK_C3 * t * t * t - BACK_C1 * t * t
export const backOut: EasingFunction = (t) => 1 + BACK_C3 * (t - 1) ** 3 + BACK_C1 * (t - 1) ** 2
export const backInOut: EasingFunction = (t) =>
  t < 0.5
    ? ((2 * t) ** 2 * ((BACK_C2 + 1) * 2 * t - BACK_C2)) / 2
    : ((2 * t - 2) ** 2 * ((BACK_C2 + 1) * (t * 2 - 2) + BACK_C2) + 2) / 2

const ELASTIC_C4 = (2 * PI) / 3
const ELASTIC_C5 = (2 * PI) / 4.5

export const elasticIn: EasingFunction = (t) =>
  t === 0 ? 0 : t === 1 ? 1 : -(2 ** (10 * t - 10)) * Math.sin((t * 10 - 10.75) * ELASTIC_C4)

export const elasticOut: EasingFunction = (t) =>
  t === 0 ? 0 : t === 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ELASTIC_C4) + 1

export const elasticInOut: EasingFunction = (t) =>
  t === 0
    ? 0
    : t === 1
      ? 1
      : t < 0.5
        ? -(2 ** (20 * t - 10) * Math.sin((20 * t - 11.125) * ELASTIC_C5)) / 2
        : (2 ** (-20 * t + 10) * Math.sin((20 * t - 11.125) * ELASTIC_C5)) / 2 + 1

export const bounceOut: EasingFunction = (t) => {
  const n1 = 7.5625
  const d1 = 2.75
  if (t < 1 / d1) return n1 * t * t
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375
  return n1 * (t -= 2.625 / d1) * t + 0.984375
}
export const bounceIn: EasingFunction = (t) => 1 - bounceOut(1 - t)
export const bounceInOut: EasingFunction = (t) =>
  t < 0.5 ? (1 - bounceOut(1 - 2 * t)) / 2 : (1 + bounceOut(2 * t - 1)) / 2

export function mirrorEasing(easing: EasingFunction): EasingFunction {
  return (t) => 1 - easing(1 - t)
}

export function reverseEasing(easing: EasingFunction): EasingFunction {
  return (t) => 1 - easing(1 - t)
}

export function createExpoIn(power: number): EasingFunction {
  return (t) => t ** power
}

export function createBackIn(power: number): EasingFunction {
  return (t) => t * t * ((power + 1) * t - power)
}

export function createAnticipate(power: number): EasingFunction {
  const back = createBackIn(power)
  return (t) => 0.5 * (t === 0 ? 0 : back(t * 2))
}

export function steps(count = 10, position: "start" | "end" = "end"): EasingFunction {
  const n = Math.max(1, Math.round(count))
  return (t) => {
    if (t <= 0) return 0
    if (t >= 1) return 1
    const stepped = position === "start" ? Math.ceil(t * n) / n : Math.floor(t * n) / n
    return Math.min(1, Math.max(0, stepped))
  }
}

/** CSS `cubic-bezier(x1, y1, x2, y2)` solver using a Newton-Raphson pass with bisection fallback. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFunction {
  if (x1 === y1 && x2 === y2) return linear
  const ax = 3 * x1 - 3 * x2 + 1
  const bx = 3 * x2 - 6 * x1
  const cx = 3 * x1
  const ay = 3 * y1 - 3 * y2 + 1
  const by = 3 * y2 - 6 * y1
  const cy = 3 * y1
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t
  const sampleDerivativeX = (t: number) => (3 * ax * t + 2 * bx) * t + cx
  const solveX = (x: number) => {
    let t = x
    for (let i = 0; i < 8; i++) {
      const current = sampleX(t) - x
      if (Math.abs(current) < 1e-7) return t
      const derivative = sampleDerivativeX(t)
      if (Math.abs(derivative) < 1e-7) break
      t -= current / derivative
    }
    let lo = 0
    let hi = 1
    t = x
    for (let i = 0; i < 24; i++) {
      const value = sampleX(t)
      if (Math.abs(value - x) < 1e-7) return t
      if (value > x) hi = t
      else lo = t
      t = (lo + hi) / 2
    }
    return t
  }
  return (t) => {
    if (t <= 0) return 0
    if (t >= 1) return 1
    return sampleY(solveX(t))
  }
}

/** CSS `linear()` easing: piecewise-linear interpolation across evenly spaced stops. */
export function linearStops(stops: readonly number[]): EasingFunction {
  if (stops.length === 0) return linear
  if (stops.length === 1) return () => stops[0]!
  const last = stops.length - 1
  return (t) => {
    if (t <= 0) return stops[0]!
    if (t >= 1) return stops[last]!
    const scaled = t * last
    const index = Math.floor(scaled)
    const local = scaled - index
    return stops[index]! + (stops[index + 1]! - stops[index]!) * local
  }
}

/** Critically damped spring easing expressed as a normalized time curve. */
export function springCurve(stiffness = 100, damping = 10, mass = 1): EasingFunction {
  const omega = Math.sqrt(stiffness / mass)
  const zeta = damping / (2 * Math.sqrt(stiffness * mass))
  if (zeta < 1) {
    const omegaD = omega * Math.sqrt(1 - zeta * zeta)
    return (t) =>
      1 - Math.exp(-zeta * omega * t) * (Math.cos(omegaD * t) + ((zeta * omega) / omegaD) * Math.sin(omegaD * t))
  }
  return (t) => 1 - Math.exp(-omega * t) * (1 + omega * t)
}

export type EasingName =
  | "linear"
  | "easeIn"
  | "easeOut"
  | "easeInOut"
  | "quadIn"
  | "quadOut"
  | "quadInOut"
  | "circIn"
  | "circOut"
  | "circInOut"
  | "expoIn"
  | "expoOut"
  | "expoInOut"
  | "sineIn"
  | "sineOut"
  | "sineInOut"
  | "backIn"
  | "backOut"
  | "backInOut"
  | "elasticIn"
  | "elasticOut"
  | "elasticInOut"
  | "bounceIn"
  | "bounceOut"
  | "bounceInOut"

const EASINGS: Record<EasingName, EasingFunction> = {
  linear,
  easeIn,
  easeOut,
  easeInOut,
  quadIn,
  quadOut,
  quadInOut,
  circIn,
  circOut,
  circInOut,
  expoIn,
  expoOut,
  expoInOut,
  sineIn,
  sineOut,
  sineInOut,
  backIn,
  backOut,
  backInOut,
  elasticIn,
  elasticOut,
  elasticInOut,
  bounceIn,
  bounceOut,
  bounceInOut,
}

export function getEasing(name: EasingName): EasingFunction {
  return EASINGS[name] ?? linear
}

export type EasingDefinition = EasingFunction | EasingName | readonly [number, number, number, number]

export function resolveEasing(definition: EasingDefinition | undefined): EasingFunction {
  if (!definition) return easeOut
  if (typeof definition === "function") return definition
  if (typeof definition === "string") return EASINGS[definition] ?? easeOut
  return cubicBezier(definition[0], definition[1], definition[2], definition[3])
}

export const easeInOutCubic = easeInOut
export const easeOutCubic = easeOut
export const easeInCubic = easeIn
export { HALF_PI, PI }
