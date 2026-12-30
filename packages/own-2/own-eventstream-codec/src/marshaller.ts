// Copyright (c) 2026 onelpawarai. All rights reserved.

import { fromUtf8, toUtf8 } from "@zyraxon-ai/own-utf8"
import { EventStreamCodecError } from "./errors.ts"
import type { MessageHeader } from "./header.ts"
import type { Message } from "./codec.ts"

export interface EventStreamMarshallerOptions {
  /** Serializes an event payload (defaults to UTF-8 JSON). */
  serialize?: (value: unknown) => Uint8Array
  deserialize?: (bytes: Uint8Array) => unknown
}

export type MarshalledEvent = { [eventType: string]: unknown }

const HEADER_EVENT_TYPE = ":event-type"
const HEADER_MESSAGE_TYPE = ":message-type"
const HEADER_CONTENT_TYPE = ":content-type"
const HEADER_EXCEPTION_TYPE = ":exception-type"
const HEADER_ERROR_CODE = ":error-code"
const HEADER_ERROR_MESSAGE = ":error-message"

export class EventStreamMarshaller {
  private readonly serializePayload: (value: unknown) => Uint8Array
  private readonly deserializePayload: (bytes: Uint8Array) => unknown

  constructor(options: EventStreamMarshallerOptions = {}) {
    this.serializePayload = options.serialize ?? ((value) => toUtf8(JSON.stringify(value ?? null)))
    this.deserializePayload =
      options.deserialize ?? ((bytes) => (bytes.length === 0 ? undefined : JSON.parse(fromUtf8(bytes))))
  }

  serialize(input: MarshalledEvent): Message {
    const entries = Object.entries(input)
    if (entries.length !== 1)
      throw new EventStreamCodecError(
        "INVALID_MESSAGE",
        `event stream payload must have exactly one key, got ${entries.length}`,
      )
    const [eventType, payload] = entries[0]!
    return {
      headers: [
        { name: HEADER_MESSAGE_TYPE, value: "event" },
        { name: HEADER_EVENT_TYPE, value: eventType },
        { name: HEADER_CONTENT_TYPE, value: "application/json" },
      ],
      body: payload === undefined ? new Uint8Array(0) : this.serializePayload(payload),
    }
  }

  deserialize(message: Message): MarshalledEvent {
    const headers = headerMap(message.headers)
    const messageType = headers.get(HEADER_MESSAGE_TYPE)
    if (messageType === "exception" || messageType === "error") {
      const errorType = headers.get(HEADER_EXCEPTION_TYPE) ?? headers.get(HEADER_EVENT_TYPE) ?? "UnknownError"
      const code = headers.get(HEADER_ERROR_CODE)
      const text = headers.get(HEADER_ERROR_MESSAGE)
      const error = new Error(text ?? `event stream error ${errorType}`)
      error.name = errorType
      Object.assign(error, { code, eventType: errorType, payload: this.tryDeserialize(message.body) })
      throw error
    }
    const eventType = headers.get(HEADER_EVENT_TYPE)
    if (!eventType)
      throw new EventStreamCodecError("UNKNOWN_EVENT", "event stream message is missing :event-type", {
        headers: [...headers.keys()],
      })
    return { [eventType]: this.tryDeserialize(message.body) }
  }

  private tryDeserialize(body: Uint8Array): unknown {
    try {
      return this.deserializePayload(body)
    } catch (error) {
      return { raw: fromUtf8(body), parseError: (error as Error).message }
    }
  }
}

function headerMap(headers: MessageHeader[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const header of headers) {
    if (typeof header.value === "string") map.set(header.name, header.value)
    else if (typeof header.value === "boolean") map.set(header.name, String(header.value))
    else if (typeof header.value === "number" || typeof header.value === "bigint")
      map.set(header.name, String(header.value))
  }
  return map
}
