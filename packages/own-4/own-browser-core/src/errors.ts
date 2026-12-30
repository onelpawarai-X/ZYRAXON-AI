// Copyright (c) 2026 onelpawarai. All rights reserved.

export type BrowserErrorCode =
  | "transport"
  | "protocol"
  | "timeout"
  | "closed"
  | "target"
  | "selector"
  | "strictness"
  | "sandbox"
  | "launch"
  | "navigation"
  | "action"
  | "unsupported"

export interface BrowserErrorOptions {
  code: BrowserErrorCode
  cause?: unknown
  details?: Record<string, unknown>
  retryable?: boolean
}

const RETRYABLE: ReadonlySet<BrowserErrorCode> = new Set(["transport", "timeout", "navigation"])

/** Single error type for every layer so callers can branch on `code` instead of string matching. */
export class BrowserError extends Error {
  readonly code: BrowserErrorCode
  readonly details: Record<string, unknown>
  readonly retryable: boolean

  constructor(message: string, options: BrowserErrorOptions) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "BrowserError"
    this.code = options.code
    this.details = options.details ?? {}
    this.retryable = options.retryable ?? RETRYABLE.has(options.code)
  }

  static from(error: unknown, code: BrowserErrorCode, context?: string): BrowserError {
    if (error instanceof BrowserError) return error
    const message = error instanceof Error ? error.message : String(error)
    return new BrowserError(context ? `${context}: ${message}` : message, { code, cause: error })
  }
}

export interface CdpProtocolError {
  code: number
  message: string
  data?: string
}

export function isRetryableError(error: unknown): boolean {
  return error instanceof BrowserError ? error.retryable : false
}
