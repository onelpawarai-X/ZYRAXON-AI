// Copyright (c) 2026 onelpawarai. All rights reserved.

export type Aws4FetchErrorCode =
  | "MISSING_CREDENTIALS"
  | "INVALID_URL"
  | "SIGNING_FAILED"
  | "HTTP_ERROR"
  | "RETRY_EXHAUSTED"
  | "ABORTED"

export class Aws4FetchError extends Error {
  readonly code: Aws4FetchErrorCode
  readonly status?: number
  readonly requestId?: string
  readonly retryable: boolean
  readonly attempts: number
  readonly detail: Record<string, unknown>

  constructor(
    code: Aws4FetchErrorCode,
    message: string,
    options: {
      status?: number
      requestId?: string
      retryable?: boolean
      attempts?: number
      detail?: Record<string, unknown>
      cause?: unknown
    } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "Aws4FetchError"
    this.code = code
    this.status = options.status
    this.requestId = options.requestId
    this.retryable = options.retryable ?? false
    this.attempts = options.attempts ?? 0
    this.detail = options.detail ?? {}
  }

  static isRetryableStatus(status: number): boolean {
    return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504
  }

  toJSON() {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      status: this.status,
      requestId: this.requestId,
      retryable: this.retryable,
      attempts: this.attempts,
      detail: this.detail,
    }
  }
}
