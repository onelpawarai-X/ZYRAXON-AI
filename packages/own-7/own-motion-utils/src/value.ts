// Copyright (c) 2027 onelpawarai. All rights reserved.

import { interpolateColor, isColor, parseColor, toHex } from "./color.ts"
import { clamp, lerp } from "./math.ts"

export interface ParsedUnit {
  value: number
  unit: string
}

const UNIT_PATTERN = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*([a-z%]*)$/i

export function splitUnit(input: string | number): ParsedUnit | null {
  if (typeof input === "number") return { value: input, unit: "" }
  const trimmed = input.trim()
  if (trimmed === "") return null
  const match = UNIT_PATTERN.exec(trimmed)
  if (!match) return null
  const value = Number.parseFloat(match[1]!)
  if (Number.isNaN(value)) return null
  return { value, unit: match[2] ?? "" }
}

export function formatUnit(value: number, unit = ""): string {
  const rounded = Math.abs(value) < 1e-6 ? 0 : Math.round(value * 1e6) / 1e6
  return `${rounded}${unit}`
}

export const px = (value: number): string => formatUnit(value, "px")
export const percent = (value: number): string => formatUnit(value, "%")
export const degrees = (value: number): string => formatUnit(value, "deg")
export const seconds = (value: number): string => formatUnit(value, "s")

export const TRANSFORM_PROPS = new Set([
  "x",
  "y",
  "z",
  "translateX",
  "translateY",
  "translateZ",
  "scale",
  "scaleX",
  "scaleY",
  "rotate",
  "rotateX",
  "rotateY",
  "rotateZ",
  "skew",
  "skewX",
  "skewY",
  "perspective",
])

const TRANSFORM_ORDER = [
  "translateX",
  "translateY",
  "translateZ",
  "scale",
  "scaleX",
  "scaleY",
  "rotate",
  "rotateX",
  "rotateY",
  "rotateZ",
  "skew",
  "skewX",
  "skewY",
  "perspective",
] as const

export type TransformKey = (typeof TRANSFORM_ORDER)[number]
export type TransformMap = Partial<Record<TransformKey, string | number>>

export function isTransformProp(key: string): boolean {
  return TRANSFORM_PROPS.has(key)
}

export function defaultTransformValue(key: TransformKey): string | number {
  switch (key) {
    case "translateX":
    case "translateY":
    case "translateZ":
      return "0px"
    case "perspective":
      return "0px"
    default:
      return 1
  }
}

const FUNCTION_PATTERN = /([a-zA-Z][a-zA-Z0-9]*)\(([^)]+)\)/g

export function parseTransform(input: string | undefined | null): TransformMap {
  const result: TransformMap = {}
  if (!input || input === "none") return result
  for (const match of input.matchAll(FUNCTION_PATTERN)) {
    const name = match[1]!
    const raw = match[2]!.split(",").map((part) => part.trim())
    const first = raw[0] ?? "0"
    switch (name) {
      case "translate":
        result.translateX = first
        result.translateY = raw[1] ?? "0px"
        break
      case "translate3d":
        result.translateX = first
        result.translateY = raw[1] ?? "0px"
        result.translateZ = raw[2] ?? "0px"
        break
      case "translateX":
      case "translateY":
      case "translateZ":
        result[name] = first
        break
      case "scale":
        result.scale = Number.parseFloat(first)
        break
      case "scaleX":
      case "scaleY":
        result[name] = Number.parseFloat(first)
        break
      case "rotate":
      case "rotateZ":
        result.rotate = first
        break
      case "rotateX":
      case "rotateY":
        result[name] = first
        break
      case "skew":
        result.skewX = first
        result.skewY = raw[1] ?? "0deg"
        break
      case "skewX":
      case "skewY":
        result[name] = first
        break
      case "perspective":
        result.perspective = first
        break
      default:
        break
    }
  }
  return result
}

function normalizeTransformValue(key: TransformKey, value: string | number): string {
  const unitless = key === "scale" || key === "scaleX" || key === "scaleY"
  if (typeof value === "number")
    return unitless
      ? String(value)
      : formatUnit(value, key.startsWith("rotate") || key.startsWith("skew") ? "deg" : "px")
  return value
}

/** Serialises a transform map in a stable order so animated strings never jitter. */
export function buildTransform(map: TransformMap): string {
  const parts: string[] = []
  const used = new Set<TransformKey>()
  for (const key of TRANSFORM_ORDER) {
    const value = map[key]
    if (value === undefined || value === null) continue
    if (
      (key === "scale" && (map.scaleX !== undefined || map.scaleY !== undefined)) ||
      (key === "rotate" && map.rotateZ !== undefined)
    ) {
      continue
    }
    used.add(key)
    parts.push(`${key}(${normalizeTransformValue(key, value)})`)
  }
  return parts.length === 0 ? "none" : parts.join(" ")
}

