// Copyright (c) 2027 onelpawarai. All rights reserved.

import { decodeTextStream, readableFromArray } from "./stream.ts"
import { parseJson } from "./json.ts"

export interface SSEMessage {
  event?: string
  data: string
  id?: string
  retry?: number
  comments?: string[]
}

/** Incremental SSE parser that handles CRLF, comments, multi-line data and [DONE]. */
export class SSEParser {
  private buffer = ""
  private event: string | undefined
  private data: string[] = []
  private id: string | undefined
  private retry: number | undefined
  private comments: string[] = []

  push(chunk: string): SSEMessage[] {
    this.buffer += chunk
    const messages: SSEMessage[] = []
    for (;;) {
      const match = /\r\n|\r|\n/.exec(this.buffer)
      if (!match || match.index === undefined) break
      const line = this.buffer.slice(0, match.index)
      this.buffer = this.buffer.slice(match.index + match[0].length)
      const message = this.processLine(line)
      if (message) messages.push(message)
    }
    return messages
  }

  flush(): SSEMessage[] {
    const messages: SSEMessage[] = []
    if (this.buffer.length > 0) {
      const message = this.processLine(this.buffer)
      this.buffer = ""
      if (message) messages.push(message)
    }
    const trailing = this.dispatch()
    if (trailing) messages.push(trailing)
    return messages
  }

  private processLine(line: string): SSEMessage | undefined {
    if (line === "") return this.dispatch()
    if (line.startsWith(":")) {
      this.comments.push(line.slice(1).trim())
      return undefined
    }
    const colon = line.indexOf(":")
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? "" : line.slice(colon + 1)
    if (value.startsWith(" ")) value = value.slice(1)
    switch (field) {
      case "event":
        this.event = value
        break
      case "data":
        this.data.push(value)
        break
      case "id":
        this.id = value
        break
      case "retry": {
        const parsed = Number(value)
        if (Number.isFinite(parsed)) this.retry = parsed
        break
      }
      default:
        break
    }
    return undefined
  }

  private dispatch(): SSEMessage | undefined {
    if (this.data.length === 0 && this.event === undefined && this.comments.length === 0) return undefined
    const message: SSEMessage = { data: this.data.join("\n") }
    if (this.event !== undefined) message.event = this.event
    if (this.id !== undefined) message.id = this.id
    if (this.retry !== undefined) message.retry = this.retry
    if (this.comments.length > 0) message.comments = this.comments
    this.event = undefined
    this.data = []
    this.id = undefined
    this.retry = undefined
    this.comments = []
    return message
  }
}

export async function* parseSSEStream(stream: ReadableStream<Uint8Array>): AsyncGenerator<SSEMessage> {
  const parser = new SSEParser()
  for await (const text of decodeTextStream(stream)) {
    for (const message of parser.push(text)) yield message
  }
  for (const message of parser.flush()) yield message
}

export function parseSSEString(text: string): SSEMessage[] {
  const parser = new SSEParser()
  return [...parser.push(text), ...parser.flush()]
}

export interface SSEDataEvent<T> {
  event?: string
  data: T
  id?: string
}

/**
 * Streams JSON payloads from SSE, skipping `[DONE]` sentinels and tolerating
 * providers that emit keep-alive comments.
 */
export async function* sseJsonStream<T = unknown>(
  stream: ReadableStream<Uint8Array>,
  options: { skipMalformed?: boolean } = {},
): AsyncGenerator<SSEDataEvent<T>> {
  for await (const message of parseSSEStream(stream)) {
    const data = message.data.trim()
    if (data.length === 0 || data.startsWith("[DONE]")) continue
    try {
      yield { event: message.event, data: parseJson<T>(data), id: message.id }
    } catch (error) {
      if (options.skipMalformed) continue
      throw error
    }
  }
}

/** Formats a value as an SSE frame (used by tests and local gateways). */
export function formatSSE(message: { event?: string; data: unknown; id?: string }): string {
  const lines: string[] = []
  if (message.id) lines.push(`id: ${message.id}`)
  if (message.event) lines.push(`event: ${message.event}`)
  const data = typeof message.data === "string" ? message.data : JSON.stringify(message.data)
  for (const line of data.split("\n")) lines.push(`data: ${line}`)
  return `${lines.join("\n")}\n\n`
}

export function sseStreamFrom(events: Array<{ event?: string; data: unknown; id?: string }>): ReadableStream<Uint8Array> {
  return readableFromArray(events.map((event) => new TextEncoder().encode(formatSSE(event))))
}
