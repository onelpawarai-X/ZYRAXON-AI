// Copyright (c) 2027 onelpawarai. All rights reserved.

/** ACP wire protocol: NDJSON JSON-RPC 2.0 with bidirectional requests. */

export type AcpId = string | number

export interface AcpRequest {
  jsonrpc: "2.0"
  id: AcpId
  method: string
  params?: unknown
}

export interface AcpNotification {
  jsonrpc: "2.0"
  method: string
  params?: unknown
}

export interface AcpErrorObject {
  code: number
  message: string
  data?: unknown
}

export type AcpMessage =
  | AcpRequest
  | AcpNotification
  | { jsonrpc: "2.0"; id: AcpId; result: unknown }
  | { jsonrpc: "2.0"; id: AcpId | null; error: AcpErrorObject }

export const AcpErrorCodes = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
  authRequired: -32000,
  resourceNotFound: -32002,
  requestCancelled: -32800,
} as const

export class AcpError extends Error {
  readonly code: number
  readonly data?: unknown
  constructor(code: number, message: string, data?: unknown) {
    super(message)
    this.name = "AcpError"
    this.code = code
    this.data = data
  }
  toObject(): AcpErrorObject {
    return this.data === undefined ? { code: this.code, message: this.message } : { code: this.code, message: this.message, data: this.data }
  }
}

export interface AcpTransport {
  start(onMessage: (message: AcpMessage) => void, onClose?: (error?: Error) => void): Promise<void>
  send(message: AcpMessage): Promise<void> | void
  close(): Promise<void> | void
}

type Pending = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer?: ReturnType<typeof setTimeout>
}

export class AcpConnection {
  private readonly pending = new Map<AcpId, Pending>()
  private readonly handlers = new Map<string, (params: unknown, id: AcpId) => unknown | Promise<unknown>>()
  private readonly notifications = new Map<string, Set<(params: unknown) => void>>()
  private nextId = 1
  private closed = false

  constructor(
    private readonly transport: AcpTransport,
    private readonly defaultTimeoutMs = 120_000,
  ) {}

  async start(): Promise<void> {
    await this.transport.start(
      (message) => void this.dispatch(message),
      () => this.rejectAll(new AcpError(AcpErrorCodes.internalError, "transport closed")),
    )
  }

  handle(method: string, handler: (params: unknown, id: AcpId) => unknown | Promise<unknown>): void {
    this.handlers.set(method, handler)
  }

  on(method: string, handler: (params: unknown) => void): () => void {
    const set = this.notifications.get(method) ?? new Set()
    set.add(handler)
    this.notifications.set(method, set)
    return () => set.delete(handler)
  }

  async request<T = unknown>(method: string, params?: unknown, timeoutMs = this.defaultTimeoutMs): Promise<T> {
    if (this.closed) throw new AcpError(AcpErrorCodes.internalError, "connection closed")
    const id = this.nextId++
    const promise = new Promise<T>((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              this.pending.delete(id)
              reject(new AcpError(AcpErrorCodes.requestCancelled, `request "${method}" timed out after ${timeoutMs}ms`))
            }, timeoutMs)
          : undefined
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer })
    })
    await this.transport.send({ jsonrpc: "2.0", id, method, params })
    return promise
  }

  notify(method: string, params?: unknown): void {
    if (this.closed) return
    void this.transport.send({ jsonrpc: "2.0", method, params })
  }

  private async dispatch(message: AcpMessage): Promise<void> {
    if (!("method" in message)) {
      const response = message as { id: AcpId | null; result?: unknown; error?: AcpErrorObject }
      if (response.id === null) return
      const pending = this.pending.get(response.id)
      if (!pending) return
      this.pending.delete(response.id)
      if (pending.timer) clearTimeout(pending.timer)
      if (response.error) pending.reject(new AcpError(response.error.code, response.error.message, response.error.data))
      else pending.resolve(response.result)
      return
    }

    const incoming = message as AcpRequest | AcpNotification
    if (!("id" in incoming)) {
      for (const handler of this.notifications.get(incoming.method) ?? []) {
        try {
          handler(incoming.params)
        } catch {
          // ignore listener failures
        }
      }
      return
    }

    const handler = this.handlers.get(incoming.method)
    if (!handler) {
      await this.transport.send({
        jsonrpc: "2.0",
        id: incoming.id,
        error: { code: AcpErrorCodes.methodNotFound, message: `method "${incoming.method}" not found` },
      })
      return
    }
    try {
      const result = await handler(incoming.params, incoming.id)
      await this.transport.send({ jsonrpc: "2.0", id: incoming.id, result: result ?? null })
    } catch (error) {
      const acpError =
        error instanceof AcpError ? error : new AcpError(AcpErrorCodes.internalError, (error as Error)?.message ?? "internal error")
      await this.transport.send({ jsonrpc: "2.0", id: incoming.id, error: acpError.toObject() })
    }
  }

  private rejectAll(error: Error): void {
    this.closed = true
    for (const [id, pending] of this.pending) {
      if (pending.timer) clearTimeout(pending.timer)
      pending.reject(error)
      this.pending.delete(id)
    }
  }

  async close(): Promise<void> {
    this.closed = true
    this.rejectAll(new AcpError(AcpErrorCodes.internalError, "connection closed"))
    await this.transport.close()
  }
}

/** NDJSON transport over arbitrary duplex streams (stdin/stdout, sockets, pipes). */
export function streamTransport(options: {
  readable: ReadableStream<Uint8Array>
  writable: { write(chunk: string): unknown; flush?(): void }
}): AcpTransport {
  return {
    async start(onMessage, onClose) {
      const reader = options.readable.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      void (async () => {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let index = buffer.indexOf("\n")
          while (index !== -1) {
            const line = buffer.slice(0, index).trim()
            buffer = buffer.slice(index + 1)
            if (line) {
              try {
                onMessage(JSON.parse(line) as AcpMessage)
              } catch {
                // ignore malformed lines
              }
            }
            index = buffer.indexOf("\n")
          }
        }
        onClose?.()
      })()
    },
    send(message) {
      options.writable.write(`${JSON.stringify(message)}\n`)
      options.writable.flush?.()
    },
    close() {},
  }
}

/** In-memory duplex transport pair used for embedding agent and client. */
export function memoryTransportPair(): { agent: AcpTransport; client: AcpTransport } {
  let agentListener: ((message: AcpMessage) => void) | undefined
  let clientListener: ((message: AcpMessage) => void) | undefined
  const make = (side: "agent" | "client"): AcpTransport => ({
    async start(onMessage) {
      if (side === "agent") agentListener = onMessage
      else clientListener = onMessage
    },
    async send(message) {
      const target = side === "agent" ? clientListener : agentListener
      const copy = JSON.parse(JSON.stringify(message)) as AcpMessage
      queueMicrotask(() => target?.(copy))
    },
    async close() {},
  })
  return { agent: make("agent"), client: make("client") }
}
