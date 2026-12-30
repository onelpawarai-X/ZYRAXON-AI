// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * RFC 6455 server: HTTP upgrade handling, path filtering, client tracking,
 * subprotocol selection and graceful shutdown.
 */

import { EventEmitter } from "node:events"
import { createServer, type IncomingMessage, type Server } from "node:http"
import type { Duplex } from "node:stream"
import type { AddressInfo } from "node:net"
import { buildHandshakeResponse, verifyClientHandshake, type HandshakeOptions } from "./handshake.ts"
import { adoptSocket, WebSocket, type WebSocketOptions } from "./websocket.ts"

export interface WebSocketServerOptions extends Omit<WebSocketOptions, "protocols">, HandshakeOptions {
  port?: number
  host?: string
  server?: Server
  noServer?: boolean
  path?: string
  clientTracking?: boolean
  backlog?: number
  maxPayload?: number
  perMessageDeflate?: boolean
  verifyClient?: (
    info: { origin: string; secure: boolean; req: IncomingMessage },
  ) => boolean | Promise<boolean>
}

export interface UpgradeInfo {
  origin: string
  secure: boolean
  req: IncomingMessage
}

export class WebSocketServer extends EventEmitter {
  clients: Set<WebSocket> = new Set()
  readonly options: WebSocketServerOptions
  private readonly server: Server | null
  private readonly ownsServer: boolean
  private readonly path?: string
  private listening = false

  constructor(options: WebSocketServerOptions = {}) {
    super()
    this.options = options
    this.path = options.path
    if (options.noServer) {
      this.server = null
      this.ownsServer = false
      return
    }
    if (options.server) {
      this.server = options.server
      this.ownsServer = false
      this.server.on("upgrade", this.handleUpgradeBound)
      return
    }
    this.server = createServer((request, response) => {
      if (this.listenerCount("request")) this.emit("request", request, response)
      else {
        response.writeHead(426, { "Content-Type": "text/plain", Upgrade: "websocket" })
        response.end("Upgrade Required")
      }
    })
    this.ownsServer = true
    this.server.on("upgrade", this.handleUpgradeBound)
    this.server.on("error", (error) => this.emit("error", error))
    this.server.listen(options.port ?? 0, options.host, () => {
      this.listening = true
      this.emit("listening")
    })
  }

  private readonly handleUpgradeBound = (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
    this.handleUpgrade(request, socket as never, head, (ws) => this.emit("connection", ws, request))
  }

  /** Whether the request path is handled by this server. */
  shouldHandle(request: IncomingMessage): boolean {
    if (!this.path) return true
    const url = request.url ?? "/"
    const pathname = url.split("?")[0]
    return pathname === this.path
  }

  /**
   * Completes the handshake for an upgrade request. Callers using
   * `noServer: true` must invoke this from their own `upgrade` listener.
   */
  handleUpgrade(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    callback: (ws: WebSocket, request: IncomingMessage) => void,
  ): void {
    const rawSocket = socket as unknown as import("node:net").Socket
    if (!this.shouldHandle(request)) {
      reject(rawSocket, 400, "Invalid path")
      return
    }

    const verify = this.options.verifyClient
    const proceed = (accepted: boolean): void => {
      if (!accepted) {
        reject(rawSocket, 401, "Unauthorized")
        return
      }
      const result = verifyClientHandshake(request, this.options)
      if (!result.ok) {
        reject(rawSocket, result.status, result.message ?? "Bad Request")
        return
      }

      rawSocket.write(buildHandshakeResponse(result))
      const ws = adoptSocket(rawSocket, {
        protocol: result.protocol,
        perMessageDeflate: result.perMessageDeflate,
        maxPayload: this.options.maxPayload,
        binaryType: this.options.binaryType,
      })
      if (this.options.clientTracking !== false) {
        this.clients.add(ws)
        ws.on("close", () => this.clients.delete(ws))
      }
      if (head.length) rawSocket.unshift(head)
      callback(ws, request)
    }

    if (verify) {
      Promise.resolve(
        verify({
          origin: String(request.headers.origin ?? ""),
          secure: Boolean((request.socket as { encrypted?: boolean }).encrypted),
          req: request,
        }),
      )
        .then(proceed)
        .catch(() => reject(rawSocket, 500, "Internal Server Error"))
      return
    }
    proceed(true)
  }

  /** Sends a message to every connected client. */
  broadcast(data: string | Buffer, options: { binary?: boolean; except?: WebSocket } = {}): number {
    let sent = 0
    for (const client of this.clients) {
      if (client === options.except) continue
      if (client.readyState !== WebSocket.OPEN) continue
      client.send(data)
      sent++
    }
    return sent
  }

  address(): AddressInfo | string | null {
    return this.server?.address() ?? null
  }

  /** Stops accepting connections and closes every client. */
  close(callback?: (error?: Error) => void): void {
    for (const client of [...this.clients]) client.close(1001, "server shutting down")
    this.clients.clear()
    if (!this.server) {
      callback?.()
      return
    }
    if (this.ownsServer) this.server.close((error) => callback?.(error ?? undefined))
    else {
      this.server.off("upgrade", this.handleUpgradeBound)
      callback?.()
    }
    this.listening = false
    this.emit("close")
  }

  get isListening(): boolean {
    return this.listening
  }
}

function reject(socket: import("node:net").Socket, status: number, message: string): void {
  const body = `${message}\n`
  socket.write(
    `HTTP/1.1 ${status} ${message}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
  )
  socket.destroy()
}

export { WebSocket }
