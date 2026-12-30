// Copyright (c) 2026 onelpawarai. All rights reserved.

export interface RGBA {
  r: number
  g: number
  b: number
  a: number
}

export interface HSLA {
  h: number
  s: number
  l: number
  a: number
}

const NAMED: Record<string, string> = {
  transparent: "#00000000",
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  lime: "#00ff00",
  blue: "#0000ff",
  yellow: "#ffff00",
  cyan: "#00ffff",
  aqua: "#00ffff",
  magenta: "#ff00ff",
  fuchsia: "#ff00ff",
  silver: "#c0c0c0",
  gray: "#808080",
  grey: "#808080",
  maroon: "#800000",
  olive: "#808000",
  purple: "#800080",
  teal: "#008080",
  navy: "#000080",
  orange: "#ffa500",
  pink: "#ffc0cb",
  brown: "#a52a2a",
  gold: "#ffd700",
  indigo: "#4b0082",
  violet: "#ee82ee",
  tomato: "#ff6347",
  salmon: "#fa8072",
  coral: "#ff7f50",
  crimson: "#dc143c",
  khaki: "#f0e68c",
  lavender: "#e6e6fa",
  beige: "#f5f5dc",
  ivory: "#fffff0",
  wheat: "#f5deb3",
  skyblue: "#87ceeb",
  steelblue: "#4682b4",
  rebeccapurple: "#663399",
  currentcolor: "#000000",
}

const clampByte = (value: number): number => (value < 0 ? 0 : value > 255 ? 255 : Math.round(value))
const clampAlpha = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value)

function parseHex(input: string): RGBA | null {
  const hex = input.slice(1)
  if (!/^[0-9a-f]+$/i.test(hex)) return null
  const expand = (part: string): number => Number.parseInt(part.length === 1 ? part + part : part, 16)
  switch (hex.length) {
    case 3:
      return { r: expand(hex[0]!), g: expand(hex[1]!), b: expand(hex[2]!), a: 1 }
    case 4:
      return { r: expand(hex[0]!), g: expand(hex[1]!), b: expand(hex[2]!), a: expand(hex[3]!) / 255 }
    case 6:
      return {
        r: Number.parseInt(hex.slice(0, 2), 16),
        g: Number.parseInt(hex.slice(2, 4), 16),
        b: Number.parseInt(hex.slice(4, 6), 16),
        a: 1,
      }
    case 8:
      return {
        r: Number.parseInt(hex.slice(0, 2), 16),
        g: Number.parseInt(hex.slice(2, 4), 16),
        b: Number.parseInt(hex.slice(4, 6), 16),
        a: Number.parseInt(hex.slice(6, 8), 16) / 255,
      }
    default:
      return null
  }
}

function parseFunctional(input: string): RGBA | null {
  const match = /^(rgba?|hsla?)\(([^)]+)\)$/i.exec(input.trim())
  if (!match) return null
  const kind = match[1]!.toLowerCase()
  const parts = match[2]!
    .replace(/\//g, " ")
    .split(/[\s,]+/)
    .filter(Boolean)
  if (parts.length < 3) return null
  const alpha =
    parts[3] === undefined
      ? 1
      : parts[3].endsWith("%")
        ? Number.parseFloat(parts[3]) / 100
        : Number.parseFloat(parts[3])
  if (kind.startsWith("rgb")) {
    const channel = (part: string): number =>
      part.endsWith("%") ? (Number.parseFloat(part) / 100) * 255 : Number.parseFloat(part)
    return {
      r: clampByte(channel(parts[0]!)),
      g: clampByte(channel(parts[1]!)),
      b: clampByte(channel(parts[2]!)),
      a: clampAlpha(alpha),
    }
  }
  const hue = Number.parseFloat(parts[0]!) % 360
  const sat = Number.parseFloat(parts[1]!) / 100
  const light = Number.parseFloat(parts[2]!) / 100
  return { ...hslToRgb({ h: hue < 0 ? hue + 360 : hue, s: sat, l: light, a: 1 }), a: clampAlpha(alpha) }
}

export function parseColor(input: string | RGBA): RGBA | null {
  if (typeof input !== "string") return { ...input }
  const value = input.trim().toLowerCase()
  if (value === "") return null
  const named = NAMED[value]
  if (named) return parseHex(named)
  if (value.startsWith("#")) return parseHex(value)
  if (/^(rgb|hsl)a?\(/.test(value)) return parseFunctional(value)
  return null
}

export function toHex(color: RGBA, includeAlpha = false): string {
  const hex = (value: number): string => clampByte(value).toString(16).padStart(2, "0")
  const base = `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`
  return includeAlpha || color.a < 1 ? `${base}${hex(color.a * 255)}` : base
}

export function toRgbString(color: RGBA): string {
  if (color.a < 1)
    return `rgba(${clampByte(color.r)}, ${clampByte(color.g)}, ${clampByte(color.b)}, ${roundAlpha(color.a)})`
  return `rgb(${clampByte(color.r)}, ${clampByte(color.g)}, ${clampByte(color.b)})`
}

export function toHslString(color: HSLA): string {
  const h = roundAlpha(color.h)
  const s = roundAlpha(color.s * 100)
  const l = roundAlpha(color.l * 100)
  if (color.a < 1) return `hsla(${h}, ${s}%, ${l}%, ${roundAlpha(color.a)})`
  return `hsl(${h}, ${s}%, ${l}%)`
}

const roundAlpha = (value: number): number => Math.round(value * 1000) / 1000

export function rgbToHsl(color: RGBA): HSLA {
  const r = color.r / 255
  const g = color.g / 255
  const b = color.b / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l, a: color.a }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6
  else if (max === g) h = ((b - r) / d + 2) / 6
  else h = ((r - g) / d + 4) / 6
  return { h: h * 360, s, l, a: color.a }
}

