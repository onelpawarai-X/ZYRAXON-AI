// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Namespaced debug logging with `DEBUG`-style enable/disable patterns, ANSI
 * colours, printf-style formatters, per-namespace timers and JSON output.
 */

import { inspect } from "node:util"
import { format as formatDuration } from "@zyraxon-ai/own-ms"

export type DebugLogger = (line: string) => void
export type DebugFormat = "human" | "json"

export interface DebugOptions {
  color?: number | string
  log?: DebugLogger
  format?: DebugFormat
  /** Inherit the parent's colour when created through `extend`. */
  inheritColor?: boolean
}

const COLORS = [
  20, 21, 26, 27, 32, 33, 38, 39, 40, 41, 42, 43, 44, 45, 49, 50, 51, 54, 55, 56, 57, 62, 63, 68, 69, 74, 75, 76, 77, 78,
  79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106,
  107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130,
  131, 132, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153, 154,
  155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178,
  179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202,
  203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221, 222, 223, 224, 225, 226,
  227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 239, 240, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250,
  251, 252, 253, 254, 255,
]

let names: string[] = []
let skips: string[] = []
let disabled = false
let logFn: DebugLogger = (line) => {
  process.stderr.write(`${line}\n`)
}
let formatMode: DebugFormat = process.env.DEBUG_FORMAT === "json" ? "json" : "human"
let colorsEnabled = process.env.DEBUG_COLORS === "1" || (process.env.DEBUG_COLORS !== "0" && Boolean(process.stderr.isTTY))
const patternCache = new Map<string, RegExp>()
const instances = new Map<string, DebugInstance>()
const lastTimes = new Map<string, number>()

function compilePattern(pattern: string): RegExp {
  const cached = patternCache.get(pattern)
  if (cached) return cached
  const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/g, "\\$&").replace(/\*/g, ".*?")
  const regex = new RegExp(`^${escaped}$`)
  patternCache.set(pattern, regex)
  return regex
}

function isEnabled(namespace: string): boolean {
  if (disabled) return false
  for (const skip of skips) if (compilePattern(skip).test(namespace)) return false
  for (const name of names) if (compilePattern(name).test(namespace)) return true
  return false
}

function enable(namespaces: string): void {
  disabled = false
  const split = String(namespaces ?? "")
    .split(/[\s,]+/)
    .filter(Boolean)
  skips = split.filter((part) => part.startsWith("-")).map((part) => part.slice(1))
  names = split.filter((part) => !part.startsWith("-"))
}

function disable(): void {
  disabled = true
  names = []
  skips = []
}

function humanize(ms: number): string {
  return formatDuration(ms) ?? `${ms}ms`
}

function colorCode(namespace: string): number {
  let hash = 0
  for (let i = 0; i < namespace.length; i++) hash = (hash * 31 + namespace.charCodeAt(i)) | 0
  return COLORS[Math.abs(hash) % COLORS.length]!
}

function colorize(namespace: string, color: number | string, enabled: boolean): string {
  if (!enabled) return namespace
  const code = typeof color === "number" ? `5;${color}` : color
  return `\u001b[${code}m${namespace}\u001b[0m`
}

function serialize(value: unknown): unknown {
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack }
  return value
}

const FORMATTER = /%([sdifjoOc%])/g

/** printf-style formatting: `%s %d %i %f %j %o %O %c %%`. */
export function formatArgs(args: readonly unknown[]): string {
  if (!args.length) return ""
  let index = 1
  const first = args[0]
  const format = typeof first === "string" ? first : null
  if (!format) return args.map((arg) => (typeof arg === "string" ? arg : inspect(arg, { depth: 4 }))).join(" ")
  const rendered = format.replace(FORMATTER, (match, token: string) => {
    if (token === "%") return "%"
    if (index >= args.length) return match
    const value = args[index++]
    switch (token) {
      case "s":
        return typeof value === "string" ? value : String(value)
      case "d":
      case "i":
        return String(Number.parseInt(String(value), 10))
      case "f":
        return String(Number.parseFloat(String(value)))
      case "j":
        try {
          return JSON.stringify(value)
        } catch {
          return "[Circular]"
        }
      case "o":
      case "O":
        return inspect(value, { depth: Number(process.env.DEBUG_DEPTH ?? 4), showHidden: process.env.DEBUG_SHOW_HIDDEN === "1" })
      case "c":
        return ""
      default:
        return match
    }
  })
  const rest = args.slice(index)
  return rest.length ? `${rendered} ${rest.map((arg) => (typeof arg === "string" ? arg : inspect(arg, { depth: 4 }))).join(" ")}` : rendered
}

