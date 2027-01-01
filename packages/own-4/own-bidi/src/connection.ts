// Copyright (c) 2027 onelpawarai. All rights reserved.

import { BrowserError, Emitter, Metrics, WebSocketClient, type WebSocketClientOptions } from "@zyraxon-ai/own-browser-core"

export interface BidiConnectionOptions {
  timeoutMs?: number
  metrics?: Metrics
  websocket?: WebSocketClientOptions
}

export interface BidiEvent {
  method: string
  params: Record<string, unknown>
  sessionId?: string
}

export interface BidiErrorPayload {
  error: string
  message: string
  stacktrace?: string
}

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: unknown) => void
  method: string
  timer: ReturnType<typeof setTimeout> | null
  startedAt: number
}

type ConnectionEvents = {
  event: [BidiEvent]
  disconnect: [{ code: number; reason: string }]
}

/**
 * WebDriver BiDi transport: JSON command/response correlation plus event fan-out.
 * BiDi is the cross-browser protocol (Firefox, WebKit, Chromium), so this client
 * is engine agnostic and never assumes CDP semantics.
 */
export class BidiConnection {
  readonly url: string
  readonly metrics: Metrics
  readonly defaultTimeoutMs: number
  #client: WebSocketClient
  #nextId = 1
  #pending = new Map<number, Pending>()
  #emitter = new Emitter<ConnectionEvents>()
  #closed = false

  private constructor(client: WebSocketClient, options: BidiConnectionOptions = {}) {
    this.#client = client
    this.url = client.url
    this.metrics = options.metrics ?? new Metrics()
    this.defaultTimeoutMs = options.timeoutMs ?? 30_000
    client.on("message", (event) => {
      if (typeof event.data !== "string") return
      this.#onMessage(event.data)
    })
    client.on("close", (info) => this.#onClose(info.code, info.reason))
    client.on("error", (error) => this.#onClose(1006, error.message))
    this.#emitter.onListenerError = (error, event) => {
      this.metrics.increment("bidi.listener_error", 1, { event: String(event) })
      void error
    }
  }

  static async connect(url: string, options: BidiConnectionOptions = {}): Promise<BidiConnection> {
    const client = await WebSocketClient.connect(url, { pingIntervalMs: 20_000, ...options.websocket })
    return new BidiConnection(client, options)
  }

  get closed(): boolean {
    return this.#closed
  }

  get pendingCount(): number {
    return this.#pending.size
  }

  send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}, options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<T> {
    if (this.#closed) return Promise.reject(new BrowserError(`BiDi connection closed (${method})`, { code: "closed" }))
    const id = this.#nextId++
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs
    return new Promise<T>((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              this.#pending.delete(id)
              this.metrics.increment("bidi.timeout", 1, { method })
              reject(new BrowserError(`BiDi command ${method} timed out after ${timeoutMs}ms`, { code: "timeout", details: { method } }))
            }, timeoutMs)
          : null
      const onAbort = () => {
        this.#pending.delete(id)
        if (timer) clearTimeout(timer)
        reject(new BrowserError(`BiDi command ${method} aborted`, { code: "closed" }))
      }
      if (options.signal) {
        if (options.signal.aborted) return onAbort()
        options.signal.addEventListener("abort", onAbort, { once: true })
      }
      this.#pending.set(id, { resolve: resolve as (value: unknown) => void, reject, method, timer, startedAt: performance.now() })
      this.metrics.increment("bidi.command", 1, { method })
      try {
        this.#client.send(JSON.stringify({ id, method, params }))
      } catch (error) {
        this.#pending.delete(id)
        if (timer) clearTimeout(timer)
        reject(BrowserError.from(error, "transport", method))
      }
    })
  }

  on(method: string, handler: (params: Record<string, unknown>) => void): () => void {
    return this.#emitter.on("event", (event) => {
      if (event.method === method) handler(event.params)
    })
  }

  onAny(handler: (event: BidiEvent) => void): () => void {
    return this.#emitter.on("event", handler)
  }

  onDisconnect(handler: (info: { code: number; reason: string }) => void): () => void {
    return this.#emitter.on("disconnect", handler)
  }

  waitForEvent(method: string, options: { predicate?: (params: Record<string, unknown>) => boolean; timeoutMs?: number } = {}): Promise<Record<string, unknown>> {
    const { predicate, timeoutMs = this.defaultTimeoutMs } = options
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off()
        reject(new BrowserError(`timed out waiting for BiDi event ${method}`, { code: "timeout", details: { method } }))
      }, timeoutMs)
      const off = this.on(method, (params) => {
        if (predicate && !predicate(params)) return
        clearTimeout(timer)
        off()
        resolve(params)
      })
    })
  }

  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    for (const [id, pending] of this.#pending) {
      if (pending.timer) clearTimeout(pending.timer)
      pending.reject(new BrowserError(`BiDi connection closed during ${pending.method}`, { code: "closed" }))
      this.#pending.delete(id)
    }
    await this.#client.close().catch(() => {})
    this.#emitter.emit("disconnect", { code: 1000, reason: "client closed" })
  }

  #onClose(code: number, reason: string): void {
    if (this.#closed) return
    this.#closed = true
    for (const [id, pending] of this.#pending) {
      if (pending.timer) clearTimeout(pending.timer)
      pending.reject(new BrowserError(`BiDi connection lost during ${pending.method}: ${reason}`, { code: "transport" }))
      this.#pending.delete(id)
    }
    this.metrics.increment("bidi.disconnect", 1, { code })
    this.#emitter.emit("disconnect", { code, reason })
  }

  #onMessage(raw: string): void {
    let message: Record<string, unknown>
    try {
      message = JSON.parse(raw) as Record<string, unknown>
    } catch {
      this.metrics.increment("bidi.malformed_message", 1)
      return
    }
    if (typeof message.id === "number") {
      const pending = this.#pending.get(message.id)
      if (!pending) return
      this.#pending.delete(message.id)
      if (pending.timer) clearTimeout(pending.timer)
      this.metrics.observe("bidi.command.ms", performance.now() - pending.startedAt, { method: pending.method })
      if (message.error) {
        const payload: BidiErrorPayload = {
          error: String(message.error),
          message: String(message.message ?? ""),
          stacktrace: typeof message.stacktrace === "string" ? message.stacktrace : undefined,
        }
        this.metrics.increment("bidi.error", 1, { method: pending.method, error: payload.error })
        pending.reject(
          new BrowserError(`${pending.method}: ${payload.error}: ${payload.message}`, {
            code: "protocol",
            retryable: payload.error === "unknown error" || payload.error === "no such frame",
            details: payload as unknown as Record<string, unknown>,
          }),
        )
        return
      }
      pending.resolve((message.result as Record<string, unknown>) ?? {})
      return
    }
    if (typeof message.method === "string") {
      this.#emitter.emit("event", {
        method: message.method,
        params: (message.params as Record<string, unknown>) ?? {},
        sessionId: typeof message.sessionId === "string" ? message.sessionId : undefined,
      })
    }
  }
}
