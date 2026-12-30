// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * WebSocket client and server (RFC 6455 + RFC 7692 permessage-deflate).
 *
 * Replaces `ws` with a dependency-free implementation that exposes the same
 * event-driven surface plus structured metrics:
 *
 * ```ts
 * import { WebSocketServer, WebSocket } from '@zyraxon-ai/own-desktop-ws'
 *
 * const server = new WebSocketServer({ port: 8080 })
 * server.on('connection', (socket) => socket.on('message', (data) => socket.send(data)))
 *
 * const client = WebSocket.createClient('ws://localhost:8080')
 * client.on('open', () => client.send('hello'))
 * ```
 */
import { createHash, randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createServer as createHttpServer, request as httpRequest, type IncomingMessage, type Server as HttpServer } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { Duplex } from 'node:stream'
import {
  CLOSE_CODE,
  FrameError,
  GUID,
  OPCODE,
  decodeClosePayload,
  decodeFrame,
  deflateMessage,
  encodeClosePayload,
  encodeFrame,
  inflateMessage,
  isControlOpcode,
  isValidUtf8,
} from './frame.ts'

export * from './frame.ts'

export type ReadyState = 0 | 1 | 2 | 3
export const CONNECTING: ReadyState = 0
export const OPEN: ReadyState = 1
export const CLOSING: ReadyState = 2
export const CLOSED: ReadyState = 3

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

export interface WebSocketEvents {
  open: () => void
  message: (data: Buffer, isBinary: boolean) => void
  ping: (data: Buffer) => void
  pong: (data: Buffer) => void
  close: (code: number, reason: string) => void
  error: (error: Error) => void
  upgrade: (response: IncomingMessage) => void
}

export class WebSocketError extends Error {
  readonly code: number
  constructor(message: string, code: number = CLOSE_CODE.protocolError) {
    super(message)
    this.name = 'WebSocketError'
    this.code = code
  }
}

export interface DeflateNegotiation {
  enabled: boolean
  threshold: number
  level: number
}

export interface ClientOptions {
  protocols?: string | string[]
  headers?: Record<string, string>
  origin?: string
  handshakeTimeout?: number
  maxPayload?: number
  perMessageDeflate?: boolean | { threshold?: number; level?: number }
  /** Injectable transport factory, used by tests to avoid real sockets. */
  createConnection?: (options: { host: string; port: number; tls: boolean }) => Duplex
}

export interface ServerOptions {
  port?: number
  host?: string
  server?: HttpServer
  noServer?: boolean
  path?: string
  maxPayload?: number
  clientTracking?: boolean
  handshakeTimeout?: number
  heartbeatInterval?: number
  perMessageDeflate?: boolean | { threshold?: number; level?: number }
  verifyClient?: (info: { origin: string; req: IncomingMessage; secure: boolean }) => boolean | Promise<boolean>
  handleProtocols?: (protocols: string[]) => string | undefined
}

const DEFAULT_MAX_PAYLOAD = 100 * 1024 * 1024
const CLOSE_TIMEOUT_MS = 2_000

export function acceptKey(key: string): string {
  return createHash('sha1').update(key + GUID).digest('base64')
}

