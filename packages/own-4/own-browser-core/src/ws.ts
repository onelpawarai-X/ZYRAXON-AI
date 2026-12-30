// Copyright (c) 2026 onelpawarai. All rights reserved.

import { createHash, randomBytes } from "node:crypto"
import { connect as netConnect, type Socket } from "node:net"
import { connect as tlsConnect } from "node:tls"
import { Emitter } from "./events"
import { BrowserError } from "./errors"

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
const MAX_HANDSHAKE_BYTES = 16 * 1024
const DEFAULT_MAX_PAYLOAD = 64 * 1024 * 1024

const enum Opcode {
  Continuation = 0x0,
  Text = 0x1,
  Binary = 0x2,
  Close = 0x8,
  Ping = 0x9,
  Pong = 0xa,
}

export type WebSocketState = "connecting" | "open" | "closing" | "closed"

export interface WebSocketMessageEvent {
  data: string | Uint8Array
  binary: boolean
}

export interface WebSocketCloseEvent {
  code: number
  reason: string
  wasClean: boolean
}

type Events = {
  open: []
  message: [WebSocketMessageEvent]
  close: [WebSocketCloseEvent]
  error: [Error]
}

export interface WebSocketClientOptions {
  headers?: Record<string, string>
  protocols?: string[]
  connectTimeoutMs?: number
  maxPayloadBytes?: number
  /** Heartbeat interval; 0 disables. A missed pong tears the socket down. */
  pingIntervalMs?: number
  pongTimeoutMs?: number
  rejectUnauthorized?: boolean
  maxBufferedBytes?: number
}

interface Frame {
  fin: boolean
  opcode: number
  payload: Buffer
}

/**
 * Dependency-free RFC 6455 client. Written instead of using `ws` so the CDP
 * and BiDi transports own their framing, masking, fragmentation, control-frame
 * and backpressure behaviour end to end.
 */
export class WebSocketClient {
  readonly url: string
  #socket: Socket | null = null
  #emitter = new Emitter<Events>()
  #state: WebSocketState = "connecting"
  #buffer: Buffer = Buffer.alloc(0)
  #handshakeBuffer: Buffer = Buffer.alloc(0)
  #fragmentOpcode: number | null = null
  #fragments: Buffer[] = []
  #fragmentsBytes = 0
  #closeSent = false
  #closeReceived = false
  #heartbeat: ReturnType<typeof setInterval> | null = null
  #pongDeadline: ReturnType<typeof setTimeout> | null = null
  #awaitingPong = false
  #pendingMessages: WebSocketMessageEvent[] = []
  readonly #options: Required<Pick<WebSocketClientOptions, "connectTimeoutMs" | "maxPayloadBytes" | "pingIntervalMs" | "pongTimeoutMs" | "maxBufferedBytes">> &
    WebSocketClientOptions

