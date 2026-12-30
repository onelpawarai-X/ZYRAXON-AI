// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Logs API.
 *
 * Severity numbers, log records and the logger/logger-provider pair, plus a
 * proxy provider that upgrades to the real SDK once it is installed.
 */
import type { Attributes, InstrumentationScope } from '@zyraxon-ai/own-otel-api'

export const SeverityNumber = {
  UNSPECIFIED: 0,
  TRACE: 1,
  TRACE2: 2,
  TRACE3: 3,
  TRACE4: 4,
  DEBUG: 5,
  DEBUG2: 6,
  DEBUG3: 7,
  DEBUG4: 8,
  INFO: 9,
  INFO2: 10,
  INFO3: 11,
  INFO4: 12,
  WARN: 13,
  WARN2: 14,
  WARN3: 15,
  WARN4: 16,
  ERROR: 17,
  ERROR2: 18,
  ERROR3: 19,
  ERROR4: 20,
  FATAL: 21,
  FATAL2: 22,
  FATAL3: 23,
  FATAL4: 24,
} as const
export type SeverityNumber = (typeof SeverityNumber)[keyof typeof SeverityNumber]

const SEVERITY_TEXT = [
  'UNSPECIFIED',
  'TRACE',
  'TRACE2',
  'TRACE3',
  'TRACE4',
  'DEBUG',
  'DEBUG2',
  'DEBUG3',
  'DEBUG4',
  'INFO',
  'INFO2',
  'INFO3',
  'INFO4',
  'WARN',
  'WARN2',
  'WARN3',
  'WARN4',
  'ERROR',
  'ERROR2',
  'ERROR3',
  'ERROR4',
  'FATAL',
  'FATAL2',
  'FATAL3',
  'FATAL4',
] as const

export type SeverityText = (typeof SEVERITY_TEXT)[number]

/** Canonical text for a severity number. */
export function severityTextFor(severityNumber: number): SeverityText {
  return SEVERITY_TEXT[Math.min(Math.max(0, severityNumber), 24)] as SeverityText
}

/** Parse a severity text (`warn`, `ERROR2`, ...) into its number. */
export function severityNumberFromText(text: string | undefined): SeverityNumber {
  if (!text) return SeverityNumber.UNSPECIFIED
  const normalized = text.trim().toUpperCase()
  const index = SEVERITY_TEXT.indexOf(normalized as SeverityText)
  return (index >= 0 ? index : SeverityNumber.UNSPECIFIED) as SeverityNumber
}

/** Map common logger levels onto severity numbers. */
export function severityFromLevel(level: string): SeverityNumber {
  switch (level.toLowerCase()) {
    case 'trace':
      return SeverityNumber.TRACE
    case 'debug':
      return SeverityNumber.DEBUG
    case 'info':
    case 'log':
      return SeverityNumber.INFO
    case 'warn':
    case 'warning':
      return SeverityNumber.WARN
    case 'error':
      return SeverityNumber.ERROR
    case 'fatal':
    case 'critical':
      return SeverityNumber.FATAL
    default:
      return SeverityNumber.UNSPECIFIED
  }
}

export type AnyValue = string | number | boolean | null | AnyValue[] | { [key: string]: AnyValue }

export interface ExceptionInfo {
  type?: string
  message?: string
  stacktrace?: string
  code?: string | number
}

export interface LogRecord {
  timestamp: number
  observedTimestamp: number
  severityNumber: SeverityNumber
  severityText: SeverityText
  body?: AnyValue
  attributes: Attributes
  traceId?: string
  spanId?: string
  eventName?: string
  exception?: ExceptionInfo
}

export interface LogRecordInput {
  timestamp?: number
  observedTimestamp?: number
  severityNumber?: number
  severityText?: string
  body?: AnyValue
  attributes?: Attributes
  traceId?: string
  spanId?: string
  eventName?: string
  exception?: ExceptionInfo
}

