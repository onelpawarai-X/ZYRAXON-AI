// Copyright (c) 2027 onelpawarai. All rights reserved.

export class DrizzleError extends Error {
  readonly code: string
  readonly detail: Record<string, unknown>
  constructor(message: string, options: { code?: string; detail?: Record<string, unknown>; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "DrizzleError"
    this.code = options.code ?? "DRIZZLE_ERROR"
    this.detail = options.detail ?? {}
  }
}

export class InvalidArgumentError extends DrizzleError {
  constructor(message: string, detail: Record<string, unknown> = {}) {
    super(message, { code: "INVALID_ARGUMENT", detail })
    this.name = "InvalidArgumentError"
  }
}

export class NotFoundError extends DrizzleError {
  constructor(message: string, detail: Record<string, unknown> = {}) {
    super(message, { code: "NOT_FOUND", detail })
    this.name = "NotFoundError"
  }
}

export class NoValuesError extends DrizzleError {
  constructor(message = "insert requires at least one value") {
    super(message, { code: "NO_VALUES" })
    this.name = "NoValuesError"
  }
}