export function parseProtocols(value: string | string[] | undefined): string[] {
  if (!value) return []
  const raw = Array.isArray(value) ? value.join(',') : value
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function deflateSettings(
  option: ServerOptions['perMessageDeflate'] | ClientOptions['perMessageDeflate'],
): DeflateNegotiation {
  if (option === false) return { enabled: false, threshold: 0, level: 6 }
  if (option === undefined || option === true) return { enabled: true, threshold: 1024, level: 6 }
  return { enabled: true, threshold: option.threshold ?? 1024, level: option.level ?? 6 }
}

interface WebSocketInit {
  url: string
  isServer: boolean
  maxPayload: number
  deflate: DeflateNegotiation
}

/**
 * A single WebSocket connection. Instances are produced by
 * {@link WebSocket.createClient} for clients and by {@link WebSocketServer} for
 * accepted connections.
 */
export class WebSocket extends EventEmitter {
  static readonly CONNECTING = CONNECTING
  static readonly OPEN = OPEN
  static readonly CLOSING = CLOSING
  static readonly CLOSED = CLOSED

  readyState: ReadyState = CONNECTING
  readonly url: string
  protocol = ''
  extensions = ''
  binaryType: 'nodebuffer' | 'arraybuffer' = 'nodebuffer'
  isAlive = true
  readonly metrics: WebSocketMetrics = {
    framesSent: 0,
    framesReceived: 0,
    bytesSent: 0,
    bytesReceived: 0,
    messagesSent: 0,
    messagesReceived: 0,
    pingsSent: 0,
    pongsReceived: 0,
    fragmentedMessages: 0,
    compressedMessages: 0,
    errors: 0,
  }

  private socket: Duplex | undefined
  private readonly isServer: boolean
  private readonly maxPayload: number
  private deflate: DeflateNegotiation
  private buffer: Buffer = Buffer.alloc(0)
  private fragments: Buffer[] = []
  private fragmentOpcode: number | undefined
  private compressed = false
  private closeSent = false
  private closeReceived = false
  private closeTimer: ReturnType<typeof setTimeout> | undefined
  private closeCode: number | undefined
  private closeReason: string | undefined
  private closedEmitted = false
  private paused = false

  /** @internal */
  static _create(init: WebSocketInit): WebSocket {
    return new WebSocket(init)
  }

  private constructor(init: WebSocketInit) {
    super()
    this.url = init.url
    this.isServer = init.isServer
    this.maxPayload = init.maxPayload
    this.deflate = init.deflate
  }

  get bufferedAmount(): number {
    return (this.socket as unknown as { writableLength?: number } | undefined)?.writableLength ?? 0
  }

  /** Underlying transport, exposed for advanced integrations (TLS metadata, tracing). */
  get transport(): Duplex | undefined {
    return this.socket
  }

  override on<K extends keyof WebSocketEvents>(event: K, listener: WebSocketEvents[K]): this
  override on(event: string | symbol, listener: (...args: any[]) => void): this
  override on(event: string | symbol, listener: (...args: any[]) => void): this {
    return super.on(event, listener)
  }

  override once<K extends keyof WebSocketEvents>(event: K, listener: WebSocketEvents[K]): this
  override once(event: string | symbol, listener: (...args: any[]) => void): this
  override once(event: string | symbol, listener: (...args: any[]) => void): this {
    return super.once(event, listener)
  }

  send(data: string | Buffer | ArrayBuffer | ArrayBufferView, callback?: (error?: Error) => void): void {
    if (this.readyState !== OPEN) {
      const error = new WebSocketError('WebSocket is not open', CLOSE_CODE.abnormal)
      if (callback) queueMicrotask(() => callback(error))
      else this.safeEmit('error', error)
      return
    }
    const isBinary = typeof data !== 'string'
    const payload: Buffer<ArrayBufferLike> =
      typeof data === 'string'
        ? Buffer.from(data, 'utf8')
        : ArrayBuffer.isView(data)
          ? Buffer.from(data.buffer, data.byteOffset, data.byteLength)
          : Buffer.from(new Uint8Array(data as ArrayBuffer))
    let framePayload: Buffer<ArrayBufferLike> = payload
    let rsv1 = false
    if (this.deflate.enabled && payload.length >= this.deflate.threshold) {
      const compressed = deflateMessage(payload, { level: this.deflate.level })
      if (compressed.length < payload.length) {
        framePayload = compressed
        rsv1 = true
        this.metrics.compressedMessages++
      }
    }
    this.writeFrame(OPCODE[isBinary ? 'binary' : 'text'], framePayload, rsv1)
    this.metrics.messagesSent++
    callback?.()
  }

  ping(data: Buffer | string = Buffer.alloc(0), callback?: (error?: Error) => void): void {
    const payload = typeof data === 'string' ? Buffer.from(data) : data
    if (payload.length > 125) throw new RangeError('ping payload must be <= 125 bytes')
    if (this.readyState !== OPEN) {
      callback?.(new WebSocketError('WebSocket is not open'))
      return
    }
    this.writeFrame(OPCODE.ping, payload, false)
    this.metrics.pingsSent++
    callback?.()
  }

  pong(data: Buffer | string = Buffer.alloc(0)): void {
    const payload = typeof data === 'string' ? Buffer.from(data) : data
    if (payload.length > 125) throw new RangeError('pong payload must be <= 125 bytes')
    if (this.readyState !== OPEN) return
    this.writeFrame(OPCODE.pong, payload, false)
  }

  close(code: number = CLOSE_CODE.normal, reason = ''): void {
    if (this.readyState === CLOSED || this.readyState === CLOSING) return
    if (this.readyState === CONNECTING) {
      this.terminate()
      return
    }
    const payload = encodeClosePayload(code, reason)
    this.readyState = CLOSING
    this.closeSent = true
    this.closeCode = code
    this.closeReason = reason
    this.writeFrame(OPCODE.close, payload, false)
    this.closeTimer = setTimeout(() => this.terminate(), CLOSE_TIMEOUT_MS)
    this.closeTimer.unref?.()
  }

  /** Drop the connection without a closing handshake. */
  terminate(): void {
    if (this.readyState === CLOSED) return
    this.readyState = CLOSING
    this.socket?.destroy()
    this.finalize(this.closeCode ?? CLOSE_CODE.abnormal, this.closeReason ?? '')
  }

  pause(): void {
    if (this.paused) return
    this.paused = true
    this.socket?.pause()
  }

  resume(): void {
    if (!this.paused) return
    this.paused = false
    this.socket?.resume()
  }

  /** @internal Bind the transport once the handshake completes. */
  bind(
    socket: Duplex,
    head: Buffer | undefined,
    negotiation: { protocol?: string; extensions?: string; deflate?: DeflateNegotiation },
  ): void {
    this.socket = socket
    if (negotiation.protocol !== undefined) this.protocol = negotiation.protocol
    if (negotiation.extensions !== undefined) this.extensions = negotiation.extensions
    if (negotiation.deflate) this.deflate = negotiation.deflate
    ;(socket as unknown as { setNoDelay?: (value: boolean) => void }).setNoDelay?.(true)
    socket.on('data', (chunk: Buffer) => this.onData(chunk))
    socket.on('error', (error: Error) => this.fail(error, CLOSE_CODE.abnormal))
    socket.on('close', () => this.finalize(this.closeCode ?? CLOSE_CODE.abnormal, this.closeReason ?? ''))
    socket.on('end', () => {
      if (!this.closeReceived) this.finalize(CLOSE_CODE.abnormal, '')
    })
    this.readyState = OPEN
    if (head && head.length > 0) this.onData(head)
    this.emit('open')
  }

  private safeEmit(event: string, ...args: unknown[]): void {
    if (event === 'error' && this.listenerCount('error') === 0) return
    ;(this.emit as (event: string, ...args: unknown[]) => boolean)(event, ...args)
  }

  private writeFrame(opcode: number, payload: Buffer, rsv1: boolean): void {
    const frame = encodeFrame(payload, { opcode, rsv1, mask: !this.isServer, fin: true })
    this.metrics.framesSent++
    this.metrics.bytesSent += frame.length
    this.socket?.write(frame)
  }

  private onData(chunk: Buffer): void {
    this.metrics.bytesReceived += chunk.length
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk])
    try {
      while (this.buffer.length > 0) {
        const result = decodeFrame(this.buffer, { requireMask: this.isServer })
        if (!result) break
        this.buffer = this.buffer.subarray(result.consumed)
        if (!this.isServer && result.header.masked) throw new FrameError('server frames must not be masked')
        this.handleFrame(result.header, result.payload)
        if (this.readyState === CLOSED) return
      }
    } catch (error) {
      if (error instanceof FrameError) this.protocolClose(error.closeCode, error.message)
      else this.fail(error as Error, CLOSE_CODE.internalError)
    }
  }

  private handleFrame(header: { fin: boolean; rsv1: boolean; opcode: number }, payload: Buffer): void {
    this.metrics.framesReceived++
    if (isControlOpcode(header.opcode)) {
      if (!header.fin) throw new FrameError('control frames must not be fragmented')
      if (payload.length > 125) throw new FrameError('control frame payload must be <= 125 bytes')
      switch (header.opcode) {
        case OPCODE.ping:
          this.pong(payload)
          this.emit('ping', payload)
          return
        case OPCODE.pong:
          this.metrics.pongsReceived++
          this.emit('pong', payload)
          return
        case OPCODE.close: {
          this.closeReceived = true
          const { code, reason } = decodeClosePayload(payload)
          const effectiveCode = code === CLOSE_CODE.noStatus ? CLOSE_CODE.normal : code
          if (this.closeSent) {
            // Keep the locally initiated code/reason so both peers observe it.
            this.closeCode ??= effectiveCode
            this.closeReason ??= reason
          } else {
            this.closeCode = effectiveCode
            this.closeReason = reason
            this.closeSent = true
            this.readyState = CLOSING
            this.writeFrame(OPCODE.close, encodeClosePayload(effectiveCode, reason.slice(0, 123)), false)
          }
          this.socket?.end()
          this.finalize(this.closeCode, reason)
          return
        }
        default:
          throw new FrameError(`unexpected control opcode ${header.opcode}`)
      }
    }

    if (header.opcode === OPCODE.continuation) {
      if (this.fragmentOpcode === undefined) throw new FrameError('continuation frame without a start frame')
      this.fragments.push(payload)
    } else {
      if (this.fragmentOpcode !== undefined) throw new FrameError('new data frame while fragmented message is open')
      if (header.rsv1 && !this.deflate.enabled) throw new FrameError('rsv1 set without a negotiated extension')
      this.compressed = header.rsv1
      this.fragments = [payload]
      this.fragmentOpcode = header.opcode
      if (!header.fin) {
        this.metrics.fragmentedMessages++
        return
      }
    }

    const total = this.fragments.reduce((sum, part) => sum + part.length, 0)
    if (total > this.maxPayload) {
      throw new FrameError(`payload exceeds maxPayload (${total} > ${this.maxPayload})`, CLOSE_CODE.messageTooBig)
    }
    if (!header.fin) return

    let message = this.fragments.length === 1 ? this.fragments[0]! : Buffer.concat(this.fragments)
    const opcode = this.fragmentOpcode
    this.fragments = []
    this.fragmentOpcode = undefined
    if (this.compressed) {
      message = inflateMessage(message)
      this.compressed = false
    }
    const isBinary = opcode === OPCODE.binary
    if (!isBinary && !isValidUtf8(message)) throw new FrameError('text frame is not valid UTF-8', CLOSE_CODE.invalidPayload)
    this.metrics.messagesReceived++
    this.emit('message', this.binaryType === 'arraybuffer' && isBinary ? message.buffer : message, isBinary)
  }

  private protocolClose(code: number, message: string): void {
    this.metrics.errors++
    this.safeEmit('error', new WebSocketError(message, code))
    if (this.readyState === OPEN) {
      this.readyState = CLOSING
      this.closeSent = true
      this.closeCode = code
      this.writeFrame(OPCODE.close, encodeClosePayload(code, message.slice(0, 120)), false)
    }
    this.socket?.destroy()
    this.finalize(code, message)
  }

  private fail(error: Error, code: number): void {
    this.metrics.errors++
    if (this.readyState !== CLOSED) this.safeEmit('error', error)
    if (this.readyState !== CLOSED) this.socket?.destroy()
    this.finalize(code, error.message)
  }

  private finalize(code: number, reason: string): void {
    if (this.closedEmitted) return
    this.closedEmitted = true
    this.readyState = CLOSED
    if (this.closeTimer) clearTimeout(this.closeTimer)
    this.emit('close', code, reason)
  }

  static createClient(address: string | URL, options: ClientOptions = {}): WebSocket {
    const url = new URL(typeof address === 'string' ? address : address.toString())
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
      throw new WebSocketError(`unsupported protocol ${url.protocol}`, CLOSE_CODE.unsupportedData)
    }
    const secure = url.protocol === 'wss:'
    const port = Number(url.port || (secure ? 443 : 80))
    const key = randomBytes(16).toString('base64')
    const protocols = parseProtocols(options.protocols)
    const maxPayload = options.maxPayload ?? DEFAULT_MAX_PAYLOAD
    const deflate = deflateSettings(options.perMessageDeflate)
    const headers: Record<string, string> = {
      Connection: 'Upgrade',
      Upgrade: 'websocket',
      'Sec-WebSocket-Version': '13',
      'Sec-WebSocket-Key': key,
      ...(protocols.length > 0 ? { 'Sec-WebSocket-Protocol': protocols.join(', ') } : {}),
      ...(deflate.enabled
        ? { 'Sec-WebSocket-Extensions': 'permessage-deflate; client_no_context_takeover; server_no_context_takeover' }
        : {}),
      ...(options.origin ? { Origin: options.origin } : {}),
      ...options.headers,
    }

    const connection = WebSocket._create({
      url: url.toString(),
      isServer: false,
      maxPayload,
      deflate: { enabled: false, threshold: 0, level: 6 },
    })
    const request = secure ? httpsRequest : httpRequest
    const req = request({
      host: url.hostname,
      port,
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      headers,
      ...(options.createConnection ? { createConnection: options.createConnection as never } : {}),
    } as never)

    const timer = setTimeout(() => {
      req.destroy()
      connection.fail(new WebSocketError('handshake timed out', CLOSE_CODE.abnormal), CLOSE_CODE.abnormal)
    }, options.handshakeTimeout ?? 10_000)
    timer.unref?.()

    req.on('upgrade', (res: IncomingMessage, stream: Duplex, head: Buffer) => {
      clearTimeout(timer)
      const reject = (message: string) => {
        stream.destroy()
        connection.fail(new WebSocketError(message), CLOSE_CODE.protocolError)
      }
      if (res.statusCode !== 101) return reject(`unexpected handshake status ${res.statusCode}`)
      if (res.headers['sec-websocket-accept'] !== acceptKey(key)) return reject('invalid Sec-WebSocket-Accept header')
      const selected = String(res.headers['sec-websocket-protocol'] ?? '')
      if (selected && !protocols.includes(selected)) return reject(`server selected an unoffered protocol: ${selected}`)
      const extensions = String(res.headers['sec-websocket-extensions'] ?? '')
      connection.emit('upgrade', res)
      connection.bind(stream, head, {
        protocol: selected,
        extensions,
        deflate: extensions.includes('permessage-deflate') ? deflate : { enabled: false, threshold: 0, level: 6 },
      })
    })

    req.on('response', (res: IncomingMessage) => {
      clearTimeout(timer)
      res.resume()
      connection.fail(new WebSocketError(`unexpected server response ${res.statusCode}`), CLOSE_CODE.protocolError)
    })
    req.on('error', (error: Error) => {
      clearTimeout(timer)
      connection.fail(error, CLOSE_CODE.abnormal)
    })
    req.end()
    return connection
  }
}

