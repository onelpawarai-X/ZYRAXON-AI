// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Structured error hierarchy shared by every AI runtime component. */

export interface AISDKErrorOptions {
  cause?: unknown
  detail?: Record<string, unknown>
}

export class AISDKError extends Error {
  readonly detail: Record<string, unknown>
  constructor(name: string, message: string, options: AISDKErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = name
    this.detail = options.detail ?? {}
  }
  toJSON() {
    return { name: this.name, message: this.message, detail: this.detail }
  }
}

export class APICallError extends AISDKError {
  readonly url: string
  readonly requestBodyValues?: unknown
  readonly statusCode?: number
  readonly responseHeaders?: Record<string, string>
  readonly responseBody?: string
  readonly isRetryable: boolean
  readonly data?: unknown

  constructor(
    options: {
      message: string
      url: string
      requestBodyValues?: unknown
      statusCode?: number
      responseHeaders?: Record<string, string>
      responseBody?: string
      isRetryable?: boolean
      data?: unknown
      cause?: unknown
    },
  ) {
    super("AI_APICallError", options.message, { cause: options.cause, detail: { url: options.url, statusCode: options.statusCode } })
    this.url = options.url
    this.requestBodyValues = options.requestBodyValues
    this.statusCode = options.statusCode
    this.responseHeaders = options.responseHeaders
    this.responseBody = options.responseBody
    this.data = options.data
    this.isRetryable =
      options.isRetryable ??
      (options.statusCode !== undefined &&
        (options.statusCode === 408 ||
          options.statusCode === 409 ||
          options.statusCode === 429 ||
          options.statusCode >= 500))
  }

  static isInstance(error: unknown): error is APICallError {
    return error instanceof APICallError
  }

  /** Honours `retry-after` (seconds or HTTP date) when present. */
  get retryAfterMs(): number | undefined {
    const header = this.responseHeaders?.["retry-after"] ?? this.responseHeaders?.["Retry-After"]
    if (!header) return undefined
    const seconds = Number(header)
    if (!Number.isNaN(seconds)) return Math.max(0, seconds * 1000)
    const at = Date.parse(header)
    return Number.isNaN(at) ? undefined : Math.max(0, at - Date.now())
  }
}

export class NoSuchToolError extends AISDKError {
  readonly toolName: string
  readonly availableTools: string[]
  constructor(toolName: string, availableTools: string[]) {
    super("AI_NoSuchToolError", `model tried to call unknown tool "${toolName}"`, { detail: { toolName, availableTools } })
    this.toolName = toolName
    this.availableTools = availableTools
  }
}

export class InvalidToolInputError extends AISDKError {
  readonly toolName: string
  readonly toolInput: string
  readonly issues: Array<{ path: string; message: string }>
  constructor(toolName: string, toolInput: string, issues: Array<{ path: string; message: string }>) {
    super("AI_InvalidToolInputError", `invalid input for tool "${toolName}": ${issues.map((i) => `${i.path} ${i.message}`).join("; ")}`, {
      detail: { toolName, toolInput, issues },
    })
    this.toolName = toolName
    this.toolInput = toolInput
    this.issues = issues
  }
}

export class NoObjectGeneratedError extends AISDKError {
  readonly text?: string
  readonly response?: { id?: string; modelId?: string }
  readonly usage?: unknown
  constructor(options: { message: string; text?: string; response?: { id?: string; modelId?: string }; usage?: unknown; cause?: unknown }) {
    super("AI_NoObjectGeneratedError", options.message, { cause: options.cause, detail: { text: options.text } })
    this.text = options.text
    this.response = options.response
    this.usage = options.usage
  }
}

export class RetryError extends AISDKError {
  readonly reason: string
  readonly errors: unknown[]
  constructor(reason: string, errors: unknown[]) {
    super("AI_RetryError", `failed after ${errors.length} attempts: ${reason}`, { detail: { reason } })
    this.reason = reason
    this.errors = errors
  }
  get lastError() {
    return this.errors.at(-1)
  }
}

export class LoadAPIKeyError extends AISDKError {
  constructor(message: string) {
    super("AI_LoadAPIKeyError", message)
  }
}

export class UnsupportedFunctionalityError extends AISDKError {
  readonly functionality: string
  constructor(functionality: string, message?: string) {
    super("AI_UnsupportedFunctionalityError", message ?? `unsupported functionality: ${functionality}`, { detail: { functionality } })
    this.functionality = functionality
  }
}

export class AbortError extends AISDKError {
  constructor(message = "operation was aborted") {
    super("AI_AbortError", message)
  }
}

export class InvalidArgumentError extends AISDKError {
  constructor(message: string, detail: Record<string, unknown> = {}) {
    super("AI_InvalidArgumentError", message, { detail })
  }
}

export function isAbortError(error: unknown): boolean {
  return (error as Error)?.name === "AbortError" || error instanceof AbortError
}