export function hslToRgb(color: HSLA): RGBA {
  const h = (((color.h % 360) + 360) % 360) / 360
  const s = Math.min(1, Math.max(0, color.s))
  const l = Math.min(1, Math.max(0, color.l))
  if (s === 0) {
    const v = clampByte(l * 255)
    return { r: v, g: v, b: v, a: color.a }
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const hueToChannel = (t: number): number => {
    let value = t
    if (value < 0) value += 1
    if (value > 1) value -= 1
    if (value < 1 / 6) return p + (q - p) * 6 * value
    if (value < 1 / 2) return q
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6
    return p
  }
  return {
    r: clampByte(hueToChannel(h + 1 / 3) * 255),
    g: clampByte(hueToChannel(h) * 255),
    b: clampByte(hueToChannel(h - 1 / 3) * 255),
    a: color.a,
  }
}

/** Mixes in sRGB space (alpha-aware) and returns a concrete color. */
export function mixColors(from: RGBA, to: RGBA, t: number): RGBA {
  const clamped = t < 0 ? 0 : t > 1 ? 1 : t
  return {
    r: clampByte(from.r + (to.r - from.r) * clamped),
    g: clampByte(from.g + (to.g - from.g) * clamped),
    b: clampByte(from.b + (to.b - from.b) * clamped),
    a: clampAlpha(from.a + (to.a - from.a) * clamped),
  }
}

/** Interpolates in HSL space, taking the shortest hue arc, which reads better for theme ramps. */
export function mixColorsHsl(from: RGBA, to: RGBA, t: number): RGBA {
  const a = rgbToHsl(from)
  const b = rgbToHsl(to)
  let hueDelta = b.h - a.h
  if (hueDelta > 180) hueDelta -= 360
  if (hueDelta < -180) hueDelta += 360
  return hslToRgb({
    h: a.h + hueDelta * t,
    s: a.s + (b.s - a.s) * t,
    l: a.l + (b.l - a.l) * t,
    a: a.a + (b.a - a.a) * t,
  })
}

export function interpolateColor(from: string, to: string, mode: "rgb" | "hsl" = "rgb"): (t: number) => string {
  const start = parseColor(from)
  const end = parseColor(to)
  if (!start || !end) return (t) => (t < 0.5 ? from : to)
  return (t) => {
    const mixed = mode === "hsl" ? mixColorsHsl(start, end, t) : mixColors(start, end, t)
    return mixed.a < 1 ? toRgbString(mixed) : toHex(mixed)
  }
}

export function withAlpha(color: string, alpha: number): string {
  const parsed = parseColor(color)
  if (!parsed) return color
  return toRgbString({ ...parsed, a: clampAlpha(alpha) })
}

export function lighten(color: string, amount: number): string {
  const parsed = parseColor(color)
  if (!parsed) return color
  const hsl = rgbToHsl(parsed)
  return toHslString({ ...hsl, l: Math.min(1, hsl.l + amount) })
}

export function darken(color: string, amount: number): string {
  return lighten(color, -amount)
}

export function saturate(color: string, amount: number): string {
  const parsed = parseColor(color)
  if (!parsed) return color
  const hsl = rgbToHsl(parsed)
  return toHslString({ ...hsl, s: Math.min(1, Math.max(0, hsl.s + amount)) })
}

/** WCAG 2.x relative luminance. */
export function luminance(color: string | RGBA): number {
  const parsed = typeof color === "string" ? parseColor(color) : color
  if (!parsed) return 0
  const channel = (value: number): number => {
    const normalized = value / 255
    return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(parsed.r) + 0.7152 * channel(parsed.g) + 0.0722 * channel(parsed.b)
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  const lighter = Math.max(la, lb)
  const darker = Math.min(la, lb)
  return (lighter + 0.05) / (darker + 0.05)
}

export function readableTextColor(background: string, light = "#ffffff", dark = "#000000"): string {
  return contrastRatio(background, light) >= contrastRatio(background, dark) ? light : dark
}

export function isColor(value: unknown): boolean {
  return typeof value === "string" && parseColor(value) !== null
}