  private constructor(url: string, options: WebSocketClientOptions) {
    this.url = url
    this.#options = {
      connectTimeoutMs: options.connectTimeoutMs ?? 15_000,
      maxPayloadBytes: options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD,
      pingIntervalMs: options.pingIntervalMs ?? 0,
      pongTimeoutMs: options.pongTimeoutMs ?? 10_000,
      maxBufferedBytes: options.maxBufferedBytes ?? 32 * 1024 * 1024,
      ...options,
    }
  }

  static connect(url: string, options: WebSocketClientOptions = {}): Promise<WebSocketClient> {
    const client = new WebSocketClient(url, options)
    return client.#handshake()
  }

  get state(): WebSocketState {
    return this.#state
  }

  get bufferedAmount(): number {
    return this.#socket?.writableLength ?? 0
  }

  on<K extends keyof Events>(event: K, listener: (...args: Events[K]) => void): () => void {
    const off = this.#emitter.on(event, listener)
    if (event === "message" && this.#pendingMessages.length > 0) {
      const queued = this.#pendingMessages
      this.#pendingMessages = []
      for (const message of queued) this.#emitter.emit("message", message)
    }
    return off
  }

  once<K extends keyof Events>(event: K, listener: (...args: Events[K]) => void): () => void {
    return this.#emitter.once(event, listener)
  }

  onError(listener: (error: unknown, event: keyof Events) => void): void {
    this.#emitter.onListenerError = listener
  }

  send(data: string | Uint8Array | ArrayBuffer): void {
    if (this.#state !== "open") {
      throw new BrowserError(`cannot send while socket is ${this.#state}`, { code: "closed", details: { url: this.url } })
    }
    const socket = this.#socket
    if (!socket) throw new BrowserError("socket missing", { code: "transport" })
    if (socket.writableLength > this.#options.maxBufferedBytes) {
      throw new BrowserError("websocket backpressure limit exceeded", {
        code: "transport",
        details: { buffered: socket.writableLength, limit: this.#options.maxBufferedBytes },
      })
    }
    const isBinary = typeof data !== "string"
    const payload = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data)
    socket.write(encodeFrame(isBinary ? Opcode.Binary : Opcode.Text, payload))
  }

  sendJson(value: unknown): void {
    this.send(JSON.stringify(value))
  }

  async close(code = 1000, reason = ""): Promise<void> {
    if (this.#state === "closed") return
    if (this.#state === "open" && !this.#closeSent) {
      this.#closeSent = true
      this.#state = "closing"
      const reasonBytes = Buffer.from(reason, "utf8").subarray(0, 123)
      const payload = Buffer.alloc(2 + reasonBytes.length)
      payload.writeUInt16BE(code, 0)
      reasonBytes.copy(payload, 2)
      this.#socket?.write(encodeFrame(Opcode.Close, payload))
    }
    await this.#awaitClose(1_000)
    this.#destroy(1006, "client closed", false)
  }

  terminate(): void {
    this.#destroy(1006, "terminated", false)
  }

  async #handshake(): Promise<WebSocketClient> {
    const url = new URL(this.url)
    if (url.protocol !== "ws:" && url.protocol !== "wss:") {
      throw new BrowserError(`unsupported websocket protocol ${url.protocol}`, { code: "transport", details: { url: this.url } })
    }
    const secure = url.protocol === "wss:"
    const port = Number(url.port || (secure ? 443 : 80))
    const host = url.hostname
    const key = randomBytes(16).toString("base64")
    const path = `${url.pathname || "/"}${url.search}`
    const lines = [
      `GET ${path} HTTP/1.1`,
      `Host: ${host}${url.port ? `:${port}` : ""}`,
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Key: ${key}`,
      "Sec-WebSocket-Version: 13",
    ]
    if (this.#options.protocols?.length) lines.push(`Sec-WebSocket-Protocol: ${this.#options.protocols.join(", ")}`)
    for (const [name, value] of Object.entries(this.#options.headers ?? {})) lines.push(`${name}: ${value}`)
    const request = `${lines.join("\r\n")}\r\n\r\n`

    const socket = secure
      ? tlsConnect({ host, port, servername: host, rejectUnauthorized: this.#options.rejectUnauthorized ?? true })
      : netConnect({ host, port })
    this.#socket = socket
    socket.setNoDelay(true)
    socket.setKeepAlive(true, 15_000)

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup()
        socket.destroy()
        reject(new BrowserError(`websocket connect timeout after ${this.#options.connectTimeoutMs}ms`, { code: "timeout", details: { url: this.url } }))
      }, this.#options.connectTimeoutMs)
      const onError = (error: Error) => {
        cleanup()
        reject(new BrowserError(`websocket connect failed: ${error.message}`, { code: "transport", cause: error, details: { url: this.url } }))
      }
      const onData = (chunk: Buffer) => {
        this.#handshakeBuffer = Buffer.concat([this.#handshakeBuffer, chunk])
        if (this.#handshakeBuffer.length > MAX_HANDSHAKE_BYTES) {
          cleanup()
          socket.destroy()
          return reject(new BrowserError("websocket handshake response too large", { code: "protocol" }))
        }
        const end = this.#handshakeBuffer.indexOf("\r\n\r\n")
        if (end < 0) return
        const raw = this.#handshakeBuffer.subarray(0, end).toString("latin1")
        const rest = this.#handshakeBuffer.subarray(end + 4)
        cleanup()
        try {
          verifyHandshake(raw, key)
        } catch (error) {
          socket.destroy()
          return reject(error)
        }
        this.#state = "open"
        socket.on("data", (next: Buffer) => this.#onData(next))
        socket.on("error", (error: Error) => this.#emitter.emit("error", error))
        socket.on("close", () => this.#destroy(1006, "socket closed", false))
        this.#emitter.emit("open")
        this.#startHeartbeat()
        if (rest.length > 0) this.#onData(rest)
        resolve()
      }
      const cleanup = () => {
        clearTimeout(timer)
        socket.off("data", onData)
        socket.off("error", onError)
      }
      socket.on("data", onData)
      socket.on("error", onError)
      socket.write(request, "utf8")
    })
    return this
  }

  #startHeartbeat(): void {
    if (this.#options.pingIntervalMs <= 0) return
    this.#heartbeat = setInterval(() => {
      if (this.#state !== "open") return
      if (this.#awaitingPong) return
      this.#awaitingPong = true
      try {
        this.#socket?.write(encodeFrame(Opcode.Ping, Buffer.alloc(0)))
      } catch {
        return
      }
      this.#pongDeadline = setTimeout(() => {
        this.#emitter.emit("error", new BrowserError("websocket heartbeat timed out", { code: "timeout" }))
        this.terminate()
      }, this.#options.pongTimeoutMs)
    }, this.#options.pingIntervalMs)
    this.#heartbeat.unref?.()
  }

  #onData(chunk: Buffer): void {
    this.#buffer = this.#buffer.length === 0 ? chunk : Buffer.concat([this.#buffer, chunk])
    try {
      this.#drain()
    } catch (error) {
      this.#emitter.emit("error", error instanceof Error ? error : new Error(String(error)))
      this.terminate()
    }
  }

  #drain(): void {
    for (;;) {
      const frame = readFrame(this.#buffer, this.#options.maxPayloadBytes)
      if (!frame) return
      this.#buffer = this.#buffer.subarray(frame.consumed)
      this.#handleFrame(frame.frame)
      if (this.#state === "closed") return
    }
  }

  #handleFrame(frame: Frame): void {
    switch (frame.opcode) {
      case Opcode.Ping:
        if (!this.#closeSent) this.#socket?.write(encodeFrame(Opcode.Pong, frame.payload))
        return
      case Opcode.Pong:
        this.#awaitingPong = false
        if (this.#pongDeadline) {
          clearTimeout(this.#pongDeadline)
          this.#pongDeadline = null
        }
        return
      case Opcode.Close: {
        this.#closeReceived = true
        const code = frame.payload.length >= 2 ? frame.payload.readUInt16BE(0) : 1005
        const reason = frame.payload.length > 2 ? frame.payload.subarray(2).toString("utf8") : ""
        if (!this.#closeSent) {
          this.#closeSent = true
          this.#socket?.write(encodeFrame(Opcode.Close, frame.payload.subarray(0, 2)))
        }
        this.#destroy(code, reason, true)
        return
      }
      case Opcode.Text:
      case Opcode.Binary:
        if (this.#fragmentOpcode !== null) throw new BrowserError("unexpected new data frame during fragmented message", { code: "protocol" })
        if (frame.fin) return this.#emitMessage(frame.opcode, frame.payload)
        this.#fragmentOpcode = frame.opcode
        this.#fragments = [frame.payload]
        this.#fragmentsBytes = frame.payload.length
        return
      case Opcode.Continuation:
        if (this.#fragmentOpcode === null) throw new BrowserError("continuation frame without start", { code: "protocol" })
        this.#fragments.push(frame.payload)
        this.#fragmentsBytes += frame.payload.length
        if (this.#fragmentsBytes > this.#options.maxPayloadBytes) throw new BrowserError("fragmented message exceeds max payload", { code: "protocol" })
        if (!frame.fin) return
        {
          const opcode = this.#fragmentOpcode
          const payload = Buffer.concat(this.#fragments)
          this.#fragmentOpcode = null
          this.#fragments = []
          this.#fragmentsBytes = 0
          this.#emitMessage(opcode, payload)
        }
        return
      default:
        throw new BrowserError(`unknown websocket opcode 0x${frame.opcode.toString(16)}`, { code: "protocol" })
    }
  }

  #emitMessage(opcode: number, payload: Buffer): void {
    const dispatch = (message: WebSocketMessageEvent) => {
      if (this.#emitter.listenerCount("message") === 0) {
        // Frames can arrive in the same TCP segment as the 101 response, before
        // the caller had a chance to subscribe. Buffer them instead of dropping.
        if (this.#pendingMessages.length >= 1_000) this.#pendingMessages.shift()
        this.#pendingMessages.push(message)
        return
      }
      this.#emitter.emit("message", message)
    }
    if (opcode === Opcode.Text) {
      let text: string
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(payload)
      } catch (error) {
        throw new BrowserError("invalid UTF-8 in text frame", { code: "protocol", cause: error })
      }
      dispatch({ data: text, binary: false })
    } else {
      dispatch({ data: new Uint8Array(payload), binary: true })
    }
  }

  #destroy(code: number, reason: string, wasClean: boolean): void {
    if (this.#state === "closed") return
    this.#state = "closed"
    if (this.#heartbeat) clearInterval(this.#heartbeat)
    if (this.#pongDeadline) clearTimeout(this.#pongDeadline)
    this.#heartbeat = null
    this.#pongDeadline = null
    const socket = this.#socket
    this.#socket = null
    socket?.destroy()
    this.#emitter.emit("close", { code, reason, wasClean })
  }

  async #awaitClose(timeoutMs: number): Promise<void> {
    if (this.#state === "closed") return
    await Promise.race([
      new Promise<void>((resolve) => this.once("close", () => resolve())),
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, timeoutMs)
        timer.unref?.()
      }),
    ])
  }
}

export function encodeFrame(opcode: number, payload: Buffer, options: { fin?: boolean; mask?: boolean } = {}): Buffer {
  const fin = options.fin ?? true
  const mask = options.mask ?? true
  const length = payload.length
  let headerLength = 2
  if (length >= 126 && length <= 0xffff) headerLength += 2
  else if (length > 0xffff) headerLength += 8
  if (mask) headerLength += 4
  const frame = Buffer.allocUnsafe(headerLength + length)
  frame[0] = (fin ? 0x80 : 0) | opcode
  let offset = 2
  if (length < 126) {
    frame[1] = length
  } else if (length <= 0xffff) {
    frame[1] = 126
    frame.writeUInt16BE(length, 2)
    offset = 4
  } else {
    frame[1] = 127
    frame.writeBigUInt64BE(BigInt(length), 2)
    offset = 10
  }
  if (mask) {
    frame[1] |= 0x80
    const key = randomBytes(4)
    key.copy(frame, offset)
    offset += 4
    for (let i = 0; i < length; i += 1) frame[offset + i] = payload[i]! ^ key[i & 3]!
  } else {
    payload.copy(frame, offset)
  }
  return frame
}

interface ParsedFrame {
  frame: Frame
  consumed: number
}

export function readFrame(buffer: Buffer, maxPayload = DEFAULT_MAX_PAYLOAD): ParsedFrame | null {
  if (buffer.length < 2) return null
  const b0 = buffer[0]!
  const b1 = buffer[1]!
  if ((b0 & 0x70) !== 0) throw new BrowserError("RSV bits set without negotiated extension", { code: "protocol" })
  const fin = (b0 & 0x80) !== 0
  const opcode = b0 & 0x0f
  const masked = (b1 & 0x80) !== 0
  let length = b1 & 0x7f
  let offset = 2
  if (length === 126) {
    if (buffer.length < 4) return null
    length = buffer.readUInt16BE(2)
    offset = 4
  } else if (length === 127) {
    if (buffer.length < 10) return null
    const big = buffer.readBigUInt64BE(2)
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new BrowserError("frame length exceeds safe integer", { code: "protocol" })
    length = Number(big)
    offset = 10
  }
  if (length > maxPayload) throw new BrowserError(`frame payload ${length} exceeds limit ${maxPayload}`, { code: "protocol" })
  let maskKey: Buffer | null = null
  if (masked) {
    if (buffer.length < offset + 4) return null
    maskKey = buffer.subarray(offset, offset + 4)
    offset += 4
  }
  if (buffer.length < offset + length) return null
  const payload = Buffer.allocUnsafe(length)
  buffer.copy(payload, 0, offset, offset + length)
  if (maskKey) {
    for (let i = 0; i < length; i += 1) payload[i] = payload[i]! ^ maskKey[i & 3]!
  }
  return { frame: { fin, opcode, payload }, consumed: offset + length }
}

function verifyHandshake(raw: string, key: string): void {
  const [statusLine, ...headerLines] = raw.split("\r\n")
  const status = /^HTTP\/1\.1 (\d{3})/.exec(statusLine ?? "")
  if (!status) throw new BrowserError("malformed websocket handshake response", { code: "protocol", details: { statusLine } })
  if (status[1] !== "101") {
    throw new BrowserError(`websocket handshake rejected with status ${status[1]}`, { code: "protocol", details: { statusLine } })
  }
  const headers = new Map<string, string>()
  for (const line of headerLines) {
    const index = line.indexOf(":")
    if (index <= 0) continue
    headers.set(line.slice(0, index).trim().toLowerCase(), line.slice(index + 1).trim())
  }
  if ((headers.get("upgrade") ?? "").toLowerCase() !== "websocket") {
    throw new BrowserError("handshake missing Upgrade: websocket", { code: "protocol" })
  }
  const expected = createHash("sha1").update(key + GUID).digest("base64")
  if (headers.get("sec-websocket-accept") !== expected) {
    throw new BrowserError("handshake accept hash mismatch", { code: "protocol" })
  }
}

/** Client-side handshake key/accept helper, exported for server implementations and tests. */
export function websocketAccept(key: string): string {
  return createHash("sha1").update(key + GUID).digest("base64")
}
