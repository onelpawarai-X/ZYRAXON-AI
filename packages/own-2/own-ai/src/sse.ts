// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Server-sent events parsing plus the UI message data-stream protocol. */

export interface SSEEvent {
  event?: string
  data: string
  id?: string
  retry?: number
}

/**
 * Parses an SSE byte stream into events. Handles CRLF, multi-line `data:`
 * fields, comments and events split across chunk boundaries.
 */
export async function* parseSSEStream(stream: ReadableStream<Uint8Array>): AsyncGenerator<SSEEvent> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let event: SSEEvent = { data: "" }

  const flushEvent = (): SSEEvent | undefined => {
    if (event.data === "" && !event.event && !event.id) return undefined
    const result = { ...event, data: event.data.endsWith("\n") ? event.data.slice(0, -1) : event.data }
    event = { data: "" }
    return result
  }

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let index: number
      while ((index = buffer.search(/\r?\n/)) !== -1) {
        const rawLine = buffer.slice(0, index)
        const newlineLength = buffer[index] === "\r" ? 2 : 1
        buffer = buffer.slice(index + newlineLength)
        const line = rawLine
        if (line === "") {
          const flushed = flushEvent()
          if (flushed) yield flushed
          continue
        }
        if (line.startsWith(":")) continue
        const colon = line.indexOf(":")
        const field = colon === -1 ? line : line.slice(0, colon)
        const rawValue = colon === -1 ? "" : line.slice(colon + 1)
        const value = rawValue.startsWith(" ") ? rawValue.slice(1) : rawValue
        switch (field) {
          case "data":
            event.data += `${value}\n`
            break
          case "event":
            event.event = value
            break
          case "id":
            event.id = value
            break
          case "retry":
            event.retry = Number(value)
            break
        }
      }
    }
    const flushed = flushEvent()
    if (flushed) yield flushed
  } finally {
    reader.releaseLock()
  }
}

/** Writes events in SSE wire format (used by the MCP HTTP transport too). */
export function formatSSE(event: SSEEvent): string {
  let out = ""
  if (event.event) out += `event: ${event.event}\n`
  if (event.id) out += `id: ${event.id}\n`
  if (event.retry !== undefined) out += `retry: ${event.retry}\n`
  for (const line of event.data.split("\n")) out += `data: ${line}\n`
  return `${out}\n`
}

/** AI SDK data-stream protocol v1 part codes. */
export const DATA_STREAM_PREFIX = {
  text: "0",
  data: "2",
  error: "3",
  messageAnnotations: "8",
  toolCall: "9",
  reasoning: "g",
  source: "h",
  finish: "d",
  start: "f",
} as const

export type DataStreamPart =
  | { type: "text"; textDelta: string }
  | { type: "data"; data: unknown[] }
  | { type: "error"; errorText: string }
  | { type: "toolCall"; toolCallId: string; toolName: string; args: unknown }
  | { type: "reasoning"; textDelta: string }
  | { type: "finish"; finishReason: string; usage: Record<string, number> }

export function encodeDataStreamPart(part: DataStreamPart): string {
  switch (part.type) {
    case "text":
      return `${DATA_STREAM_PREFIX.text}:${JSON.stringify(part.textDelta)}\n`
    case "data":
      return `${DATA_STREAM_PREFIX.data}:${JSON.stringify(part.data)}\n`
    case "error":
      return `${DATA_STREAM_PREFIX.error}:${JSON.stringify(part.errorText)}\n`
    case "toolCall":
      return `${DATA_STREAM_PREFIX.toolCall}:${JSON.stringify({ toolCallId: part.toolCallId, toolName: part.toolName, args: part.args })}\n`
    case "reasoning":
      return `${DATA_STREAM_PREFIX.reasoning}:${JSON.stringify(part.textDelta)}\n`
    case "finish":
      return `${DATA_STREAM_PREFIX.finish}:${JSON.stringify({ finishReason: part.finishReason, usage: part.usage })}\n`
  }
}

/** Decodes a data-stream body back into parts (used by clients and tests). */
export function decodeDataStream(body: string): DataStreamPart[] {
  const parts: DataStreamPart[] = []
  for (const line of body.split("\n")) {
    if (line.trim() === "") continue
    const code = line.slice(0, line.indexOf(":"))
    const payload = line.slice(line.indexOf(":") + 1)
    switch (code) {
      case DATA_STREAM_PREFIX.text:
        parts.push({ type: "text", textDelta: JSON.parse(payload) })
        break
      case DATA_STREAM_PREFIX.data:
        parts.push({ type: "data", data: JSON.parse(payload) })
        break
      case DATA_STREAM_PREFIX.error:
        parts.push({ type: "error", errorText: JSON.parse(payload) })
        break
      case DATA_STREAM_PREFIX.toolCall: {
        const parsed = JSON.parse(payload)
        parts.push({ type: "toolCall", toolCallId: parsed.toolCallId, toolName: parsed.toolName, args: parsed.args })
        break
      }
      case DATA_STREAM_PREFIX.reasoning:
        parts.push({ type: "reasoning", textDelta: JSON.parse(payload) })
        break
      case DATA_STREAM_PREFIX.finish: {
        const parsed = JSON.parse(payload)
        parts.push({ type: "finish", finishReason: parsed.finishReason, usage: parsed.usage })
        break
      }
    }
  }
  return parts
}
