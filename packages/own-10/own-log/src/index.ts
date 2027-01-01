// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Structured logger for desktop and CLI processes.
 *
 * Replaces `electron-log` with scoped loggers, pluggable transports, file
 * rotation, redaction, hooks and metrics. Everything that touches the outside
 * world (clock, streams, filesystem paths) is injectable so tests exercise the
 * real code paths without flakiness.
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const LOG_LEVELS = ['error', 'warn', 'info', 'verbose', 'debug', 'silly'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

export interface LogError {
  name: string
  message: string
  stack?: string
  cause?: string
  code?: string
}

export interface LogRecord {
  level: LogLevel
  message: string
  scope: string
  timestamp: string
  data: unknown[]
  error?: LogError
  pid: number
}

export interface Transport {
  write(record: LogRecord, formatted: string): void
  flush?(): void | Promise<void>
  close?(): void
}

export interface FormatOptions {
  json?: boolean
  template?: string
  colorize?: boolean
}

export interface RedactOptions {
  keys?: string[]
  replacement?: string
  maxDepth?: number
}

export interface LoggerHooks {
  beforeWrite?: (record: LogRecord) => LogRecord | void
  afterWrite?: (record: LogRecord, transport: Transport) => void
  onError?: (error: unknown, record: LogRecord) => void
}

export interface LoggerOptions {
  level?: LogLevel
  scope?: string
  transports?: Transport[]
  format?: FormatOptions
  redact?: RedactOptions
  hooks?: LoggerHooks
  now?: () => Date
  pid?: number
}

const DEFAULT_REDACT_KEYS = ['password', 'passwd', 'secret', 'token', 'authorization', 'apikey', 'api_key', 'cookie']
const LEVEL_RANK: Record<LogLevel, number> = { error: 0, warn: 1, info: 2, verbose: 3, debug: 4, silly: 5 }

export function isLogLevel(value: unknown): value is LogLevel {
  return typeof value === 'string' && (LOG_LEVELS as readonly string[]).includes(value)
}

export function serializeError(error: unknown): LogError {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
      cause: error.cause instanceof Error ? error.cause.message : undefined,
      code: (error as Error & { code?: string }).code,
    }
  }
  return { name: 'NonError', message: typeof error === 'string' ? error : JSON.stringify(error) }
}

function formatValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Error) return `${value.name}: ${value.message}`
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

export function redact(value: unknown, options: RedactOptions = {}): unknown {
  const keys = new Set((options.keys ?? DEFAULT_REDACT_KEYS).map((key) => key.toLowerCase()))
  const replacement = options.replacement ?? '[redacted]'
  const maxDepth = options.maxDepth ?? 8
  const walk = (input: unknown, depth: number): unknown => {
    if (depth > maxDepth) return '[depth-limit]'
    if (Array.isArray(input)) return input.map((item) => walk(item, depth + 1))
    if (input && typeof input === 'object') {
      if (input instanceof Error) return serializeError(input)
      const out: Record<string, unknown> = {}
      for (const [key, entry] of Object.entries(input as Record<string, unknown>)) {
        out[key] = keys.has(key.toLowerCase()) ? replacement : walk(entry, depth + 1)
      }
      return out
    }
    return input
  }
  return walk(value, 0)
}

export function formatRecord(record: LogRecord, options: FormatOptions = {}): string {
  if (options.json) return JSON.stringify(record)
  const template = options.template ?? '[{timestamp}] [{level}] {scope}: {message}{data}{error}'
  const data = record.data.length > 0 ? ` ${record.data.map(formatValue).join(' ')}` : ''
  const error = record.error ? `\n${record.error.stack ?? `${record.error.name}: ${record.error.message}`}` : ''
  return template
    .replace('{timestamp}', record.timestamp)
    .replace('{level}', record.level.toUpperCase())
    .replace('{scope}', record.scope)
    .replace('{message}', record.message)
    .replace('{data}', data)
    .replace('{error}', error)
    .replace('{pid}', String(record.pid))
}

