// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { Readable, Writable } from "node:stream"
import { BrowserError } from "./errors"
import { WebSocketClient, type WebSocketClientOptions } from "./ws"

export interface TransportCloseInfo {
  code: number
  reason: string
}

export interface Transport {
  readonly kind: "websocket" | "pipe"
  send(message: string): void
  onMessage(handler: (message: string) => void): void
  onClose(handler: (info: TransportCloseInfo) => void): void
  close(): Promise<void>
}

export class WebSocketTransport implements Transport {
  readonly kind = "websocket" as const
  readonly url: string
  #client: WebSocketClient
  #messageHandler: (message: string) => void = () => {}
  #closeHandler: (info: TransportCloseInfo) => void = () => {}

  private constructor(client: WebSocketClient) {
    this.#client = client
    this.url = client.url
    client.on("message", (event) => {
      if (typeof event.data !== "string") return
      this.#messageHandler(event.data)
    })
    client.on("close", (event) => this.#closeHandler({ code: event.code, reason: event.reason }))
    client.on("error", (error) => this.#closeHandler({ code: 1006, reason: error.message }))
  }

  static async connect(url: string, options: WebSocketClientOptions = {}): Promise<WebSocketTransport> {
    return new WebSocketTransport(await WebSocketClient.connect(url, options))
  }

  send(message: string): void {
    this.#client.send(message)
  }

  onMessage(handler: (message: string) => void): void {
    this.#messageHandler = handler
  }

  onClose(handler: (info: TransportCloseInfo) => void): void {
    this.#closeHandler = handler
  }

  async close(): Promise<void> {
    await this.#client.close()
  }
}

/**
 * Chrome's `--remote-debugging-pipe` transport: JSON documents delimited by NUL
 * bytes on fds 3 (write) and 4 (read). Lower overhead than websockets and it
 * never opens a listening TCP port, which is the safer default for sandboxes.
 */
export class PipeTransport implements Transport {
  readonly kind = "pipe" as const
  #write: Writable
  #read: Readable
  #buffer: Uint8Array = Buffer.alloc(0)
  #messageHandler: (message: string) => void = () => {}
  #closeHandler: (info: TransportCloseInfo) => void = () => {}
  #closed = false

  constructor(write: Writable, read: Readable) {
    this.#write = write
    this.#read = read
    read.on("data", (chunk: Buffer) => this.#onData(chunk))
    read.on("end", () => this.#onClose({ code: 1000, reason: "pipe closed" }))
    read.on("error", (error: Error) => this.#onClose({ code: 1006, reason: error.message }))
    write.on("error", (error: Error) => this.#onClose({ code: 1006, reason: error.message }))
  }

  send(message: string): void {
    if (this.#closed) throw new BrowserError("cannot send on closed pipe", { code: "closed" })
    this.#write.write(`${message}\0`)
  }

  onMessage(handler: (message: string) => void): void {
    this.#messageHandler = handler
  }

  onClose(handler: (info: TransportCloseInfo) => void): void {
    this.#closeHandler = handler
  }

  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    this.#write.end()
    this.#read.destroy()
  }

  #onData(chunk: Buffer): void {
    this.#buffer = this.#buffer.length === 0 ? chunk : Buffer.concat([this.#buffer, chunk])
    for (;;) {
      const index = this.#buffer.indexOf(0)
      if (index < 0) return
      const message = Buffer.from(this.#buffer.subarray(0, index)).toString("utf8")
      this.#buffer = this.#buffer.subarray(index + 1)
      if (message.length > 0) this.#messageHandler(message)
    }
  }

  #onClose(info: TransportCloseInfo): void {
    if (this.#closed) return
    this.#closed = true
    this.#closeHandler(info)
  }
}
