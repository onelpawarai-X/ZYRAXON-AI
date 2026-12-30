// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * RFC 6455 WebSocket client and server-side socket wrapper: handshake,
 * fragmentation, control frames, close handshake and permessage-deflate.
 */

import { EventEmitter } from "node:events"
import { connect as netConnect, type Socket } from "node:net"
import { connect as tlsConnect } from "node:tls"
import { constants as zlibConstants, deflateRawSync, inflateRawSync } from "node:zlib"
import {
  CloseCodes,
  FrameDecoder,
  FrameError,
  Opcodes,
  decodeUtf8,
  encodeClosePayload,
  encodeFrame,
  isValidCloseCode,
  parseClosePayload,
  type Frame,
} from "./frame.ts"
import { buildHandshakeRequest, generateKey, parseResponseHead, verifyServerResponse } from "./handshake.ts"

const ZLIB_SUFFIX = Buffer.from([0x00, 0x00, 0xff, 0xff])
const CONNECTING = 0
const OPEN = 1
const CLOSING = 2
const CLOSED = 3

export type BinaryType = "nodebuffer" | "arraybuffer" | "fragments"

export interface WebSocketOptions {
  protocols?: string | string[]
  headers?: Record<string, string>
  origin?: string
  maxPayload?: number
  perMessageDeflate?: boolean
  handshakeTimeout?: number
  closeTimeout?: number
  /** Split outgoing messages into frames of at most this many bytes. */
  fragmentSize?: number
  signal?: AbortSignal
  binaryType?: BinaryType
  followRedirects?: boolean
}

export class WebSocketError extends Error {
  readonly code?: string

  constructor(message: string, code?: string) {
    super(message)
    this.name = "WebSocketError"
    this.code = code
  }
}

type Listener = (...args: unknown[]) => void

export interface WebSocketEventMap {
  open: []
  message: [data: Buffer | ArrayBuffer | string, isBinary: boolean]
  ping: [data: Buffer]
  pong: [data: Buffer]
  close: [code: number, reason: Buffer]
  error: [error: Error]
}

export class WebSocket extends EventEmitter {
  static readonly CONNECTING = CONNECTING
  static readonly OPEN = OPEN
  static readonly CLOSING = CLOSING
  static readonly CLOSED = CLOSED

  readonly CONNECTING = CONNECTING
  readonly OPEN = OPEN
  readonly CLOSING = CLOSING
  readonly CLOSED = CLOSED

  readyState: number = CONNECTING
  binaryType: BinaryType
  protocol = ""
  extensions = ""
  url: string
  bufferedAmount = 0

