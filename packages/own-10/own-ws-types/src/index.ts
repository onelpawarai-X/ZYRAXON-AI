// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Type surface for WebSocket implementations.
 *
 * Replaces `@types/ws` with a standalone declaration package that describes the
 * event map, options and handler shapes used by `@zyraxon-ai/own-desktop-ws` while
 * staying structurally compatible with the WHATWG `WebSocket` interface.
 */

export type ReadyState = 0 | 1 | 2 | 3

export const READY_STATE = {
  CONNECTING: 0,
  OPEN: 1,
  CLOSING: 2,
  CLOSED: 3,
} as const

/** Binary payloads accepted by `send`. */
export type RawData = string | Buffer | ArrayBuffer | ArrayBufferView

/** Binary payloads delivered to listeners. */
export type Data = Buffer | ArrayBuffer

export type BinaryType = 'nodebuffer' | 'arraybuffer'

export interface EventMap {
  open: () => void
  message: (data: Buffer, isBinary: boolean) => void
  ping: (data: Buffer) => void
  pong: (data: Buffer) => void
  close: (code: number, reason: string) => void
  error: (error: Error) => void
}

export type Listener<K extends keyof EventMap> = EventMap[K]
export type AnyListener = (...args: never[]) => void

export interface PerMessageDeflateOptions {
  /** Compress only payloads at or above this size. */
  threshold?: number
  /** zlib compression level (0-9). */
  level?: number
}

export interface ClientOptions {
  protocols?: string | string[]
  headers?: Record<string, string>
  origin?: string
  handshakeTimeout?: number
  maxPayload?: number
  perMessageDeflate?: boolean | PerMessageDeflateOptions
}

export interface ServerOptions {
  port?: number
  host?: string
  noServer?: boolean
  path?: string
  maxPayload?: number
  clientTracking?: boolean
  heartbeatInterval?: number
  perMessageDeflate?: boolean | PerMessageDeflateOptions
}

export interface CloseEvent {
  code: number
  reason: string
  wasClean: boolean
}

/** Structural contract implemented by both our client and server sockets. */
export interface WebSocketLike {
  readonly readyState: ReadyState
  readonly protocol: string
  readonly extensions: string
  binaryType: BinaryType
  readonly bufferedAmount: number
  send(data: RawData, callback?: (error?: Error) => void): void
  ping(data?: RawData, callback?: (error?: Error) => void): void
  pong(data?: RawData): void
  close(code?: number, reason?: string): void
  terminate(): void
  on<K extends keyof EventMap>(event: K, listener: EventMap[K]): unknown
  once<K extends keyof EventMap>(event: K, listener: EventMap[K]): unknown
  off<K extends keyof EventMap>(event: K, listener: EventMap[K]): unknown
}

export interface WebSocketMetrics {
  framesSent: number
  framesReceived: number
  bytesSent: number
  bytesReceived: number
  messagesSent: number
  messagesReceived: number
  pingsSent: number
  pongsReceived: number
  fragmentedMessages: number
  compressedMessages: number
  errors: number
}

/** Runtime guard used by adapters that accept either a socket or a URL. */
export function isWebSocketLike(value: unknown): value is WebSocketLike {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<WebSocketLike>
  return typeof candidate.send === 'function' && typeof candidate.close === 'function' && typeof candidate.readyState === 'number'
}

export const CONNECTING: ReadyState = 0
export const OPEN: ReadyState = 1
export const CLOSING: ReadyState = 2
export const CLOSED: ReadyState = 3
