// Copyright (c) 2027 onelpawarai. All rights reserved.

import { Emitter } from "./events"
import { BrowserError, type CdpProtocolError } from "./errors"
import { Metrics } from "./metrics"
import { WebSocketTransport, type Transport } from "./transport"
import type { WebSocketClientOptions } from "./ws"

export interface CdpCallOptions {
  sessionId?: string
  timeoutMs?: number
  signal?: AbortSignal
}

export interface CdpEvent {
  method: string
  params: Record<string, unknown>
  sessionId?: string
}

type CdpEvents = {
  event: [CdpEvent]
  disconnect: [{ code: number; reason: string }]
}

interface PendingCall {
  resolve: (value: unknown) => void
  reject: (error: unknown) => void
  method: string
  timer: ReturnType<typeof setTimeout> | null
  signal?: AbortSignal
  onAbort?: () => void
  startedAt: number
}

export interface CdpClientOptions {
  defaultTimeoutMs?: number
  metrics?: Metrics
  websocket?: WebSocketClientOptions
}

/**
 * Chrome DevTools Protocol client. Handles flattened sessions, per-call
 * timeouts, event fan-out, graceful teardown and latency metrics.
 */
export class CdpClient {
  #transport: Transport
  #nextId = 1
  #pending = new Map<number, PendingCall>()
  #emitter = new Emitter<CdpEvents>()
  #sessions = new Map<string, CdpSession>()
  #closed = false
  readonly metrics: Metrics
  readonly defaultTimeoutMs: number