export type ValueKind = "number" | "unit" | "color" | "complex" | "none"

export function parseValueKind(value: string | number): ValueKind {
  if (typeof value === "number") return "number"
  const trimmed = value.trim()
  if (trimmed === "" || trimmed === "none") return "none"
  if (splitUnit(trimmed)) return "unit"
  if (isColor(trimmed)) return "color"
  return "complex"
}

const NUMBER_TOKEN = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi

interface ComplexToken {
  numbers: number[]
  template: string[]
}

function tokenizeComplex(value: string): ComplexToken {
  const numbers: number[] = []
  const template: string[] = []
  let lastIndex = 0
  for (const match of value.matchAll(NUMBER_TOKEN)) {
    const index = match.index ?? 0
    template.push(value.slice(lastIndex, index))
    numbers.push(Number.parseFloat(match[0]))
    lastIndex = index + match[0].length
  }
  template.push(value.slice(lastIndex))
  return { numbers, template }
}

function complexSignature(value: string): string {
  return tokenizeComplex(value).template.join("|")
}

export type Interpolator = (t: number) => number | string

function discrete(from: number | string, to: number | string): Interpolator {
  return (t) => (t < 0.5 ? from : to)
}

/** Builds an interpolator that preserves structure: numbers, units, colors and mixed CSS strings. */
export function interpolate(from: number | string, to: number | string): Interpolator {
  if (typeof from === "number" && typeof to === "number") {
    return (t) => lerp(from, to, t)
  }
  const fromKind = parseValueKind(from)
  const toKind = parseValueKind(to)
  if (fromKind === "none" || toKind === "none") return discrete(from, to)

  if (fromKind === "number" || toKind === "number") {
    const a = typeof from === "number" ? from : splitUnit(from)?.value
    const b = typeof to === "number" ? to : splitUnit(to)?.value
    if (a === undefined || b === undefined) return discrete(from, to)
    const unit =
      typeof from === "number"
        ? typeof to === "number"
          ? ""
          : (splitUnit(to)?.unit ?? "")
        : (splitUnit(from)?.unit ?? "")
    return (t) => formatUnit(lerp(a, b, t), unit)
  }

  if (fromKind === "unit" && toKind === "unit") {
    const a = splitUnit(from)!
    const b = splitUnit(to)!
    if (a.unit !== b.unit) {
      if (a.unit === "" || b.unit === "") {
        return (t) => formatUnit(lerp(a.value, b.value, t), a.unit || b.unit)
      }
      const colorFrom = parseColor(String(from))
      const colorTo = parseColor(String(to))
      if (colorFrom && colorTo) return interpolateColor(String(from), String(to))
      return discrete(from, to)
    }
    return (t) => formatUnit(lerp(a.value, b.value, t), a.unit)
  }

  if (fromKind === "color" || toKind === "color") {
    if (fromKind === "color" && toKind === "color") return interpolateColor(String(from), String(to))
    return discrete(from, to)
  }

  const fromString = String(from)
  const toString = String(to)
  if (complexSignature(fromString) !== complexSignature(toString)) return discrete(from, to)
  const a = tokenizeComplex(fromString)
  const b = tokenizeComplex(toString)
  return (t) => {
    let output = a.template[0] ?? ""
    for (let i = 0; i < a.numbers.length; i++) {
      output += formatUnit(lerp(a.numbers[i]!, b.numbers[i]!, t), "")
      output += b.template[i + 1] ?? ""
    }
    return output
  }
}

export function mix(from: number | string, to: number | string, t: number): number | string {
  return interpolate(from, to)(clamp(t, 0, 1))
}

export function mixNumber(from: number, to: number, t: number): number {
  return lerp(from, to, clamp(t, 0, 1))
}

export function resolveValue(value: number | string, fallback: number | string = 0): number | string {
  if (typeof value === "number") return value
  const unit = splitUnit(value)
  return unit ? unit.value : fallback
}

/** Converts a percentage of a reference length into pixels; numbers pass through. */
export function toPixels(value: number | string, reference: number): number {
  if (typeof value === "number") return value
  const parsed = splitUnit(value)
  if (!parsed) return 0
  if (parsed.unit === "%") return (parsed.value / 100) * reference
  return parsed.value
}

export function colorToHex(value: string, fallback = "#000000"): string {
  const parsed = parseColor(value)
  return parsed ? toHex(parsed) : fallback
}

export function isUnitValue(value: unknown): value is string {
  return typeof value === "string" && splitUnit(value) !== null
}
