// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Namespaced debug logging.
 *
 * Behavioural superset of `debug`: the same `enable('a:*,-a:noisy')` pattern
 * language and `%s/%d/%j/%o/%O` formatters, plus deterministic sampling,
 * secret redaction, structured JSON loggers and injectable sinks/clocks so the
 * whole pipeline is testable without touching the process streams.
 */
import { inspect } from 'node:util'
import { humanize } from '@zyraxon-ai/own-obs-ms'

export interface Sink {
  write(line: string): void
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export const LEVELS: readonly LogLevel[] = ['debug', 'info', 'warn', 'error']
const LEVEL_WEIGHT: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }

export interface DebugOptions {
  /** Force colour on/off (default: TTY detection + `NO_COLOR`). */
  colors?: boolean
  /** Destination for rendered lines (default: `process.stderr`). */
  sink?: Sink
  /** Clock used for the `+Nms` diff (default: `Date.now`). */
  now?: () => number
  /** Keep only 1 in `1/sample` lines (default `1` = keep all). */
  sample?: number
  /** Patterns replaced with `[redacted]` in the rendered output. */
  redact?: readonly (string | RegExp)[]
  /** Redact values of these keys in structured fields. */
  redactKeys?: readonly string[]
  /** Emit JSON lines instead of the human format. */
  json?: boolean
  /** Structured field defaults. */
  fields?: Record<string, unknown>
}

export interface DebugMetrics {
  lines: number
  suppressed: number
  enabledChecks: number
  errors: number
}

const metrics: DebugMetrics = { lines: 0, suppressed: 0, enabledChecks: 0, errors: 0 }
const perNamespace = new Map<string, DebugMetrics>()

function namespaceMetrics(namespace: string): DebugMetrics {
  let entry = perNamespace.get(namespace)
  if (!entry) {
    entry = { lines: 0, suppressed: 0, enabledChecks: 0, errors: 0 }
    perNamespace.set(namespace, entry)
  }
  return entry
}

export function getMetrics(): DebugMetrics & { namespaces: Record<string, DebugMetrics> } {
  return { ...metrics, namespaces: Object.fromEntries(perNamespace) }
}

export function resetMetrics(): void {
  metrics.lines = 0
  metrics.suppressed = 0
  metrics.enabledChecks = 0
  metrics.errors = 0
  perNamespace.clear()
}

/* ------------------------------------------------------------------ patterns */

let names = ''
let skips: string[] = []
const patternCache = new Map<string, RegExp>()

function toRegExp(pattern: string): RegExp {
  const cached = patternCache.get(pattern)
  if (cached) return cached
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*?')
  const regexp = new RegExp(`^${escaped}$`)
  patternCache.set(pattern, regexp)
  return regexp
}

/** Enable namespaces. Returns the resulting spec string. */
export function enable(namespaces: string): string {
  names = namespaces
  skips = []
  for (const raw of namespaces.split(/[\s,]+/)) {
    if (raw && raw[0] === '-') skips.push(raw.slice(1))
  }
  patternCache.clear()
  return names
}

export function disable(): string {
  const previous = names
  names = ''
  skips = []
  patternCache.clear()
  return previous
}

export function getNamespaces(): string {
  return names
}

/** True when the namespace is enabled by the current pattern set. */
export function enabled(namespace: string): boolean {
  metrics.enabledChecks++
  if (namespace.endsWith('*')) return true
  for (const skip of skips) if (toRegExp(skip).test(namespace)) return false
  if (names === '') return false
  if (names === '*') return true
  for (const pattern of names.split(/[\s,]+/)) {
    if (!pattern || pattern[0] === '-') continue
    if (toRegExp(pattern).test(namespace)) return true
  }
  return false
}

/* ----------------------------------------------------------------- rendering */