export class MemoryTransport implements Transport {
  readonly records: LogRecord[] = []
  readonly lines: string[] = []

  constructor(private readonly capacity = 1000) {}

  write(record: LogRecord, formatted: string): void {
    this.records.push(record)
    this.lines.push(formatted)
    if (this.records.length > this.capacity) {
      this.records.shift()
      this.lines.shift()
    }
  }

  clear(): void {
    this.records.length = 0
    this.lines.length = 0
  }
}

export interface StreamLike {
  write(chunk: string): unknown
  end?(): void
}

export class StreamTransport implements Transport {
  constructor(private readonly stream: StreamLike) {}

  write(_record: LogRecord, formatted: string): void {
    this.stream.write(`${formatted}\n`)
  }

  close(): void {
    this.stream.end?.()
  }
}

export const ConsoleTransport = StreamTransport

export interface FileTransportOptions {
  path: string
  maxSize?: number
  maxFiles?: number
  format?: FormatOptions
}

export class FileTransport implements Transport {
  readonly path: string
  private readonly maxSize: number
  private readonly maxFiles: number
  readonly metrics = { writes: 0, rotations: 0, bytes: 0 }

  constructor(options: FileTransportOptions) {
    this.path = options.path
    this.maxSize = options.maxSize ?? 5 * 1024 * 1024
    this.maxFiles = Math.max(1, options.maxFiles ?? 5)
    mkdirSync(dirname(this.path), { recursive: true })
  }

  write(_record: LogRecord, formatted: string): void {
    const line = `${formatted}\n`
    const size = existsSync(this.path) ? statSync(this.path).size : 0
    if (size > 0 && size + line.length > this.maxSize) this.rotate()
    appendFileSync(this.path, line)
    this.metrics.writes++
    this.metrics.bytes += line.length
  }

  private rotate(): void {
    for (let index = this.maxFiles - 1; index >= 1; index--) {
      const source = index === 1 ? this.path : `${this.path}.${index - 1}`
      const target = `${this.path}.${index}`
      if (existsSync(source)) {
        if (existsSync(target)) unlinkSync(target)
        renameSync(source, target)
      }
    }
    if (existsSync(this.path)) unlinkSync(this.path)
    writeFileSync(this.path, '')
    this.metrics.rotations++
  }

  /** Files currently on disk, newest first. */
  files(): string[] {
    const base = dirname(this.path)
    const prefix = `${this.path.split('/').pop()!}`
    return readdirSync(base)
      .filter((name) => name === prefix || name.startsWith(`${prefix}.`))
      .sort()
      .reverse()
      .map((name) => join(base, name))
  }
}

export class Logger {
  level: LogLevel
  readonly scope: string
  readonly transports: Transport[]
  readonly format: FormatOptions
  readonly redactOptions: RedactOptions
  readonly hooks: LoggerHooks
  readonly metrics = { written: 0, filtered: 0, errors: 0 }
  private readonly clock: () => Date
  private readonly pid: number
  private readonly listeners: Array<(record: LogRecord) => void> = []

  constructor(options: LoggerOptions = {}) {
    this.level = options.level ?? 'info'
    this.scope = options.scope ?? 'app'
    this.transports = options.transports ? [...options.transports] : []
    this.format = options.format ?? {}
    this.redactOptions = options.redact ?? {}
    this.hooks = options.hooks ?? {}
    this.clock = options.now ?? (() => new Date())
    this.pid = options.pid ?? process.pid
  }

  setLevel(level: LogLevel): void {
    this.level = level
  }

  isEnabled(level: LogLevel): boolean {
    return LEVEL_RANK[level] <= LEVEL_RANK[this.level]
  }

  addTransport(transport: Transport): this {
    this.transports.push(transport)
    return this
  }

  removeTransport(transport: Transport): this {
    const index = this.transports.indexOf(transport)
    if (index >= 0) this.transports.splice(index, 1)
    return this
  }