export interface DebugInstance {
  (...args: unknown[]): void
  namespace: string
  readonly enabled: boolean
  color: number | string
  format: DebugFormat
  log?: DebugLogger
  formatArgs: (args: readonly unknown[]) => string
  extend: (namespace: string, delimiter?: string) => DebugInstance
  destroy: () => void
}

function createDebugger(namespace: string, options: DebugOptions = {}): DebugInstance {
  const instance = ((...args: unknown[]) => {
    if (!instance.enabled) return
    const now = createDebug.diff()
    const previous = lastTimes.get(namespace)
    lastTimes.set(namespace, now)
    const diff = previous === undefined ? 0 : now - previous
    const logger = instance.log ?? logFn
    if ((instance.format ?? formatMode) === "json") {
      logger(JSON.stringify({ time: new Date(now).toISOString(), namespace, diff, args: args.map(serialize) }))
      return
    }
    const head = `${colorize(namespace, instance.color, createDebug.useColors)} ${createDebug.hideDate ? "" : `${new Date(now).toISOString()} `}+${humanize(diff)}`
    logger(`${head} ${instance.formatArgs(args)}`)
  }) as DebugInstance

  instance.namespace = namespace
  instance.color = options.color ?? colorCode(namespace)
  instance.format = options.format ?? formatMode
  if (options.log) instance.log = options.log
  instance.formatArgs = formatArgs
  instance.extend = (child, delimiter = ":") => {
    const childNamespace = `${namespace}${delimiter}${child}`
    return createDebug(childNamespace, { inheritColor: true, color: instance.color, format: instance.format })
  }
  instance.destroy = () => {
    instances.delete(namespace)
    lastTimes.delete(namespace)
  }
  Object.defineProperty(instance, "enabled", {
    enumerable: true,
    get: () => isEnabled(namespace),
  })
  instances.set(namespace, instance)
  return instance
}

export interface CreateDebug {
  (namespace: string, options?: DebugOptions): DebugInstance
  enable: (namespaces: string) => void
  disable: () => void
  enabled: (namespace: string) => boolean
  humanize: (ms: number) => string
  formatArgs: (args: readonly unknown[]) => string
  log: DebugLogger
  names: readonly string[]
  skips: readonly string[]
  useColors: boolean
  hideDate: boolean
  format: DebugFormat
  diff: () => number
  instances: ReadonlyMap<string, DebugInstance>
  reset: () => void
}

export const createDebug = ((namespace: string, options?: DebugOptions) => createDebugger(namespace, options)) as CreateDebug

createDebug.enable = enable
createDebug.disable = disable
createDebug.enabled = isEnabled
createDebug.humanize = humanize
createDebug.formatArgs = formatArgs
Object.defineProperty(createDebug, "log", {
  enumerable: true,
  get: () => logFn,
  set: (value: DebugLogger) => {
    logFn = value
  },
})
Object.defineProperty(createDebug, "names", { enumerable: true, get: () => names })
Object.defineProperty(createDebug, "skips", { enumerable: true, get: () => skips })
Object.defineProperty(createDebug, "useColors", {
  enumerable: true,
  get: () => colorsEnabled,
  set: (value: boolean) => {
    colorsEnabled = Boolean(value)
  },
})
createDebug.hideDate = process.env.DEBUG_HIDE_DATE === "1"
Object.defineProperty(createDebug, "format", {
  enumerable: true,
  get: () => formatMode,
  set: (value: DebugFormat) => {
    formatMode = value
    for (const instance of instances.values()) instance.format = value
  },
})
createDebug.diff = () => Date.now()
Object.defineProperty(createDebug, "instances", { enumerable: true, get: () => instances as ReadonlyMap<string, DebugInstance> })
createDebug.reset = () => {
  disable()
  instances.clear()
  lastTimes.clear()
  patternCache.clear()
  createDebug.useColors = false
  createDebug.hideDate = false
  formatMode = "human"
  logFn = (line) => process.stderr.write(`${line}\n`)
}

if (process.env.DEBUG) enable(process.env.DEBUG)

export default createDebug