export interface ConnectionInfo {
  origin: string
  req: IncomingMessage
  secure: boolean
}

export class WebSocketServer extends EventEmitter {
  readonly clients = new Set<WebSocket>()
  readonly options: ServerOptions
  private readonly httpServer: HttpServer | undefined
  private readonly ownsServer: boolean
  private heartbeat: ReturnType<typeof setInterval> | undefined

  constructor(options: ServerOptions = {}) {
    super()
    this.options = options
    const upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => this.handleUpgrade(req, socket, head)
    if (options.server) {
      this.httpServer = options.server
      this.ownsServer = false
      this.httpServer.on('upgrade', upgrade)
    } else if (!options.noServer) {
      this.httpServer = createHttpServer()
      this.ownsServer = true
      this.httpServer.on('upgrade', upgrade)
      this.httpServer.listen(options.port ?? 0, options.host, () => this.emit('listening'))
    } else {
      this.httpServer = undefined
      this.ownsServer = false
    }
    const interval = options.heartbeatInterval ?? 30_000
    if (interval > 0) {
      this.heartbeat = setInterval(() => {
        for (const client of this.clients) {
          if (!client.isAlive) {
            client.terminate()
            this.clients.delete(client)
            continue
          }
          client.isAlive = false
          client.ping()
        }
      }, interval)
      this.heartbeat.unref?.()
    }
  }