  scopeFor(name: string): Logger {
    const child = new Logger({
      level: this.level,
      scope: `${this.scope}:${name}`,
      transports: this.transports,
      format: this.format,
      redact: this.redactOptions,
      hooks: this.hooks,
      now: this.clock,
      pid: this.pid,
    })
    for (const listener of this.listeners) child.onRecord(listener)
    return child
  }

  onRecord(listener: (record: LogRecord) => void): () => void {
    this.listeners.push(listener)
    return () => {
      const index = this.listeners.indexOf(listener)
      if (index >= 0) this.listeners.splice(index, 1)
    }
  }

  log(level: LogLevel, ...args: unknown[]): void {
    if (!this.isEnabled(level)) {
      this.metrics.filtered++
      return
    }
    const error = args.find((arg): arg is Error => arg instanceof Error)
    const message = args
      .filter((arg) => !(arg instanceof Error))
      .map(formatValue)
      .join(' ')
    let record: LogRecord = {
      level,
      message,
      scope: this.scope,
      timestamp: this.clock().toISOString(),
      data: args.filter((arg) => !(arg instanceof Error)).map((arg) => redact(arg, this.redactOptions)),
      error: error ? serializeError(error) : undefined,
      pid: this.pid,
    }
    const hooked = this.hooks.beforeWrite?.(record)
    if (hooked) record = hooked
    const formatted = formatRecord(record, this.format)
    for (const transport of this.transports) {
      try {
        transport.write(record, formatted)
        this.hooks.afterWrite?.(record, transport)
      } catch (transportError) {
        this.metrics.errors++
        this.hooks.onError?.(transportError, record)
      }
    }
    this.metrics.written++
    for (const listener of this.listeners) listener(record)
  }

  error(...args: unknown[]): void {
    this.log('error', ...args)
  }
  warn(...args: unknown[]): void {
    this.log('warn', ...args)
  }
  info(...args: unknown[]): void {
    this.log('info', ...args)
  }
  verbose(...args: unknown[]): void {
    this.log('verbose', ...args)
  }
  debug(...args: unknown[]): void {
    this.log('debug', ...args)
  }
  silly(...args: unknown[]): void {
    this.log('silly', ...args)
  }

  async flush(): Promise<void> {
    for (const transport of this.transports) await transport.flush?.()
  }

  close(): void {
    for (const transport of this.transports) transport.close?.()
  }
}

export interface CrashHandlerTarget {
  on(event: string, listener: (...args: unknown[]) => void): unknown
  off?(event: string, listener: (...args: unknown[]) => void): unknown
  removeListener?(event: string, listener: (...args: unknown[]) => void): unknown
}

export interface CrashHandlerOptions {
  /** Invoked instead of `process.exit` after logging (default: no exit). */
  exit?: (code: number) => void
  target?: CrashHandlerTarget
}

/** Capture uncaught exceptions and unhandled rejections into a logger. */
export function installCrashHandlers(logger: Logger, options: CrashHandlerOptions = {}): () => void {
  const target = options.target ?? (process as unknown as CrashHandlerTarget)
  const onException = (error: unknown) => {
    logger.error('uncaught exception', error instanceof Error ? error : new Error(String(error)))
    options.exit?.(1)
  }
  const onRejection = (reason: unknown) => {
    logger.error('unhandled rejection', reason instanceof Error ? reason : new Error(String(reason)))
    options.exit?.(1)
  }
  target.on('uncaughtException', onException)
  target.on('unhandledRejection', onRejection)
  return () => {
    target.off?.('uncaughtException', onException)
    target.off?.('unhandledRejection', onRejection)
  }
}

export function createLogger(options: LoggerOptions = {}): Logger {
  return new Logger(options)
}

export function defaultLogger(): Logger {
  return new Logger({ scope: 'app', transports: [new StreamTransport(process.stderr)] })
}