/** Normalise caller input into a complete log record. */
export function createLogRecord(input: LogRecordInput = {}, now: () => number = Date.now): LogRecord {
  const timestamp = input.timestamp ?? now()
  const severityNumber = (input.severityNumber ??
    severityNumberFromText(input.severityText) ??
    SeverityNumber.UNSPECIFIED) as SeverityNumber
  return {
    timestamp,
    observedTimestamp: input.observedTimestamp ?? now(),
    severityNumber,
    severityText: (input.severityText?.toUpperCase() as SeverityText) ?? severityTextFor(severityNumber),
    ...(input.body !== undefined ? { body: input.body } : {}),
    attributes: { ...(input.attributes ?? {}) },
    ...(input.traceId ? { traceId: input.traceId } : {}),
    ...(input.spanId ? { spanId: input.spanId } : {}),
    ...(input.eventName ? { eventName: input.eventName } : {}),
    ...(input.exception ? { exception: { ...input.exception } } : {}),
  }
}

/** Build a record from an `Error`, keeping the stack as a structured field. */
export function logRecordFromError(
  error: unknown,
  options: Omit<LogRecordInput, 'body' | 'exception'> & { body?: string } = {},
): LogRecord {
  const normalized =
    error instanceof Error
      ? { type: error.name, message: error.message, stacktrace: error.stack }
      : { type: typeof error, message: String(error) }
  return createLogRecord({
    severityNumber: options.severityNumber ?? SeverityNumber.ERROR,
    ...options,
    body: options.body ?? normalized.message,
    exception: normalized,
  })
}

export interface Logger {
  emit(record: LogRecord): void
  enabled(options?: { severityNumber?: number }): boolean
}

export interface LoggerProvider {
  getLogger(name: string, version?: string, options?: { schemaUrl?: string; attributes?: Attributes }): Logger
}

export const NOOP_LOGGER: Logger = {
  emit: () => {},
  enabled: () => false,
}

class ProxyLogger implements Logger {
  private delegate: Logger | undefined

  constructor(
    private readonly provider: ProxyLoggerProvider,
    private readonly scope: InstrumentationScope,
  ) {}

  private get logger(): Logger {
    if (!this.delegate) {
      this.delegate = this.provider.delegate?.getLogger(this.scope.name, this.scope.version, {
        ...(this.scope.schemaUrl ? { schemaUrl: this.scope.schemaUrl } : {}),
        ...(this.scope.attributes ? { attributes: this.scope.attributes } : {}),
      })
    }
    return this.delegate ?? NOOP_LOGGER
  }

  emit(record: LogRecord): void {
    this.logger.emit(record)
  }

  enabled(options?: { severityNumber?: number }): boolean {
    return this.logger.enabled(options)
  }
}

export class ProxyLoggerProvider implements LoggerProvider {
  delegate: LoggerProvider | undefined

  constructor(delegate?: LoggerProvider) {
    this.delegate = delegate
  }

  getLogger(name: string, version?: string, options?: { schemaUrl?: string; attributes?: Attributes }): Logger {
    if (this.delegate) return this.delegate.getLogger(name, version, options)
    return new ProxyLogger(this, {
      name,
      ...(version ? { version } : {}),
      ...(options?.schemaUrl ? { schemaUrl: options.schemaUrl } : {}),
      ...(options?.attributes ? { attributes: options.attributes } : {}),
    })
  }

  setDelegate(delegate: LoggerProvider): void {
    this.delegate = delegate
  }
}

export const proxyLoggerProvider = new ProxyLoggerProvider()

let globalLoggerProvider: LoggerProvider | undefined

export function getLoggerProvider(): LoggerProvider {
  return globalLoggerProvider ?? proxyLoggerProvider
}

export function setGlobalLoggerProvider(provider: LoggerProvider | null): boolean {
  const next = provider ?? proxyLoggerProvider
  globalLoggerProvider = provider ?? undefined
  proxyLoggerProvider.setDelegate(next)
  return true
}

export const logs = {
  getLogger: (name: string, version?: string, options?: { schemaUrl?: string; attributes?: Attributes }): Logger =>
    getLoggerProvider().getLogger(name, version, options),
  getLoggerProvider,
  setGlobalLoggerProvider,
  disable: (): void => {
    globalLoggerProvider = undefined
    proxyLoggerProvider.setDelegate(new ProxyLoggerProvider())
  },
}