  address(): { port: number; host: string; family: string } | undefined {
    const address = this.httpServer?.address()
    if (!address || typeof address === 'string') return undefined
    return { port: address.port, host: address.address, family: address.family }
  }

  handleUpgrade(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    callback?: (socket: WebSocket, req: IncomingMessage) => void,
  ): void {
    const reject = (status: number, message: string) => {
      socket.write(`HTTP/1.1 ${status} ${message}\r\nConnection: close\r\n\r\n`)
      socket.destroy()
    }
    if (req.method !== 'GET') return reject(405, 'Method Not Allowed')
    if (String(req.headers.upgrade ?? '').toLowerCase() !== 'websocket') return reject(400, 'Bad Request')
    if (!String(req.headers.connection ?? '').toLowerCase().includes('upgrade')) return reject(400, 'Bad Request')
    if (req.headers['sec-websocket-version'] !== '13') {
      socket.write('HTTP/1.1 426 Upgrade Required\r\nSec-WebSocket-Version: 13\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return
    }
    const key = req.headers['sec-websocket-key']
    if (typeof key !== 'string' || Buffer.from(key, 'base64').length !== 16) return reject(400, 'Bad Request')
    if (this.options.path) {
      const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
      if (pathname !== this.options.path) return reject(404, 'Not Found')
    }

    const proceed = async () => {
      if (this.options.verifyClient) {
        const info: ConnectionInfo = {
          origin: String(req.headers.origin ?? ''),
          req,
          secure: Boolean((req.socket as { encrypted?: boolean }).encrypted),
        }
        let accepted = false
        try {
          accepted = await this.options.verifyClient(info)
        } catch {
          accepted = false
        }
        if (!accepted) return reject(401, 'Unauthorized')
      }

      const offered = parseProtocols(req.headers['sec-websocket-protocol'] as string | undefined)
      const protocol = this.options.handleProtocols?.(offered) ?? offered[0] ?? ''
      const clientExtensions = String(req.headers['sec-websocket-extensions'] ?? '')
      const deflate = deflateSettings(this.options.perMessageDeflate)
      const useDeflate = deflate.enabled && clientExtensions.includes('permessage-deflate')

      const lines = [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${acceptKey(key)}`,
      ]
      if (protocol) lines.push(`Sec-WebSocket-Protocol: ${protocol}`)
      if (useDeflate) {
        lines.push('Sec-WebSocket-Extensions: permessage-deflate; server_no_context_takeover; client_no_context_takeover')
      }
      socket.write(`${lines.join('\r\n')}\r\n\r\n`)

      const connection = WebSocket._create({
        url: req.url ?? '/',
        isServer: true,
        maxPayload: this.options.maxPayload ?? DEFAULT_MAX_PAYLOAD,
        deflate: useDeflate ? deflate : { enabled: false, threshold: 0, level: 6 },
      })
      if (this.options.clientTracking !== false) this.clients.add(connection)
      connection.on('close', () => this.clients.delete(connection))
      connection.on('pong', () => {
        connection.isAlive = true
      })
      connection.bind(socket, head, {
        protocol,
        extensions: useDeflate ? 'permessage-deflate' : '',
        deflate: useDeflate ? deflate : { enabled: false, threshold: 0, level: 6 },
      })
      callback?.(connection, req)
      this.emit('connection', connection, req)
    }
    void proceed()
  }

  /** Broadcast a message to every connected client. */
  broadcast(data: string | Buffer): number {
    let sent = 0
    for (const client of this.clients) {
      if (client.readyState === OPEN) {
        client.send(data)
        sent++
      }
    }
    return sent
  }

  close(callback?: (error?: Error) => void): void {
    if (this.heartbeat) clearInterval(this.heartbeat)
    for (const client of this.clients) client.close(CLOSE_CODE.goingAway, 'server closing')
    this.clients.clear()
    if (this.ownsServer && this.httpServer) {
      this.httpServer.close((error) => callback?.(error ?? undefined))
      return
    }
    callback?.()
  }
}

/** Convenience factory matching the `ws` client signature. */
export function createWebSocket(address: string | URL, options?: ClientOptions): WebSocket {
  return WebSocket.createClient(address, options)
}
