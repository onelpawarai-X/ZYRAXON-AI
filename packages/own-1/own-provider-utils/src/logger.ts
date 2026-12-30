// Copyright (c) 2026 onelpawarai. All rights reserved.

export type LogLevel = "debug" | "info" | "warn" | "error" | "silent"

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void
  info(message: string, meta?: Record<string, unknown>): void
  warn(message: string, meta?: Record<string, unknown>): void
  error(message: string, meta?: Record<string, unknown>): void
  child?(bindings: Record<string, unknown>): Logger
}

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 }
const SENSITIVE = /api[-_]?key|authorization|token|secret|password/i

export function redactMeta(meta: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(meta)) {
    if (SENSITIVE.test(key)) out[key] = "REDACTED"
    else if (typeof value === "object" && value !== null && !Array.isArray(value)) out[key] = redactMeta(value as Record<string, unknown>)
    else out[key] = value
  }
  return out
}

export class ConsoleLogger implements Logger {
  private readonly level: LogLevel
  private readonly bindings: Record<string, unknown>

  constructor(options: { level?: LogLevel; bindings?: Record<string, unknown> } = {}) {
    this.level = options.level ?? "warn"
    this.bindings = options.bindings ?? {}
  }

  private write(level: Exclude<LogLevel, "silent">, message: string, meta?: Record<string, unknown>): void {
    if (LEVELS[level] < LEVELS[this.level]) return
    const payload = { level, message, ...redactMeta(this.bindings), ...(meta ? redactMeta(meta) : {}) }
    const line = JSON.stringify(payload)
    if (level === "error") console.error(line)
    else if (level === "warn") console.warn(line)
    else console.log(line)
  }

  debug(message: string, meta?: Record<string, unknown>): void { this.write("debug", message, meta) }
  info(message: string, meta?: Record<string, unknown>): void { this.write("info", message, meta) }
  warn(message: string, meta?: Record<string, unknown>): void { this.write("warn", message, meta) }
  error(message: string, meta?: Record<string, unknown>): void { this.write("error", message, meta) }

  child(bindings: Record<string, unknown>): Logger {
    return new ConsoleLogger({ level: this.level, bindings: { ...this.bindings, ...bindings } })
  }
}

export class NoopLogger implements Logger {
  debug(): void {}
  info(): void {}
  warn(): void {}
  error(): void {}
  child(): Logger { return this }
}

export const noopLogger: Logger = new NoopLogger()