  constructor(transport: Transport, options: CdpClientOptions = {}) {
    this.#transport = transport
    this.metrics = options.metrics ?? new Metrics()
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000
    transport.onMessage((message) => this.#onMessage(message))
    transport.onClose((info) => this.#onTransportClose(info))
    this.#emitter.onListenerError = (error, event) => {
      this.metrics.increment("cdp.listener_error", 1, { event: String(event) })
      void error
    }
  }

  static async connect(wsEndpoint: string, options: CdpClientOptions = {}): Promise<CdpClient> {
    const transport = await WebSocketTransport.connect(wsEndpoint, options.websocket)
    return new CdpClient(transport, options)
  }

  get closed(): boolean {
    return this.#closed
  }

  get sessionCount(): number {
    return this.#sessions.size
  }

  send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}, options: CdpCallOptions = {}): Promise<T> {
    if (this.#closed) return Promise.reject(new BrowserError(`CDP connection closed (${method})`, { code: "closed" }))
    const id = this.#nextId++
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs
    const message: Record<string, unknown> = { id, method, params }
    if (options.sessionId) message.sessionId = options.sessionId

    return new Promise<T>((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              this.#pending.delete(id)
              this.metrics.increment("cdp.timeout", 1, { method })
              reject(
                new BrowserError(`CDP call ${method} timed out after ${timeoutMs}ms`, {
                  code: "timeout",
                  details: { method, timeoutMs },
                }),
              )
            }, timeoutMs)
          : null
      const onAbort = options.signal
        ? () => {
            this.#pending.delete(id)
            if (timer) clearTimeout(timer)
            reject(new BrowserError(`CDP call ${method} aborted`, { code: "closed" }))
          }
        : undefined
      if (options.signal) {
        if (options.signal.aborted) return onAbort?.()
        options.signal.addEventListener("abort", onAbort!, { once: true })
      }
      this.#pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        method,
        timer,
        signal: options.signal,
        onAbort,
        startedAt: performance.now(),
      })
      try {
        this.#transport.send(JSON.stringify(message))
      } catch (error) {
        this.#pending.delete(id)
        if (timer) clearTimeout(timer)
        reject(BrowserError.from(error, "transport", method))
        return
      }
      this.metrics.increment("cdp.command", 1, { method })
    })
  }

  on(method: string, handler: (params: Record<string, unknown>, sessionId?: string) => void): () => void {
    return this.#emitter.on("event", (event) => {
      if (event.method !== method) return
      handler(event.params, event.sessionId)
    })
  }

  onAny(handler: (event: CdpEvent) => void): () => void {
    return this.#emitter.on("event", handler)
  }

  onDisconnect(handler: (info: { code: number; reason: string }) => void): () => void {
    return this.#emitter.on("disconnect", handler)
  }

  waitForEvent(method: string, options: { predicate?: (params: Record<string, unknown>, sessionId?: string) => boolean; timeoutMs?: number; sessionId?: string } = {}): Promise<Record<string, unknown>> {
    const { predicate, timeoutMs = this.defaultTimeoutMs, sessionId } = options
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off()
        reject(new BrowserError(`timed out waiting for CDP event ${method}`, { code: "timeout", details: { method } }))
      }, timeoutMs)
      const off = this.on(method, (params, eventSessionId) => {
        if (sessionId !== undefined && eventSessionId !== sessionId) return
        if (predicate && !predicate(params, eventSessionId)) return
        clearTimeout(timer)
        off()
        resolve(params)
      })
    })
  }

  async version(): Promise<{ protocolVersion: string; product: string; revision: string; userAgent: string; jsVersion: string }> {
    return this.send("Browser.getVersion")
  }

  /** Attaches a flattened session to a target (page, iframe, worker). */
  async attachToTarget(targetId: string, options: { flatten?: boolean; timeoutMs?: number } = {}): Promise<CdpSession> {
    const existing = this.#sessions.get(targetId)
    if (existing && !existing.detached) return existing
    const { sessionId } = await this.send<{ sessionId: string }>("Target.attachToTarget", {
      targetId,
      flatten: options.flatten ?? true,
    })
    const session = new CdpSession(this, sessionId, targetId)
    this.#sessions.set(targetId, session)
    return session
  }

  session(sessionId: string): CdpSession | undefined {
    for (const session of this.#sessions.values()) if (session.sessionId === sessionId) return session
    return undefined
  }

  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    for (const [id, pending] of this.#pending) {
      if (pending.timer) clearTimeout(pending.timer)
      if (pending.signal && pending.onAbort) pending.signal.removeEventListener("abort", pending.onAbort)
      pending.reject(new BrowserError(`CDP connection closed during ${pending.method}`, { code: "closed" }))
      this.#pending.delete(id)
    }
    try {
      await this.#transport.close()
    } catch {
      // closing a dead transport is not an error
    }
    this.#emitter.emit("disconnect", { code: 1000, reason: "client closed" })
    this.#emitter.removeAllListeners()
  }

  #onTransportClose(info: { code: number; reason: string }): void {
    if (this.#closed) return
    this.#closed = true
    for (const [id, pending] of this.#pending) {
      if (pending.timer) clearTimeout(pending.timer)
      pending.reject(new BrowserError(`CDP connection lost during ${pending.method}: ${info.reason}`, { code: "transport" }))
      this.#pending.delete(id)
    }
    this.metrics.increment("cdp.disconnect", 1, { code: info.code })
    this.#emitter.emit("disconnect", info)
  }

  #onMessage(raw: string): void {
    let message: Record<string, unknown>
    try {
      message = JSON.parse(raw) as Record<string, unknown>
    } catch (error) {
      this.metrics.increment("cdp.malformed_message", 1)
      this.#emitter.emit("event", { method: "protocol.malformed", params: { raw: raw.slice(0, 512) } })
      return
    }
    if (typeof message.id === "number") {
      const pending = this.#pending.get(message.id)
      if (!pending) return
      this.#pending.delete(message.id)
      if (pending.timer) clearTimeout(pending.timer)
      if (pending.signal && pending.onAbort) pending.signal.removeEventListener("abort", pending.onAbort)
      this.metrics.observe("cdp.command.ms", performance.now() - pending.startedAt, { method: pending.method })
      if (message.error) {
        const error = message.error as CdpProtocolError
        this.metrics.increment("cdp.error", 1, { method: pending.method })
        pending.reject(
          new BrowserError(`${pending.method}: ${error.message}`, {
            code: "protocol",
            retryable: false,
            details: { cdpCode: error.code, data: error.data, method: pending.method },
          }),
        )
      } else {
        pending.resolve(message.result ?? {})
      }
      return
    }
    if (typeof message.method === "string") {
      const event: CdpEvent = {
        method: message.method,
        params: (message.params as Record<string, unknown>) ?? {},
        sessionId: typeof message.sessionId === "string" ? message.sessionId : undefined,
      }
      this.#emitter.emit("event", event)
    }
  }
}

/** A flattened CDP session scoped to one target. */
export class CdpSession {
  readonly sessionId: string
  readonly targetId: string
  #client: CdpClient
  #detached = false

  constructor(client: CdpClient, sessionId: string, targetId: string) {
    this.#client = client
    this.sessionId = sessionId
    this.targetId = targetId
  }

  get detached(): boolean {
    return this.#detached
  }

  send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}, options: Omit<CdpCallOptions, "sessionId"> = {}): Promise<T> {
    if (this.#detached) return Promise.reject(new BrowserError(`session ${this.sessionId} detached`, { code: "closed" }))
    return this.#client.send<T>(method, params, { ...options, sessionId: this.sessionId })
  }

  on(method: string, handler: (params: Record<string, unknown>) => void): () => void {
    return this.#client.on(method, (params, sessionId) => {
      if (sessionId !== this.sessionId) return
      handler(params)
    })
  }

  waitForEvent(method: string, options: { predicate?: (params: Record<string, unknown>) => boolean; timeoutMs?: number } = {}): Promise<Record<string, unknown>> {
    return this.#client.waitForEvent(method, { ...options, sessionId: this.sessionId })
  }

  async detach(): Promise<void> {
    if (this.#detached) return
    this.#detached = true
    try {
      await this.#client.send("Target.detachFromTarget", { sessionId: this.sessionId }, { timeoutMs: 5_000 })
    } catch {
      // the target may already be gone
    }
  }
}
