// Copyright (c) 2026 onelpawarai. All rights reserved.

export type EventStreamErrorCode =
  | "INCOMPLETE_MESSAGE"
  | "PRELUDE_CRC_MISMATCH"
  | "MESSAGE_CRC_MISMATCH"
  | "MAX_MESSAGE_LENGTH_EXCEEDED"
  | "INVALID_HEADER_TYPE"
  | "INVALID_HEADER_LENGTH"
  | "INVALID_MESSAGE"
  | "UNKNOWN_EVENT"

export class EventStreamCodecError extends Error {
  readonly code: EventStreamErrorCode
  readonly detail: Record<string, unknown>

  constructor(code: EventStreamErrorCode, message: string, detail: Record<string, unknown> = {}) {
    super(message)
    this.name = "EventStreamCodecError"
    this.code = code
    this.detail = detail
  }

  toJSON() {
    return { name: this.name, code: this.code, message: this.message, detail: this.detail }
  }
}
