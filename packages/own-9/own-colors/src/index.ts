// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * ANSI color and style engine.
 *
 * Replaces the `colors` package with a typed, instance-based API:
 *
 * ```ts
 * import { colors, createColors } from '@zyraxon-ai/own-colors'
 * colors.red('error')
 * colors.bold.bgBlue('banner')
 * colors.rgb(255, 128, 0)('accent')
 * colors.hex('#00d1ff').underline('link')
 * ```
 *
 * Styles are chainable, nesting-safe (inner resets re-open the outer style) and
 * downgraded automatically to the colour level the output supports.
 */

export type ColorLevel = 0 | 1 | 2 | 3

export interface ColorSupport {
  level: ColorLevel
  basic: boolean
  ansi256: boolean
  truecolor: boolean
}

export interface StyleSpec {
  /** SGR sequence opened by the style, e.g. `\u001b[31m`. */
  open: string
  /** SGR sequence closing the style, e.g. `\u001b[39m`. */
  close: string
  /** Minimum colour level required for the style to emit anything. */
  level: ColorLevel
}

export interface ColorsOptions {
  enabled?: boolean
  level?: ColorLevel
}

const RESET = '\u001b[0m'

const FG: Record<string, number> = {
  black: 30,
  red: 31,
  green: 32,
  yellow: 33,
  blue: 34,
  magenta: 35,
  cyan: 36,
  white: 37,
  gray: 90,
  grey: 90,
  blackBright: 90,
  redBright: 91,
  greenBright: 92,
  yellowBright: 93,
  blueBright: 94,
  magentaBright: 95,
  cyanBright: 96,
  whiteBright: 97,
}

const BG: Record<string, number> = {
  bgBlack: 40,
  bgRed: 41,
  bgGreen: 42,
  bgYellow: 43,
  bgBlue: 44,
  bgMagenta: 45,
  bgCyan: 46,
  bgWhite: 47,
  bgGray: 100,
  bgGrey: 100,
  bgBlackBright: 100,
  bgRedBright: 101,
  bgGreenBright: 102,
  bgYellowBright: 103,
  bgBlueBright: 104,
  bgMagentaBright: 105,
  bgCyanBright: 106,
  bgWhiteBright: 107,
}

const MODIFIERS: Record<string, [number, number]> = {
  reset: [0, 0],
  bold: [1, 22],
  dim: [2, 22],
  italic: [3, 23],
  underline: [4, 24],
  blink: [5, 25],
  inverse: [7, 27],
  hidden: [8, 28],
  strikethrough: [9, 29],
  overline: [53, 55],
}

/** 8-bit palette entry for the classic 16 colors, used for 256/truecolor downgrades. */
const BASIC_256: Record<number, number> = {
  30: 0,
  31: 1,
  32: 2,
  33: 3,
  34: 4,
  35: 5,
  36: 6,
  37: 7,
  90: 8,
  91: 9,
  92: 10,
  93: 11,
  94: 12,
  95: 13,
  96: 14,
  97: 15,
}

export function detectColorSupport(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {},
  isTTY = typeof process !== 'undefined' ? Boolean(process.stdout?.isTTY) : false,
): ColorSupport {
  const force = env.FORCE_COLOR
  const noColor = 'NO_COLOR' in env && env.NO_COLOR !== ''
  const term = env.TERM ?? ''
  const colorterm = env.COLORTERM ?? ''

  let level: ColorLevel
  if (force !== undefined) {
    if (force === '0' || force === 'false') level = 0
    else if (force === '1' || force === 'true') level = 1
    else if (force === '2') level = 2
    else if (force === '3') level = 3
    else level = 1
  } else if (noColor) {
    level = 0
  } else if (colorterm === 'truecolor' || colorterm === '24bit' || /-truecolor$/.test(term)) {
    level = 3
  } else if (term === 'dumb') {
    level = 0
  } else if (isTTY) {
    level = /256/.test(term) ? 2 : 1
  } else {
    level = 0
  }

  return {
    level,
    basic: level >= 1,
    ansi256: level >= 2,
    truecolor: level >= 3,
  }
}

export function supportsColor(
  env?: Record<string, string | undefined>,
  isTTY?: boolean,
): boolean {
  return detectColorSupport(env, isTTY).basic
}

function clampChannel(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(255, Math.round(value)))
}

export function rgbToAnsi256(r: number, g: number, b: number): number {
  const red = clampChannel(r)
  const green = clampChannel(g)
  const blue = clampChannel(b)
  if (red === green && green === blue) {
    if (red < 8) return 16
    if (red > 248) return 231
    return Math.round(((red - 8) / 247) * 24) + 232
  }
  return 16 + 36 * Math.round((red / 255) * 5) + 6 * Math.round((green / 255) * 5) + Math.round((blue / 255) * 5)
}