  onopen: ((event: unknown) => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onclose: ((event: { code: number; reason: string }) => void) | null = null
  onping: ((data: Buffer) => void) | null = null
  onpong: ((data: Buffer) => void) | null = null

  private readonly socket: Socket
  private isServer: boolean
  private readonly decoder: FrameDecoder
  private readonly maxPayload: number
  private readonly perMessageDeflate: boolean
  private readonly fragmentSize: number
  private readonly closeTimeout: number
  private fragments: Buffer[] = []
  private fragmentsOpcode: number | null = null
  private fragmentsCompressed = false
  private closeTimer: ReturnType<typeof setTimeout> | null = null
  private closed = false
  private readonly eventListeners = new Map<string, Set<Listener>>()

  constructor(
    address: string | URL,
    protocols?: string | string[],
    options: WebSocketOptions = {},
    internal?: InternalSocket,
  ) {
    super()
    this.binaryType = options.binaryType ?? "nodebuffer"
    if (internal) {
      this.socket = internal.socket
      this.isServer = true
      this.maxPayload = options.maxPayload ?? 100 * 1024 * 1024
      this.perMessageDeflate = Boolean(internal.perMessageDeflate)
      this.fragmentSize = Math.max(1, options.fragmentSize ?? this.maxPayload)
      this.closeTimeout = options.closeTimeout ?? 30_000
      this.decoder = new FrameDecoder({ maxPayload: this.maxPayload, requireMask: true })
      this.url = ""
      this.protocol = internal.protocol ?? ""
      this.extensions = internal.perMessageDeflate ? "permessage-deflate" : ""
      this.readyState = OPEN
      const socket = internal.socket
      socket.setNoDelay(true)
      socket.on("data", (chunk: Buffer) => this.handleData(chunk))
      socket.on("error", (error: Error) => this.fail(error))
      socket.on("close", () => {
        if (!this.closed) this.finalize(CloseCodes.ABNORMAL, Buffer.from(""))
      })
      return
    }
    this.maxPayload = options.maxPayload ?? 100 * 1024 * 1024
    this.perMessageDeflate = Boolean(options.perMessageDeflate)
    this.fragmentSize = Math.max(1, options.fragmentSize ?? this.maxPayload)
    this.closeTimeout = options.closeTimeout ?? 30_000
    this.isServer = false
    this.url = String(address)

    const url = new URL(this.url)
    if (url.protocol !== "ws:" && url.protocol !== "wss:") {
      throw new WebSocketError(`invalid WebSocket protocol: ${url.protocol}`, "ERR_INVALID_PROTOCOL")
    }
    if (url.hash) throw new WebSocketError("WebSocket URLs must not contain a fragment", "ERR_INVALID_URL")

    this.decoder = new FrameDecoder({ maxPayload: this.maxPayload, rejectMask: true })
    const secure = url.protocol === "wss:"
    const defaultPort = secure ? 443 : 80
    const port = url.port ? Number(url.port) : defaultPort
    const host = url.hostname
    const hostHeader = `${host}${port === defaultPort ? "" : `:${port}`}`
    const protocolList = protocols === undefined ? [] : Array.isArray(protocols) ? protocols : [protocols]
    const key = generateKey()

    const socket = secure
      ? tlsConnect({ host, port, servername: host, ALPNProtocols: ["http/1.1"] })
      : netConnect({ host, port })
    this.socket = socket
    socket.setNoDelay(true)

    const timeout = options.handshakeTimeout
      ? setTimeout(() => {
          socket.destroy()
          this.fail(new WebSocketError("handshake timed out", "ETIMEDOUT"))
        }, options.handshakeTimeout)
      : null

    const abort = () => {
      socket.destroy()
      this.fail(new WebSocketError("the operation was aborted", "ABORT_ERR"))
    }
    options.signal?.addEventListener("abort", abort, { once: true })

    let handshakeBuffer = Buffer.alloc(0)
    let upgraded = false

    socket.on("error", (error: Error) => {
      this.fail(error)
    })
    socket.on("close", () => {
      if (timeout) clearTimeout(timeout)
      if (!this.closed) this.finalize(CloseCodes.ABNORMAL, Buffer.from(""))
    })

    socket.on(secure ? "secureConnect" : "connect", () => {
      const request = buildHandshakeRequest({
        host: hostHeader,
        path: `${url.pathname || "/"}${url.search}`,
        key,
        protocols: protocolList,
        perMessageDeflate: this.perMessageDeflate,
        origin: options.origin,
        headers: options.headers,
      })
      socket.write(request)
    })

    socket.on("data", (chunk: Buffer) => {
      if (upgraded) {
        this.handleData(chunk)
        return
      }
      handshakeBuffer = Buffer.concat([handshakeBuffer, chunk])
      const end = handshakeBuffer.indexOf("\r\n\r\n")
      if (end === -1) return
      upgraded = true
      if (timeout) clearTimeout(timeout)
      options.signal?.removeEventListener("abort", abort)

      const head = handshakeBuffer.subarray(0, end).toString("latin1")
      const rest = handshakeBuffer.subarray(end + 4)
      const { statusCode, headers } = parseResponseHead(head)
      const validation = verifyServerResponse(statusCode, headers, key, protocolList)
      if (!validation.ok) {
        socket.destroy()
        this.fail(new WebSocketError(validation.message ?? "handshake failed", "ERR_INVALID_HANDSHAKE"))
        return
      }
      this.protocol = validation.protocol ?? ""
      this.extensions = validation.perMessageDeflate ? "permessage-deflate" : ""
      this.readyState = OPEN
      this.emit("open")
      this.onopen?.({ type: "open" })
      if (rest.length) this.handleData(rest)
    })
  }

  /** Wraps an already-upgraded server socket (used by WebSocketServer). */
  private fail(error: Error): void {
    if (this.closed) return
    this.emit("error", error)
    this.onerror?.({ error, message: error.message })
    this.finalize(CloseCodes.ABNORMAL, Buffer.from(""))
  }

  private handleData(chunk: Buffer): void {
    let frames: Frame[]
    try {
      frames = this.decoder.push(chunk)
    } catch (error) {
      const frameError = error as FrameError
      this.sendClose(frameError.closeCode, frameError.message)
      this.finalize(frameError.closeCode, Buffer.from(frameError.message))
      return
    }
    for (const frame of frames) {
      if (this.closed) return
      try {
        this.handleFrame(frame)
      } catch (error) {
        const frameError = error as FrameError
        const code = frameError.closeCode ?? CloseCodes.INTERNAL_ERROR
        this.sendClose(code, frameError.message)
        this.finalize(code, Buffer.from(frameError.message))
        return
      }
    }
  }

  private handleFrame(frame: Frame): void {
    switch (frame.opcode) {
      case Opcodes.PING:
        this.sendFrame(Opcodes.PONG, frame.payload)
        this.emit("ping", frame.payload)
        this.onping?.(frame.payload)
        return
      case Opcodes.PONG:
        this.emit("pong", frame.payload)
        this.onpong?.(frame.payload)
        return
      case Opcodes.CLOSE: {
        const { code, reason } = parseClosePayload(frame.payload)
        if (this.readyState === OPEN) this.sendClose(code === CloseCodes.NO_STATUS ? CloseCodes.NORMAL : code, reason)
        this.finalize(code, Buffer.from(reason))
        return
      }
      case Opcodes.TEXT:
      case Opcodes.BINARY: {
        if (this.fragmentsOpcode !== null) throw new FrameError("new data frame during fragmentation")
        if (frame.fin) {
          this.deliver(frame.opcode, frame.payload, frame.rsv1)
          return
        }
        this.fragmentsOpcode = frame.opcode
        this.fragmentsCompressed = frame.rsv1
        this.fragments = [frame.payload]
        return
      }
      case Opcodes.CONTINUATION: {
        if (this.fragmentsOpcode === null) throw new FrameError("unexpected continuation frame")
        this.fragments.push(frame.payload)
        const size = this.fragments.reduce((total, part) => total + part.length, 0)
        if (size > this.maxPayload) throw new FrameError("message exceeds maxPayload", CloseCodes.MESSAGE_TOO_BIG)
        if (!frame.fin) return
        const opcode = this.fragmentsOpcode
        const payload = Buffer.concat(this.fragments)
        const compressed = this.fragmentsCompressed
        this.fragments = []
        this.fragmentsOpcode = null
        this.fragmentsCompressed = false
        this.deliver(opcode, payload, compressed)
        return
      }
      default:
        throw new FrameError(`unknown opcode ${frame.opcode}`)
    }
  }

  private deliver(opcode: number, payload: Buffer, compressed: boolean): void {
    let data = payload
    if (compressed) {
      try {
        data = inflateRawSync(Buffer.concat([payload, ZLIB_SUFFIX]), { finishFlush: zlibConstants.Z_SYNC_FLUSH })
      } catch {
        throw new FrameError("invalid compressed payload", CloseCodes.INVALID_PAYLOAD)
      }
    }
    if (opcode === Opcodes.TEXT) {
      const text = decodeUtf8(data)
      this.emit("message", text, false)
      this.onmessage?.({ data: text })
      return
    }
    const output =
      this.binaryType === "arraybuffer"
        ? (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer)
        : data
    this.emit("message", output, true)
    this.onmessage?.({ data: output })
  }

  private sendFrame(opcode: number, payload: Buffer, fin = true, rsv1 = false, callback?: (error?: Error) => void): void {
    if (this.socket.destroyed) {
      callback?.(new WebSocketError("socket is closed", "ERR_SOCKET_CLOSED"))
      return
    }
    const frame = encodeFrame(opcode, payload, { fin, mask: !this.isServer, rsv1 })
    this.bufferedAmount += frame.length
    this.socket.write(frame, (error) => {
      this.bufferedAmount = Math.max(0, this.bufferedAmount - frame.length)
      callback?.(error ?? undefined)
    })
  }

  private sendClose(code: number, reason: string): void {
    if (this.readyState === CLOSED) return
    try {
      const payload = encodeClosePayload(code, reason)
      this.sendFrame(Opcodes.CLOSE, payload)
      if (this.readyState === OPEN) this.readyState = CLOSING
    } catch {
      this.sendFrame(Opcodes.CLOSE, encodeClosePayload(CloseCodes.PROTOCOL_ERROR, ""))
    }
  }

  private finalize(code: number, reason: Buffer): void {
    if (this.closed) return
    this.closed = true
    if (this.closeTimer) clearTimeout(this.closeTimer)
    this.closeTimer = null
    this.readyState = CLOSED
    this.socket.destroy()
    const normalizedCode = code === CloseCodes.NO_STATUS ? CloseCodes.NO_STATUS : code
    this.emit("close", normalizedCode, reason)
    this.onclose?.({ code: normalizedCode, reason: reason.toString("utf8") })
  }

  /** Sends a text or binary message. */
  send(data: string | Buffer | ArrayBuffer | ArrayBufferView, callback?: (error?: Error) => void): void {
    if (this.readyState !== OPEN) {
      const error = new WebSocketError("WebSocket is not open", "ERR_SOCKET_CLOSED")
      if (callback) return callback(error)
      throw error
    }
    const isText = typeof data === "string"
    let payload = isText
      ? Buffer.from(data, "utf8")
      : ArrayBuffer.isView(data)
        ? Buffer.from(data.buffer, data.byteOffset, data.byteLength)
        : Buffer.from(data as ArrayBuffer)
    const opcode = isText ? Opcodes.TEXT : Opcodes.BINARY
    let compressed = false

    if (this.perMessageDeflate && payload.length > 0) {
      payload = deflateRawSync(payload, { finishFlush: zlibConstants.Z_SYNC_FLUSH })
      payload = payload.subarray(0, payload.length - 4)
      compressed = true
    }

    if (payload.length <= this.fragmentSize) {
      this.sendFrame(opcode, payload, true, compressed, callback)
      return
    }

    const chunks: Buffer[] = []
    for (let offset = 0; offset < payload.length; offset += this.fragmentSize) {
      chunks.push(payload.subarray(offset, offset + this.fragmentSize))
    }
    chunks.forEach((chunk, index) => {
      const fin = index === chunks.length - 1
      const frameOpcode = index === 0 ? opcode : Opcodes.CONTINUATION
      this.sendFrame(frameOpcode, chunk, fin, index === 0 && compressed, fin ? callback : undefined)
    })
  }

  ping(data?: Buffer | string, callback?: (error?: Error) => void): void {
    const payload = typeof data === "string" ? Buffer.from(data) : (data ?? Buffer.alloc(0))
    if (payload.length > 125) throw new RangeError("ping payload must be at most 125 bytes")
    this.sendFrame(Opcodes.PING, payload, true, false, callback)
  }

  pong(data?: Buffer | string, callback?: (error?: Error) => void): void {
    const payload = typeof data === "string" ? Buffer.from(data) : (data ?? Buffer.alloc(0))
    if (payload.length > 125) throw new RangeError("pong payload must be at most 125 bytes")
    this.sendFrame(Opcodes.PONG, payload, true, false, callback)
  }

  /** Starts the closing handshake. */
  close(code: number = CloseCodes.NORMAL, reason = ""): void {
    if (this.readyState === CLOSED) return
    if (code !== CloseCodes.NO_STATUS && !isValidCloseCode(code)) {
      throw new RangeError(`invalid close code: ${code}`)
    }
    if (this.readyState === CONNECTING) {
      this.socket.destroy()
      this.finalize(CloseCodes.ABNORMAL, Buffer.from(""))
      return
    }
    if (this.readyState === OPEN) {
      this.sendClose(code, reason)
      this.closeTimer = setTimeout(() => this.terminate(), this.closeTimeout)
      if (typeof (this.closeTimer as { unref?: () => void }).unref === "function") {
        (this.closeTimer as { unref: () => void }).unref()
      }
      return
    }
    this.terminate()
  }

  /** Immediately destroys the connection (no closing handshake). */
  terminate(): void {
    if (this.readyState === CLOSED) return
    this.finalize(CloseCodes.ABNORMAL, Buffer.from(""))
  }

  addEventListener(type: keyof WebSocketEventMap, listener: Listener): void {
    this.on(type, listener)
    let set = this.eventListeners.get(type)
    if (!set) {
      set = new Set()
      this.eventListeners.set(type, set)
    }
    set.add(listener)
  }

  removeEventListener(type: keyof WebSocketEventMap, listener: Listener): void {
    this.off(type, listener)
    this.eventListeners.get(type)?.delete(listener)
  }

}

export interface InternalSocket {
  socket: Socket
  protocol?: string
  perMessageDeflate?: boolean
}

/** Creates a server-side WebSocket around an upgraded socket. */
export function adoptSocket(socket: Socket, options: WebSocketOptions & { protocol?: string; perMessageDeflate?: boolean } = {}): WebSocket {
  return new WebSocket("ws://localhost", undefined, options, {
    socket,
    protocol: options.protocol,
    perMessageDeflate: options.perMessageDeflate,
  })
}
