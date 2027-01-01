// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Colors, text attributes and SGR encoding for the cell renderer.
 */

export type ColorInput =
  | { type: 'rgb'; r: number; g: number; b: number }
  | { type: 'ansi256'; index: number }
  | { type: 'ansi'; code: number }
  | { type: 'default' }

export const DEFAULT_COLOR: ColorInput = { type: 'default' }

export function rgb(r: number, g: number, b: number): ColorInput {
  return { type: 'rgb', r: clamp(r), g: clamp(g), b: clamp(b) }
}

export function ansi256(index: number): ColorInput {
  return { type: 'ansi256', index: clamp(index) }
}

export function ansi(code: number): ColorInput {
  return { type: 'ansi', code }
}

export function hex(value: string): ColorInput {
  const raw = value.replace(/^#/, '')
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((char) => char + char)
          .join('')
      : raw
  if (!/^[0-9a-f]{6}$/i.test(full)) throw new TypeError(`invalid hex color: ${value}`)
  return rgb(Number.parseInt(full.slice(0, 2), 16), Number.parseInt(full.slice(2, 4), 16), Number.parseInt(full.slice(4, 6), 16))
}

function clamp(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

export const Attribute = {
  None: 0,
  Bold: 1 << 0,
  Dim: 1 << 1,
  Italic: 1 << 2,
  Underline: 1 << 3,
  Blink: 1 << 4,
  Inverse: 1 << 5,
  Hidden: 1 << 6,
  Strikethrough: 1 << 7,
} as const

export type Attributes = number

export interface Style {
  fg: ColorInput
  bg: ColorInput
  attributes: Attributes
}

export const DEFAULT_STYLE: Style = { fg: DEFAULT_COLOR, bg: DEFAULT_COLOR, attributes: Attribute.None }

export function createStyle(style: Partial<Style> = {}): Style {
  return {
    fg: style.fg ?? DEFAULT_COLOR,
    bg: style.bg ?? DEFAULT_COLOR,
    attributes: style.attributes ?? Attribute.None,
  }
}

export function withAttributes(style: Style, attributes: Attributes): Style {
  return { ...style, attributes: style.attributes | attributes }
}

export function mergeStyle(base: Style, override: Partial<Style>): Style {
  return {
    fg: override.fg ?? base.fg,
    bg: override.bg ?? base.bg,
    attributes: override.attributes ?? base.attributes,
  }
}

export function stylesEqual(a: Style, b: Style): boolean {
  return a.attributes === b.attributes && colorsEqual(a.fg, b.fg) && colorsEqual(a.bg, b.bg)
}

export function colorsEqual(a: ColorInput, b: ColorInput): boolean {
  if (a.type !== b.type) return false
  switch (a.type) {
    case 'rgb':
      return a.r === (b as typeof a).r && a.g === (b as typeof a).g && a.b === (b as typeof a).b
    case 'ansi256':
      return a.index === (b as typeof a).index
    case 'ansi':
      return a.code === (b as typeof a).code
    default:
      return true
  }
}

export interface SgrOptions {
  /** 0 = no color, 1 = 16 colors, 2 = 256 colors, 3 = truecolor. */
  level?: 0 | 1 | 2 | 3
}

/** Encode a style as an SGR sequence, or `''` for the default style. */
export function styleToSgr(style: Style, options: SgrOptions = {}): string {
  const level = options.level ?? 3
  if (level === 0) return ''
  const parts: string[] = []
  if (style.attributes & Attribute.Bold) parts.push('1')
  if (style.attributes & Attribute.Dim) parts.push('2')
  if (style.attributes & Attribute.Italic) parts.push('3')
  if (style.attributes & Attribute.Underline) parts.push('4')
  if (style.attributes & Attribute.Blink) parts.push('5')
  if (style.attributes & Attribute.Inverse) parts.push('7')
  if (style.attributes & Attribute.Hidden) parts.push('8')
  if (style.attributes & Attribute.Strikethrough) parts.push('9')
  parts.push(...colorToSgr(style.fg, false, level), ...colorToSgr(style.bg, true, level))
  if (parts.length === 0) return ''
  return `\u001b[${parts.join(';')}m`
}

export function colorToSgr(color: ColorInput, background: boolean, level: 0 | 1 | 2 | 3): string[] {
  const base = background ? 48 : 38
  const simpleBase = background ? 40 : 30
  switch (color.type) {
    case 'default':
      return []
    case 'ansi':
      return [String(color.code)]
    case 'ansi256': {
      if (level >= 2) return [`${base};5;${color.index}`]
      if (level === 1) return [String(simpleBase + (color.index % 8))]
      return []
    }
    case 'rgb': {
      if (level >= 3) return [`${base};2;${color.r};${color.g};${color.b}`]
      if (level === 2) return [`${base};5;${rgbToAnsi256(color.r, color.g, color.b)}`]
      const code = rgbToAnsi16(color.r, color.g, color.b)
      return [String(simpleBase + (code % 8))]
    }
  }
}

export function rgbToAnsi256(r: number, g: number, b: number): number {
  if (r === g && g === b) {
    if (r < 8) return 16
    if (r > 248) return 231
    return Math.round(((r - 8) / 247) * 24) + 232
  }
  return 16 + 36 * Math.round((r / 255) * 5) + 6 * Math.round((g / 255) * 5) + Math.round((b / 255) * 5)
}

export function rgbToAnsi16(r: number, g: number, b: number): number {
  const value = Math.max(r, g, b)
  if (value < 8) return 0
  let code = 0
  if (value > 128) code += 60
  if (r === value) code += 1
  else if (g === value) code += 2
  else code += 4
  return code
}
