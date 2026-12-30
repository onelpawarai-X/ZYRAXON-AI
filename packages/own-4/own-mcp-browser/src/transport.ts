// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { Readable, Writable } from "node:stream"
import { createInterface } from "node:readline"
import type { JsonRpcMessage } from "./jsonrpc"

export interface ServerTransport {
  send(message: JsonRpcMessage): void
  onMessage(handler: (raw: string) => void): void
  onClose(handler: () => void): void
  close(): void
}

/** Newline-delimited JSON over stdio, the MCP stdio transport. */
export class StdioTransport implements ServerTransport {
  #output: Writable
  #handler: (raw: string) => void = () => {}
  #closeHandler: () => void = () => {}
  #reader: ReturnType<typeof createInterface>

  constructor(input: Readable = process.stdin, output: Writable = process.stdout) {
    this.#output = output
    this.#reader = createInterface({ input, crlfDelay: Infinity })
    this.#reader.on("line", (line) => {
      const trimmed = line.trim()
      if (trimmed !== "") this.#handler(trimmed)
    })
    this.#reader.on("close", () => this.#closeHandler())
    input.on("error", () => this.#closeHandler())
  }

  send(message: JsonRpcMessage): void {
    this.#output.write(`${JSON.stringify(message)}\n`)
  }

  onMessage(handler: (raw: string) => void): void {
    this.#handler = handler
  }

  onClose(handler: () => void): void {
    this.#closeHandler = handler
  }

  close(): void {
    this.#reader.close()
    try {
      this.#output.end()
    } catch {
      // stream may already be closed
    }
  }
}

/**
 * In-memory transport pair for tests and for embedding the server in another
 * process (desktop app) without stdio.
 */
export class MemoryTransport implements ServerTransport {
  readonly sent: JsonRpcMessage[] = []
  #handler: (raw: string) => void = () => {}
  #closeHandler: () => void = () => {}
  #closed = false

  send(message: JsonRpcMessage): void {
    if (this.#closed) return
    this.sent.push(message)
  }

  onMessage(handler: (raw: string) => void): void {
    this.#handler = handler
  }

  onClose(handler: () => void): void {
    this.#closeHandler = handler
  }

  /** Simulates an inbound client message. */
  push(message: JsonRpcMessage | string): void {
    this.#handler(typeof message === "string" ? message : JSON.stringify(message))
  }

  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.#closeHandler()
  }

  get closed(): boolean {
    return this.#closed
  }

  last<T extends JsonRpcMessage>(): T | undefined {
    return this.sent.at(-1) as T | undefined
  }

  responses(): JsonRpcMessage[] {
    return this.sent.filter((message) => "id" in message && !("method" in message))
  }
}