const COLOR_CODES = [99, 39, 41, 214, 203, 205, 43, 141]
const HEX_COLORS = ['#8b5cf6', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6', '#a855f7']

function hash(value: string): number {
  let h = 0
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0
  return Math.abs(h)
}

export function namespaceColor(namespace: string): string {
  return HEX_COLORS[hash(namespace) % HEX_COLORS.length]!
}

function paint(text: string, namespace: string, useColors: boolean): string {
  if (!useColors) return text
  const code = COLOR_CODES[hash(namespace) % COLOR_CODES.length]!
  return `\u001B[38;5;${code}m${text}\u001B[39m`
}

function dim(text: string, useColors: boolean): string {
  return useColors ? `\u001B[90m${text}\u001B[39m` : text
}

function compileRedactions(options: DebugOptions): RegExp[] {
  return (options.redact ?? []).map((rule) =>
    typeof rule === 'string' ? new RegExp(rule.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : rule,
  )
}

function redactText(text: string, rules: readonly RegExp[]): string {
  let output = text
  for (const rule of rules) {
    output = output.replace(rule, (match: string, prefix?: string) => {
      if (typeof prefix === 'string') return `${prefix}[redacted]`
      const separator = Math.max(match.search(/[:=]\s*/), -1)
      const head = separator >= 0 ? match.slice(0, match.indexOf('=', separator) >= 0 ? match.indexOf('=', separator) + 1 : separator + 1) : ''
      return `${head}[redacted]`
    })
  }
  return output
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function redactValue(value: unknown, keys: readonly string[], depth = 0): unknown {
  if (depth > 6) return '[depth-limit]'
  if (Array.isArray(value)) return value.map((entry) => redactValue(entry, keys, depth + 1))
  if (!isPlainObject(value)) return value
  const output: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    output[key] = keys.some((candidate) => key.toLowerCase().includes(candidate.toLowerCase()))
      ? '[redacted]'
      : redactValue(entry, keys, depth + 1)
  }
  return output
}

function formatValue(value: unknown, useColors: boolean): string {
  if (typeof value === 'string') return value
  return inspect(value, { depth: 4, colors: useColors, breakLength: 120, compact: 3 })
}

/** `%s %d %i %f %j %o %O %c %%` formatter, compatible with `debug`/`util.format`. */
export function formatArgs(args: readonly unknown[], options: { colors?: boolean } = {}): string {
  const useColors = options.colors ?? false
  if (args.length === 0) return ''
  const first = args[0]
  if (typeof first !== 'string') return args.map((value) => formatValue(value, useColors)).join(' ')

  let index = 1
  const rest: string[] = []
  const rendered = first.replace(/%([a-zA-Z%])/g, (match, token: string) => {
    if (token === '%') return '%'
    if (index >= args.length) return match
    const value = args[index++]
    switch (token) {
      case 's':
        return typeof value === 'string' ? value : formatValue(value, useColors)
      case 'd':
      case 'i':
        return String(typeof value === 'bigint' ? value : Number(value))
      case 'f':
        return String(Number.parseFloat(String(value)))
      case 'j':
        try {
          return JSON.stringify(value)
        } catch {
          return '[Circular]'
        }
      case 'o':
      case 'O':
        return formatValue(value, useColors)
      case 'c':
        return ''
      default:
        return match
    }
  })
  for (; index < args.length; index++) rest.push(formatValue(args[index], useColors))
  return rest.length > 0 ? `${rendered} ${rest.join(' ')}` : rendered
}

/* --------------------------------------------------------------- debugger API */

export interface Debug {
  (formatter: unknown, ...args: unknown[]): void
  readonly namespace: string
  readonly enabled: boolean
  readonly color: string
  extend(namespace: string, options?: DebugOptions): Debug
  child(fields: Record<string, unknown>): Debug
  /** Milliseconds since this namespace last logged. */
  diff(): number
  destroy(): void
}

interface DebugState {
  lastLog: number
  calls: number
}

export function createDebug(namespace: string, options: DebugOptions = {}): Debug {
  const state: DebugState = { lastLog: 0, calls: 0 }
  const useColors = options.colors ?? (Boolean(process.stderr.isTTY) && !process.env.NO_COLOR)
  const sink: Sink = options.sink ?? { write: (line) => void process.stderr.write(line) }
  const now = options.now ?? Date.now
  const rules = compileRedactions(options)
  const redactKeys = options.redactKeys ?? []
  const sample = Math.min(1, Math.max(0, options.sample ?? 1))
  const localMetrics = namespaceMetrics(namespace)

  const debug = ((formatter: unknown, ...args: unknown[]) => {
    if (!enabled(namespace)) return
    state.calls++
    if (sample < 1) {
      const keepEvery = Math.max(1, Math.round(1 / sample))
      if (state.calls % keepEvery !== 0) {
        metrics.suppressed++
        localMetrics.suppressed++
        return
      }
    }
    const timestamp = now()
    const elapsed = state.lastLog === 0 ? 0 : timestamp - state.lastLog
    state.lastLog = timestamp
    try {
      let body = formatArgs([formatter, ...args], { colors: useColors })
      if (rules.length > 0) body = redactText(body, rules)
      let line: string
      if (options.json) {
        const payload = {
          time: new Date(timestamp).toISOString(),
          ns: namespace,
          level: 'debug',
          msg: body,
          ...(options.fields ? { fields: redactValue(options.fields, redactKeys) } : {}),
        }
        line = `${JSON.stringify(payload)}\n`
      } else {
        const prefix = paint(namespace, namespace, useColors)
        const suffix = elapsed > 0 ? dim(` +${humanize(elapsed, { maxUnits: 1 })}`, useColors) : ''
        line = `${prefix}${suffix} ${body}\n`
      }
      sink.write(line)
      metrics.lines++
      localMetrics.lines++
    } catch (error) {
      metrics.errors++
      localMetrics.errors++
      sink.write(`${namespace} [format error: ${(error as Error).message}]\n`)
    }
  }) as Debug

  Object.defineProperties(debug, {
    namespace: { value: namespace, enumerable: true },
    enabled: { get: () => enabled(namespace), enumerable: true },
    color: { get: () => namespaceColor(namespace), enumerable: true },
  })

  debug.diff = () => (state.lastLog === 0 ? 0 : now() - state.lastLog)
  debug.extend = (suffix: string, overrides: DebugOptions = {}) =>
    createDebug(`${namespace}:${suffix}`, { ...options, ...overrides })
  debug.child = (fields: Record<string, unknown>) =>
    createDebug(namespace, { ...options, fields: { ...(options.fields ?? {}), ...fields } })
  debug.destroy = () => {
    state.lastLog = 0
  }
  return debug
}

/* ------------------------------------------------------------ structured logger */

export interface StructuredLogger {
  readonly namespace: string
  debug(message: string, fields?: Record<string, unknown>): void
  info(message: string, fields?: Record<string, unknown>): void
  warn(message: string, fields?: Record<string, unknown>): void
  error(message: string, fields?: Record<string, unknown>): void
  child(fields: Record<string, unknown>): StructuredLogger
  enabled(level?: LogLevel): boolean
}

export interface LoggerOptions extends DebugOptions {
  /** Minimum level emitted (default `info`). */
  level?: LogLevel
}

export function createLogger(namespace: string, options: LoggerOptions = {}): StructuredLogger {
  const sink: Sink = options.sink ?? { write: (line) => void process.stderr.write(line) }
  const now = options.now ?? Date.now
  const minLevel = LEVEL_WEIGHT[options.level ?? 'info']
  const rules = compileRedactions(options)
  const redactKeys = options.redactKeys ?? []
  const localMetrics = namespaceMetrics(namespace)
  const useColors = options.colors ?? (Boolean(process.stderr.isTTY) && !process.env.NO_COLOR)

  const emit = (level: LogLevel, message: string, fields: Record<string, unknown> = {}) => {
    if (LEVEL_WEIGHT[level] < minLevel || !enabled(namespace)) return
    const merged = { ...(options.fields ?? {}), ...fields }
    const safeMessage = rules.length > 0 ? redactText(message, rules) : message
    const safeFields = redactValue(merged, redactKeys) as Record<string, unknown>
    const hasFields = Object.keys(merged).length > 0
    const line = options.json
      ? JSON.stringify({
          time: new Date(now()).toISOString(),
          level,
          ns: namespace,
          msg: safeMessage,
          ...(hasFields ? { fields: safeFields } : {}),
        })
      : `${paint(namespace, namespace, useColors)} ${level.toUpperCase()} ${safeMessage}${
          hasFields ? ` ${JSON.stringify(safeFields)}` : ''
        }`
    sink.write(`${line}\n`)
    metrics.lines++
    localMetrics.lines++
  }

  return {
    namespace,
    debug: (message, fields) => emit('debug', message, fields),
    info: (message, fields) => emit('info', message, fields),
    warn: (message, fields) => emit('warn', message, fields),
    error: (message, fields) => emit('error', message, fields),
    child: (fields) => createLogger(namespace, { ...options, fields: { ...(options.fields ?? {}), ...fields } }),
    enabled: (level = 'debug') => LEVEL_WEIGHT[level] >= minLevel && enabled(namespace),
  }
}

/* --------------------------------------------------------------- configuration */

export interface ConfigureOptions extends DebugOptions {
  /** Pattern string, taking precedence over the environment. */
  namespaces?: string
}

let configured = false

/** Apply patterns from an explicit string or from `ZYRAXON_DEBUG`/`DEBUG`. */
export function configure(options: ConfigureOptions = {}): string {
  configured = true
  const patterns = options.namespaces ?? process.env.ZYRAXON_DEBUG ?? process.env.DEBUG ?? ''
  return enable(patterns)
}

export function isConfigured(): boolean {
  return configured
}

configure()

export const formatters = {
  j: (value: unknown) => {
    try {
      return JSON.stringify(value)
    } catch {
      return '[Circular]'
    }
  },
  o: (value: unknown) => inspect(value, { depth: 4, compact: 3 }),
  s: (value: unknown) => String(value),
  d: (value: unknown) => String(Number(value)),
}
