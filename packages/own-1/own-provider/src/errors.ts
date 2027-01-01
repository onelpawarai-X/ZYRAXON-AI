// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { JSONObject, JSONValue } from "./types.ts"

export interface ZyraxonAIErrorOptions {
  cause?: unknown
  [key: string]: unknown
}

/** Base class for every structured error raised by the own stack. */
export class ZyraxonAIError extends Error {
  override readonly name: string = "ZyraxonAIError"
  readonly isZyraxonAIError = true

  constructor(message: string, options?: ZyraxonAIErrorOptions) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause })
    if (options) {
      for (const [key, value] of Object.entries(options)) {
        if (key === "cause") continue
        ;(this as Record<string, unknown>)[key] = value
      }
    }
  }

  toJSON(): JSONObject {
    return { name: this.name, message: this.message }
  }

  static isInstance(error: unknown): error is ZyraxonAIError {
    return typeof error === "object" && error !== null && (error as { isZyraxonAIError?: boolean }).isZyraxonAIError === true
  }
}

export interface APICallErrorOptions {
  url: string
  requestBodyValues?: JSONValue
  statusCode?: number
  responseHeaders?: Record<string, string>
  responseBody?: string
  cause?: unknown
  isRetryable?: boolean
  data?: JSONValue
  /** Provider-specific error code, e.g. `rate_limit_exceeded`. */
  code?: string
  /** Seconds the server asked us to wait, parsed from Retry-After / rate-limit headers. */
  retryAfterSeconds?: number
  provider?: string
  modelId?: string
  attempt?: number
}

export class APICallError extends ZyraxonAIError {
  override readonly name: string = "APICallError"
  readonly url: string
  readonly requestBodyValues?: JSONValue
  readonly statusCode?: number
  readonly responseHeaders?: Record<string, string>
  readonly responseBody?: string
  readonly isRetryable: boolean
  readonly data?: JSONValue
  readonly code?: string
  readonly retryAfterSeconds?: number
  readonly provider?: string
  readonly modelId?: string
  readonly attempt?: number

  constructor(message: string, options: APICallErrorOptions) {
    super(message, { cause: options.cause })
    this.url = options.url
    this.requestBodyValues = options.requestBodyValues
    this.statusCode = options.statusCode
    this.responseHeaders = options.responseHeaders
    this.responseBody = options.responseBody
    this.data = options.data
    this.code = options.code
    this.retryAfterSeconds = options.retryAfterSeconds
    this.provider = options.provider
    this.modelId = options.modelId
    this.attempt = options.attempt
    this.isRetryable = options.isRetryable ?? defaultRetryable(options.statusCode, options.responseBody)
  }

  static override isInstance(error: unknown): error is APICallError {
    return error instanceof APICallError
  }

  override toJSON(): JSONObject {
    return {
      name: this.name,
      message: this.message,
      url: this.url,
      statusCode: this.statusCode ?? null,
      isRetryable: this.isRetryable,
      responseBody: this.responseBody ?? null,
      code: this.code ?? null,
    }
  }
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504, 522, 524, 529])
const RETRYABLE_PATTERNS = [
  /rate.?limit/i,
  /overloaded/i,
  /temporar/i,
  /timeout/i,
  /timed out/i,
  /try again/i,
  /service unavailable/i,
  /internal server error/i,
  /connection reset/i,
  /socket hang up/i,
  /econnreset/i,
  /etimedout/i,
  /eai_again/i,
]

export function defaultRetryable(statusCode?: number, body?: string): boolean {
  if (statusCode !== undefined) {
    if (RETRYABLE_STATUS.has(statusCode)) return true
    if (statusCode >= 500) return true
    if (statusCode >= 400 && statusCode < 500) return false
  }
  if (body) return RETRYABLE_PATTERNS.some((pattern) => pattern.test(body))
  return statusCode === undefined
}

export class RateLimitError extends APICallError {
  override readonly name: string = "RateLimitError"
  readonly limit?: number
  readonly remaining?: number
  readonly resetAt?: Date

  constructor(
    message: string,
    options: APICallErrorOptions & { limit?: number; remaining?: number; resetAt?: Date },
  ) {
    super(message, { ...options, statusCode: options.statusCode ?? 429, isRetryable: options.isRetryable ?? true })
    this.limit = options.limit
    this.remaining = options.remaining
    this.resetAt = options.resetAt
  }
}

export class AuthenticationError extends APICallError {
  override readonly name: string = "AuthenticationError"
  constructor(message: string, options: APICallErrorOptions) {
    super(message, { ...options, isRetryable: false })
  }
}

export class TimeoutError extends ZyraxonAIError {
  override readonly name: string = "TimeoutError"
  readonly timeoutMs: number
  readonly url?: string
  constructor(message: string, options: { timeoutMs: number; url?: string; cause?: unknown }) {
    super(message, { cause: options.cause })
    this.timeoutMs = options.timeoutMs
    this.url = options.url
  }
}

export class NoSuchModelError extends ZyraxonAIError {
  override readonly name: string = "NoSuchModelError"
  readonly modelId: string
  readonly modelType: string
  constructor(modelId: string, modelType: string, message?: string) {
    super(message ?? `No such ${modelType} model: ${modelId}`)
    this.modelId = modelId
    this.modelType = modelType
  }
}

