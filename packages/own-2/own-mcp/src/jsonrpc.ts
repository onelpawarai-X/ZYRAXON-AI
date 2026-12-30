// Copyright (c) 2026 onelpawarai. All rights reserved.

/** JSON-RPC 2.0 primitives, error codes and an NDJSON connection. */

export type JsonRpcId = string | number

export interface JsonRpcRequest {
  jsonrpc: "2.0"
  id: JsonRpcId
  method: string
  params?: unknown
}

export interface JsonRpcNotification {
  jsonrpc: "2.0"
  method: string
  params?: unknown
}

export interface JsonRpcErrorObject {
  code: number
  message: string
  data?: unknown
}

export interface JsonRpcSuccess {
  jsonrpc: "2.0"
  id: JsonRpcId
  result: unknown
}

export interface JsonRpcFailure {
  jsonrpc: "2.0"
  id: JsonRpcId | null
  error: JsonRpcErrorObject
}

export type JsonRpcResponse = JsonRpcSuccess | JsonRpcFailure
export type JsonRpcMessage = JsonRpcRequest | JsonRpcNotification | JsonRpcResponse

export const JsonRpcErrorCodes = {
  parseError: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internalError: -32603,
  // MCP specific range
  resourceNotFound: -32002,
  requestCancelled: -32800,
  contentTooLarge: -32001,
} as const

export class JsonRpcError extends Error {
  readonly code: number
  readonly data?: unknown
  constructor(code: number, message: string, data?: unknown) {
    super(message)
    this.name = "JsonRpcError"
    this.code = code
    this.data = data
  }

  toObject(): JsonRpcErrorObject {
    return this.data === undefined ? { code: this.code, message: this.message } : { code: this.code, message: this.message, data: this.data }
  }
}

export function isJsonRpcRequest(message: JsonRpcMessage): message is JsonRpcRequest {
  return "method" in message && "id" in message
}

export function isJsonRpcNotification(message: JsonRpcMessage): message is JsonRpcNotification {
  return "method" in message && !("id" in message)
}

export function isJsonRpcResponse(message: JsonRpcMessage): message is JsonRpcResponse {
  return !("method" in message) && "id" in message
}

export interface Transport {
  start(onMessage: (message: JsonRpcMessage) => void, onClose?: (error?: Error) => void): Promise<void>
  send(message: JsonRpcMessage): Promise<void> | void
  close(): Promise<void> | void
}

export interface RequestOptions {
  timeoutMs?: number
  signal?: AbortSignal
  onCancel?: () => void
}

export class RequestTimeoutError extends JsonRpcError {
  constructor(method: string, timeoutMs: number) {
    super(JsonRpcErrorCodes.requestCancelled, `request "${method}" timed out after ${timeoutMs}ms`)
    this.name = "RequestTimeoutError"
  }
}

type PendingRequest = {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  method: string
  timer?: ReturnType<typeof setTimeout>
  signal?: AbortSignal
  onAbort?: () => void
}

/**
 * Bidirectional JSON-RPC connection. Both peers may issue requests, which is
 * required by MCP (server-initiated sampling/elicitation).
 */
export class JsonRpcConnection {
  private readonly pending = new Map<JsonRpcId, PendingRequest>()
  private readonly requestHandlers = new Map<string, (params: unknown, id: JsonRpcId) => unknown | Promise<unknown>>()
  private readonly notificationHandlers = new Map<string, Set<(params: unknown) => void>>()
  private nextId = 1
  private closed = false
  private readonly defaultTimeoutMs: number

  constructor(
    private readonly transport: Transport,
    options: { defaultTimeoutMs?: number } = {},
  ) {
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 60_000
  }

  async start(): Promise<void> {
    await this.transport.start(
      (message) => void this.handleMessage(message),
      () => this.rejectAll(new JsonRpcError(JsonRpcErrorCodes.internalError, "transport closed")),
    )
  }

  onRequest(method: string, handler: (params: unknown, id: JsonRpcId) => unknown | Promise<unknown>): void {
    this.requestHandlers.set(method, handler)
  }

  onNotification(method: string, handler: (params: unknown) => void): () => void {
    const handlers = this.notificationHandlers.get(method) ?? new Set()
    handlers.add(handler)
    this.notificationHandlers.set(method, handlers)
    return () => handlers.delete(handler)
  }

  async request<T = unknown>(method: string, params?: unknown, options: RequestOptions = {}): Promise<T> {
    if (this.closed) throw new JsonRpcError(JsonRpcErrorCodes.internalError, "connection closed")
    const id = this.nextId++
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs
    const promise = new Promise<T>((resolve, reject) => {
      const pending: PendingRequest = {
        resolve: resolve as (value: unknown) => void,
        reject,
        method,
        signal: options.signal,
      }
      if (timeoutMs > 0) {
        pending.timer = setTimeout(() => {
          this.pending.delete(id)
          options.onCancel?.()
          void this.transport.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: id, reason: "timeout" } })
          reject(new RequestTimeoutError(method, timeoutMs))
        }, timeoutMs)
      }
      if (options.signal) {
        pending.onAbort = () => {
          this.pending.delete(id)
          void this.transport.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: id, reason: "aborted" } })
          reject(new JsonRpcError(JsonRpcErrorCodes.requestCancelled, `request "${method}" aborted`))
        }
        if (options.signal.aborted) pending.onAbort()
        else options.signal.addEventListener("abort", pending.onAbort, { once: true })
      }
      this.pending.set(id, pending)
    })
    await this.transport.send({ jsonrpc: "2.0", id, method, params })
    return promise
  }

  notify(method: string, params?: unknown): void {
    if (this.closed) return
    void this.transport.send({ jsonrpc: "2.0", method, params })
  }

  private async handleMessage(message: JsonRpcMessage): Promise<void> {
    if (!("method" in message)) {
      const response = message as JsonRpcResponse
      if (response.id === null) return
      const pending = this.pending.get(response.id)
      if (!pending) return
      this.pending.delete(response.id)
      if (pending.timer) clearTimeout(pending.timer)
      if (pending.signal && pending.onAbort) pending.signal.removeEventListener("abort", pending.onAbort)
      if ("error" in response) pending.reject(new JsonRpcError(response.error.code, response.error.message, response.error.data))
      else pending.resolve(response.result)
      return
    }

    const incoming = message as JsonRpcRequest | JsonRpcNotification
    if (!("id" in incoming)) {
      for (const handler of this.notificationHandlers.get(incoming.method) ?? []) {
        try {
          handler(incoming.params)
        } catch {
          // Notification handlers must never break the connection.
        }
      }
      return
    }

    const handler = this.requestHandlers.get(incoming.method)
    if (!handler) {
      await this.transport.send({
        jsonrpc: "2.0",
        id: incoming.id,
        error: { code: JsonRpcErrorCodes.methodNotFound, message: `method "${incoming.method}" not found` },
      })
      return
    }
    try {
      const result = await handler(incoming.params, incoming.id)
      await this.transport.send({ jsonrpc: "2.0", id: incoming.id, result: result ?? null })
    } catch (error) {
      const rpcError =
        error instanceof JsonRpcError
          ? error
          : new JsonRpcError(JsonRpcErrorCodes.internalError, (error as Error)?.message ?? "internal error")
      await this.transport.send({ jsonrpc: "2.0", id: incoming.id, error: rpcError.toObject() })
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
    this.rejectAll(new JsonRpcError(JsonRpcErrorCodes.internalError, "connection closed"))
    await this.transport.close()
  }
}
