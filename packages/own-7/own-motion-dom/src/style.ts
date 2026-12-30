// Copyright (c) 2026 onelpawarai. All rights reserved.

import { buildTransform, formatUnit, isTransformProp, type TransformMap } from "@zyraxon-ai/own-motion-utils"

export const UNITLESS_PROPS = new Set([
  "opacity",
  "zIndex",
  "lineHeight",
  "flex",
  "flexGrow",
  "flexShrink",
  "order",
  "fontWeight",
  "zoom",
  "aspectRatio",
  "columnCount",
  "gridRow",
  "gridColumn",
  "orphans",
  "widows",
  "tabSize",
  "strokeWidth",
  "fillOpacity",
  "strokeOpacity",
  "strokeDashoffset",
  "strokeDasharray",
])

const ALIASES: Record<string, string> = {
  x: "translateX",
  y: "translateY",
  z: "translateZ",
  rotateZ: "rotate",
}

export interface StyleState {
  style: Record<string, string>
  transform: string
  vars: Record<string, string>
  changed: string[]
}

export interface StyleBuildOptions {
  /** Converts the assembled transform map into a custom string. */
  transformTemplate?: (transform: string) => string
  /** Props that should keep numeric values verbatim even though they are not in the unitless list. */
  unitless?: readonly string[]
  /** Forces transform emission even when empty (`transform: none`). */
  alwaysTransform?: boolean
}

export function kebabCase(prop: string): string {
  return prop.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`).replace(/^ms-/, "-ms-")
}

export function classifyProp(prop: string): "transform" | "cssVar" | "style" {
  if (prop.startsWith("--")) return "cssVar"
  const normalized = ALIASES[prop] ?? prop
  if (isTransformProp(normalized)) return "transform"
  return "style"
}

function normalizeStyleValue(prop: string, value: number | string, unitless: Set<string>): string {
  if (typeof value === "string") return value
  if (unitless.has(prop)) return String(value)
  if (
    prop === "rotate" ||
    prop === "rotateX" ||
    prop === "rotateY" ||
    prop === "skew" ||
    prop === "skewX" ||
    prop === "skewY"
  ) {
    return formatUnit(value, "deg")
  }
  return formatUnit(value, "px")
}

/** Builds the CSS payload for a set of animated values, keeping transform output stable. */
export function buildStyle(values: Record<string, number | string>, options: StyleBuildOptions = {}): StyleState {
  const style: Record<string, string> = {}
  const vars: Record<string, string> = {}
  const transform: TransformMap = {}
  const changed: string[] = []
  const unitless = options.unitless ? new Set([...UNITLESS_PROPS, ...options.unitless]) : UNITLESS_PROPS

  for (const [rawKey, rawValue] of Object.entries(values)) {
    const key = ALIASES[rawKey] ?? rawKey
    const kind = classifyProp(rawKey)
    changed.push(rawKey)
    if (kind === "cssVar") {
      vars[rawKey] = typeof rawValue === "number" ? String(rawValue) : rawValue
      continue
    }
    if (kind === "transform") {
      if (key === "scale" || key === "scaleX" || key === "scaleY") {
        transform[key as keyof TransformMap] = typeof rawValue === "number" ? rawValue : rawValue
        continue
      }
      transform[key as keyof TransformMap] = normalizeStyleValue(key, rawValue, unitless)
      continue
    }
    style[kebabCase(rawKey)] = normalizeStyleValue(rawKey, rawValue, unitless)
  }

  let transformString = buildTransform(transform)
  if (options.transformTemplate) transformString = options.transformTemplate(transformString)
  if (options.alwaysTransform && transformString === "none") transformString = "none"
  return { style, transform: transformString, vars, changed }
}

export function styleString(state: StyleState): string {
  const parts = Object.entries(state.style).map(([key, value]) => `${key}:${value}`)
  if (state.transform !== "none") parts.push(`transform:${state.transform}`)
  for (const [key, value] of Object.entries(state.vars)) parts.push(`${key}:${value}`)
  return parts.join(";")
}

/** Applies a style state to a host element abstraction (works with a real element or a test double). */
export interface StyleHost {
  style: {
    setProperty(name: string, value: string): void
    removeProperty?(name: string): void
  }
}

export function applyStyle(host: StyleHost, state: StyleState, previous?: StyleState): string[] {
  const applied: string[] = []
  for (const [key, value] of Object.entries(state.style)) {
    host.style.setProperty(key, value)
    applied.push(key)
  }
  if (state.transform !== "none") {
    host.style.setProperty("transform", state.transform)
    applied.push("transform")
  } else if (previous && previous.transform !== "none") {
    host.style.setProperty("transform", "none")
    applied.push("transform")
  }
  for (const [key, value] of Object.entries(state.vars)) {
    host.style.setProperty(key, value)
    applied.push(key)
  }
  if (previous) {
    for (const key of Object.keys(previous.style)) {
      if (!(key in state.style)) host.style.removeProperty?.(key)
    }
    for (const key of Object.keys(previous.vars)) {
      if (!(key in state.vars)) host.style.removeProperty?.(key)
    }
  }
  return applied
}

export function parseStyleString(input: string): Record<string, string> {
  const output: Record<string, string> = {}
  for (const declaration of input.split(";")) {
    const index = declaration.indexOf(":")
    if (index === -1) continue
    const key = declaration.slice(0, index).trim()
    const value = declaration.slice(index + 1).trim()
    if (key) output[key] = value
  }
  return output
}