export class UnsupportedFunctionalityError extends ZyraxonAIError {
  override readonly name: string = "UnsupportedFunctionalityError"
  readonly functionality: string
  constructor(functionality: string, message?: string) {
    super(message ?? `Unsupported functionality: ${functionality}`)
    this.functionality = functionality
  }
}

export class LoadSettingError extends ZyraxonAIError {
  override readonly name: string = "LoadSettingError"
}

export class InvalidArgumentError extends ZyraxonAIError {
  override readonly name: string = "InvalidArgumentError"
  readonly argument: string
  constructor(argument: string, message?: string) {
    super(message ?? `Invalid argument: ${argument}`)
    this.argument = argument
  }
}

export class JSONParseError extends ZyraxonAIError {
  override readonly name: string = "JSONParseError"
  readonly text: string
  constructor(text: string, cause?: unknown) {
    super(`Invalid JSON: ${text.slice(0, 200)}`, { cause })
    this.text = text
  }
}

export class TypeValidationError extends ZyraxonAIError {
  override readonly name: string = "TypeValidationError"
  readonly value: unknown
  readonly validationErrors?: string[]
  constructor(value: unknown, validationErrors?: string[], cause?: unknown) {
    super(
      `Type validation failed${validationErrors?.length ? `: ${validationErrors.join("; ")}` : ""}`,
      { cause },
    )
    this.value = value
    this.validationErrors = validationErrors
  }
}

export class InvalidToolInputError extends ZyraxonAIError {
  override readonly name: string = "InvalidToolInputError"
  readonly toolName: string
  readonly toolCallId?: string
  readonly validationErrors?: string[]
  constructor(toolName: string, validationErrors?: string[], toolCallId?: string) {
    super(`Invalid input for tool "${toolName}"${validationErrors?.length ? `: ${validationErrors.join("; ")}` : ""}`)
    this.toolName = toolName
    this.validationErrors = validationErrors
    this.toolCallId = toolCallId
  }
}

export class ToolCallNotFoundError extends ZyraxonAIError {
  override readonly name: string = "ToolCallNotFoundError"
  readonly toolCallId: string
  constructor(toolCallId: string) {
    super(`Tool result references unknown tool call: ${toolCallId}`)
    this.toolCallId = toolCallId
  }
}

export class ContentFilterError extends ZyraxonAIError {
  override readonly name: string = "ContentFilterError"
  readonly provider?: string
  readonly modelId?: string
  readonly raw?: JSONValue
  constructor(message: string, options?: { provider?: string; modelId?: string; raw?: JSONValue }) {
    super(message)
    this.provider = options?.provider
    this.modelId = options?.modelId
    this.raw = options?.raw
  }
}

export class ContextLengthError extends APICallError {
  override readonly name: string = "ContextLengthError"
  readonly maxTokens?: number
  readonly requestedTokens?: number
  constructor(message: string, options: APICallErrorOptions & { maxTokens?: number; requestedTokens?: number }) {
    super(message, { ...options, isRetryable: false })
    this.maxTokens = options.maxTokens
    this.requestedTokens = options.requestedTokens
  }
}

export class ModelNotFoundError extends APICallError {
  override readonly name: string = "ModelNotFoundError"
  constructor(message: string, options: APICallErrorOptions) {
    super(message, { ...options, statusCode: options.statusCode ?? 404, isRetryable: false })
  }
}

export class AbortError extends ZyraxonAIError {
  override readonly name: string = "AbortError"
  constructor(message = "Request aborted") {
    super(message)
  }
}

export class RetryError extends ZyraxonAIError {
  override readonly name: string = "RetryError"
  readonly attempts: number
  readonly lastError: unknown
  constructor(attempts: number, lastError: unknown) {
    const message = lastError instanceof Error ? lastError.message : String(lastError)
    super(`Failed after ${attempts} attempt(s): ${message}`, { cause: lastError })
    this.attempts = attempts
    this.lastError = lastError
  }
}

export class StreamError extends ZyraxonAIError {
  override readonly name: string = "StreamError"
  readonly raw?: JSONValue
  constructor(message: string, options?: { raw?: JSONValue; cause?: unknown }) {
    super(message, { cause: options?.cause })
    this.raw = options?.raw
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) ||
    (typeof error === "object" && error !== null && (error as { code?: string }).code === "ABORT_ERR")
  )
}

export function extractErrorMessage(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as JSONValue
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>
      const candidate =
        (record.error as Record<string, unknown> | undefined)?.message ??
        (record.error as Record<string, unknown> | undefined)?.type ??
        record.message ??
        record.detail ??
        record.error
      if (typeof candidate === "string") return candidate
    }
  } catch {
    const trimmed = body.trim()
    if (trimmed.length > 0 && trimmed.length < 500 && !trimmed.startsWith("<")) return trimmed
  }
  return undefined
}

export function extractErrorCode(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>
    const error = parsed.error as Record<string, unknown> | undefined
    const code = error?.code ?? error?.type ?? parsed.code ?? parsed.type
    return typeof code === "string" ? code : undefined
  } catch {
    return undefined
  }
}