export function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace(/^#/, '')
  if (!/^[0-9a-f]{3}$|^[0-9a-f]{6}$/i.test(value)) throw new TypeError(`invalid hex color: ${hex}`)
  const full =
    value.length === 3
      ? value
          .split('')
          .map((char) => char + char)
          .join('')
      : value
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ]
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((channel) => clampChannel(channel).toString(16).padStart(2, '0')).join('')}`
}

export type StyleFn = ((input: string) => string) & {
  open: string
  close: string
  readonly enabled: boolean
}

export type Chainable = StyleFn & Record<string, StyleFn>

/** Every built-in style, typed so consumers get completion and safety. */
export interface NamedStyles {
  readonly black: Chainable
  readonly red: Chainable
  readonly green: Chainable
  readonly yellow: Chainable
  readonly blue: Chainable
  readonly magenta: Chainable
  readonly cyan: Chainable
  readonly white: Chainable
  readonly gray: Chainable
  readonly grey: Chainable
  readonly blackBright: Chainable
  readonly redBright: Chainable
  readonly greenBright: Chainable
  readonly yellowBright: Chainable
  readonly blueBright: Chainable
  readonly magentaBright: Chainable
  readonly cyanBright: Chainable
  readonly whiteBright: Chainable
  readonly bgBlack: Chainable
  readonly bgRed: Chainable
  readonly bgGreen: Chainable
  readonly bgYellow: Chainable
  readonly bgBlue: Chainable
  readonly bgMagenta: Chainable
  readonly bgCyan: Chainable
  readonly bgWhite: Chainable
  readonly bgGray: Chainable
  readonly bgGrey: Chainable
  readonly bgBlackBright: Chainable
  readonly bgRedBright: Chainable
  readonly bgGreenBright: Chainable
  readonly bgYellowBright: Chainable
  readonly bgBlueBright: Chainable
  readonly bgMagentaBright: Chainable
  readonly bgCyanBright: Chainable
  readonly bgWhiteBright: Chainable
  readonly reset: Chainable
  readonly bold: Chainable
  readonly dim: Chainable
  readonly italic: Chainable
  readonly underline: Chainable
  readonly blink: Chainable
  readonly inverse: Chainable
  readonly hidden: Chainable
  readonly strikethrough: Chainable
  readonly overline: Chainable
}

export interface Colors extends NamedStyles {
  enabled: boolean
  level: ColorLevel
  support: ColorSupport
  readonly isSupported: boolean
  enable(): Colors
  disable(): Colors
  setLevel(level: ColorLevel): Colors
  strip(input: string): string
  rgb(r: number, g: number, b: number): Chainable
  bgRgb(r: number, g: number, b: number): Chainable
  hex(hex: string): Chainable
  bgHex(hex: string): Chainable
  ansi256(code: number): Chainable
  bgAnsi256(code: number): Chainable
  theme(name: string): Record<string, StyleFn>
  setTheme(name: string, styles: Record<string, StyleSpec>): void
  style(spec: StyleSpec): Chainable
  readonly [name: string]: unknown
}

const ANSI_PATTERN = /\u001b\[[0-9;]*m/g

export function strip(input: string): string {
  return input.replace(ANSI_PATTERN, '')
}

/**
 * Wrap `input` in `open`/`close` while keeping the style active across nested
 * resets: every reset inside the payload is followed by a fresh `open`.
 */
export function paint(input: string, open: string, close: string): string {
  if (open === '' || input === '') return input
  const guarded = input.split(close).join(close + open)
  return open + guarded + close
}

interface ResolvedStyle extends StyleSpec {
  name?: string
}

function resolveNamedStyle(name: string, level: ColorLevel): ResolvedStyle | undefined {
  if (name in MODIFIERS) {
    const [open, close] = MODIFIERS[name]!
    return { name, open: `\u001b[${open}m`, close: `\u001b[${close}m`, level: 1 }
  }
  if (name in FG) {
    const code = FG[name]!
    return { name, open: `\u001b[${code}m`, close: '\u001b[39m', level: 1 }
  }
  if (name in BG) {
    const code = BG[name]!
    return { name, open: `\u001b[${code}m`, close: '\u001b[49m', level: 1 }
  }
  return undefined
}

function downLevel(spec: StyleSpec, level: ColorLevel): StyleSpec {
  if (spec.level <= level) return spec
  // Truecolor/256 styles degrade to the closest basic colour where possible.
  const match = /\u001b\[(38|48);5;(\d+)m/.exec(spec.open)
  if (match && level === 1) {
    const palette = Number(match[2])
    const base = palette < 16 ? palette : palette >= 232 ? 8 : 8
    const code = (match[1] === '38' ? 30 : 40) + (base % 8)
    return { open: `\u001b[${code}m`, close: match[1] === '38' ? '\u001b[39m' : '\u001b[49m', level: 1 }
  }
  if (level === 0) return { open: '', close: '', level: 0 }
  return spec
}

export function createColors(options: ColorsOptions = {}): Colors {
  const support = detectColorSupport()
  let enabled = options.enabled ?? support.level > 0
  let level: ColorLevel = options.level ?? support.level

  const makeStyle = (spec: ResolvedStyle, chain: ResolvedStyle[] = []): Chainable => {
    const chainOpen = chain.map((entry) => entry.open).join('')
    const chainClose = chain
      .map((entry) => entry.close)
      .reverse()
      .join('')
    const effective = enabled && level > 0 ? downLevel(spec, level) : { open: '', close: '', level: 0 as ColorLevel }
    const open = chainOpen + effective.open
    const close = effective.close + chainClose

    const fn = ((input: string): string => {
      if (!enabled || open === '') return input
      return paint(input, open, close)
    }) as Chainable

    Object.defineProperty(fn, 'open', { value: open, enumerable: true })
    Object.defineProperty(fn, 'close', { value: close, enumerable: true })
    Object.defineProperty(fn, 'enabled', { get: () => enabled && open !== '' })

    return new Proxy(fn, {
      get(target, property, receiver) {
        if (property in target) return Reflect.get(target, property, receiver)
        if (typeof property !== 'string') return undefined
        const named = resolveNamedStyle(property, level)
        if (!named) return undefined
        return makeStyle(named, [...chain, spec])
      },
    })
  }

  const custom: Record<string, ResolvedStyle> = {}

  const styleFor = (name: string): Chainable | undefined => {
    const resolved = custom[name] ?? resolveNamedStyle(name, level)
    if (!resolved) return undefined
    return makeStyle(resolved)
  }

  const colors = {
    get enabled() {
      return enabled
    },
    set enabled(value: boolean) {
      enabled = value
    },
    get level() {
      return level
    },
    set level(value: ColorLevel) {
      level = value
    },
    support,
    get isSupported() {
      return enabled && level > 0
    },
    enable() {
      enabled = true
      return colors as unknown as Colors
    },
    disable() {
      enabled = false
      return colors as unknown as Colors
    },
    setLevel(next: ColorLevel) {
      level = next
      enabled = next > 0
      return colors as unknown as Colors
    },
    strip,
    rgb(r: number, g: number, b: number) {
      if (level >= 3) return makeStyle({ open: `\u001b[38;2;${clampChannel(r)};${clampChannel(g)};${clampChannel(b)}m`, close: '\u001b[39m', level: 3 })
      return makeStyle({ open: `\u001b[38;5;${rgbToAnsi256(r, g, b)}m`, close: '\u001b[39m', level: 2 })
    },
    bgRgb(r: number, g: number, b: number) {
      if (level >= 3) return makeStyle({ open: `\u001b[48;2;${clampChannel(r)};${clampChannel(g)};${clampChannel(b)}m`, close: '\u001b[49m', level: 3 })
      return makeStyle({ open: `\u001b[48;5;${rgbToAnsi256(r, g, b)}m`, close: '\u001b[49m', level: 2 })
    },
    hex(value: string) {
      const [r, g, b] = hexToRgb(value)
      return colors.rgb(r, g, b)
    },
    bgHex(value: string) {
      const [r, g, b] = hexToRgb(value)
      return colors.bgRgb(r, g, b)
    },
    ansi256(code: number) {
      return makeStyle({ open: `\u001b[38;5;${clampChannel(code)}m`, close: '\u001b[39m', level: 2 })
    },
    bgAnsi256(code: number) {
      return makeStyle({ open: `\u001b[48;5;${clampChannel(code)}m`, close: '\u001b[49m', level: 2 })
    },
    theme(name: string) {
      const result: Record<string, StyleFn> = {}
      for (const key of Object.keys(custom)) {
        if (key.startsWith(`${name}.`)) result[key.slice(name.length + 1)] = makeStyle(custom[key]!)
      }
      return result
    },
    setTheme(name: string, styles: Record<string, StyleSpec>) {
      for (const [key, spec] of Object.entries(styles)) {
        custom[`${name}.${key}`] = { ...spec, name: `${name}.${key}` }
        custom[key] = { ...spec, name: key }
      }
    },
    style(spec: StyleSpec) {
      return makeStyle({ ...spec, name: 'custom' })
    },
  }

  return new Proxy(colors, {
    get(target, property, receiver) {
      if (Reflect.has(target, property)) return Reflect.get(target, property, receiver)
      if (typeof property !== 'string') return undefined
      return styleFor(property)
    },
    has(target, property) {
      if (Reflect.has(target, property)) return true
      return typeof property === 'string' && Boolean(custom[property] ?? resolveNamedStyle(property, level))
    },
  }) as unknown as Colors
}

/** Process-wide default instance. */
export const colors: Colors = createColors()

export const colorNames = Object.freeze({
  foreground: Object.keys(FG),
  background: Object.keys(BG),
  modifiers: Object.keys(MODIFIERS),
})

export { RESET, BASIC_256 }
