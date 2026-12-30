// Copyright (c) 2026 onelpawarai. All rights reserved.

import { BrowserError, Emitter, Metrics, poll, type CdpSession } from "@zyraxon-ai/own-browser-core"

export interface NetworkResponseInfo {
  status: number
  statusText: string
  headers: Record<string, string>
  mimeType: string
  remoteIPAddress?: string
  remotePort?: number
  fromDiskCache?: boolean
  fromServiceWorker?: boolean
  timing?: Record<string, number>
}

export interface NetworkRequestRecord {
  requestId: string
  url: string
  method: string
  resourceType: string
  headers: Record<string, string>
  postData?: string
  frameId?: string
  startedAt: number
  wallTime?: number
  response?: NetworkResponseInfo
  encodedBytes: number
  decodedBytes: number
  finished: boolean
  failed?: string
  blockedReason?: string
  durationMs?: number
  redirects: string[]
  bodyBase64?: string
}

export type RouteHandler = (route: Route) => Promise<void> | void

export type AbortReason = "failed" | "aborted" | "timedout" | "accessdenied" | "connectionrefused" | "connectionreset" | "namenotresolved" | "blockedbyclient"

const ABORT_REASONS: Record<AbortReason, string> = {
  failed: "Failed",
  aborted: "Aborted",
  timedout: "TimedOut",
  accessdenied: "AccessDenied",
  connectionrefused: "ConnectionRefused",
  connectionreset: "ConnectionReset",
  namenotresolved: "NameNotResolved",
  blockedbyclient: "BlockedByClient",
}

export interface FulfillOptions {
  status?: number
  headers?: Record<string, string>
  body?: string | Uint8Array
  contentType?: string
}

type NetworkEvents = {
  request: [NetworkRequestRecord]
  response: [NetworkRequestRecord]
  finished: [NetworkRequestRecord]
  failed: [NetworkRequestRecord]
  websocket: [{ url: string; direction: "sent" | "received"; payload: string; opcode: number }]
}

/** One intercepted request; every terminal method is idempotent. */
export class Route {
  #session: CdpSession
  #requestId: string
  #settled = false
  readonly request: { url: string; method: string; headers: Record<string, string>; postData?: string; resourceType: string }
  readonly frameId?: string

  constructor(session: CdpSession, params: Record<string, unknown>) {
    this.#session = session
    this.#requestId = String(params.requestId)
    const request = (params.request ?? {}) as Record<string, unknown>
    this.request = {
      url: String(request.url ?? ""),
      method: String(request.method ?? "GET"),
      headers: (request.headers as Record<string, string>) ?? {},
      postData: typeof request.postData === "string" ? request.postData : undefined,
      resourceType: String(params.resourceType ?? "Other"),
    }
    this.frameId = typeof params.frameId === "string" ? params.frameId : undefined
  }

  get settled(): boolean {
    return this.#settled
  }

  async continue(overrides: { url?: string; method?: string; headers?: Record<string, string>; postData?: string } = {}): Promise<void> {
    if (this.#settled) return
    this.#settled = true
    const params: Record<string, unknown> = { requestId: this.#requestId }
    if (overrides.url) params.url = overrides.url
    if (overrides.method) params.method = overrides.method
    if (overrides.headers) params.headers = overrides.headers
    if (overrides.postData) params.postData = Buffer.from(overrides.postData).toString("base64")
    await this.#session.send("Fetch.continueRequest", params)
  }

  async fulfill(options: FulfillOptions = {}): Promise<void> {
    if (this.#settled) return
    this.#settled = true
    const headers = { ...(options.headers ?? {}) }
    if (options.contentType) headers["content-type"] = options.contentType
    const body = options.body === undefined ? Buffer.alloc(0) : typeof options.body === "string" ? Buffer.from(options.body, "utf8") : Buffer.from(options.body)
    await this.#session.send("Fetch.fulfillRequest", {
      requestId: this.#requestId,
      responseCode: options.status ?? 200,
      responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
      body: body.toString("base64"),
    })
  }

  async abort(reason: AbortReason = "failed"): Promise<void> {
    if (this.#settled) return
    this.#settled = true
    await this.#session.send("Fetch.failRequest", { requestId: this.#requestId, errorReason: ABORT_REASONS[reason] })
  }
}

/**
 * Captures every request/response of a page, including redirect chains,
 * WebSocket frames, response bodies (lazily) and Fetch-based interception.
 */
export class NetworkManager {
  readonly #session: CdpSession
  readonly metrics: Metrics
  readonly events = new Emitter<NetworkEvents>()
  #records = new Map<string, NetworkRequestRecord>()
  #order: string[] = []
  #routes: Array<{ test: (url: string) => boolean; handler: RouteHandler }> = []
  #intercepting = false
  #maxRecords: number

  constructor(session: CdpSession, options: { metrics?: Metrics; maxRecords?: number } = {}) {
    this.#session = session
    this.metrics = options.metrics ?? new Metrics()
    this.#maxRecords = options.maxRecords ?? 2_000
    this.#bind()
  }

  get intercepting(): boolean {
    return this.#intercepting
  }

  async enable(): Promise<void> {
    await this.#session.send("Network.enable", { maxTotalBufferSize: 100 * 1024 * 1024, maxResourceBufferSize: 10 * 1024 * 1024 })
  }

  records(): NetworkRequestRecord[] {
    return this.#order.map((id) => this.#records.get(id)).filter((record): record is NetworkRequestRecord => Boolean(record))
  }

  find(predicate: (record: NetworkRequestRecord) => boolean): NetworkRequestRecord | undefined {
    return this.records().find(predicate)
  }

  clear(): void {
    this.#records.clear()
    this.#order = []
  }

  async body(record: NetworkRequestRecord): Promise<Uint8Array> {
    if (record.bodyBase64) return Buffer.from(record.bodyBase64, "base64")
    const result = await this.#session.send<{ body: string; base64Encoded: boolean }>("Network.getResponseBody", { requestId: record.requestId })
    const bytes = result.base64Encoded ? Buffer.from(result.body, "base64") : Buffer.from(result.body, "utf8")
    record.bodyBase64 = bytes.toString("base64")
    return bytes
  }

  /** Waits for a response whose URL or predicate matches. */
  async waitForResponse(
    matcher: string | RegExp | ((record: NetworkRequestRecord) => boolean),
    options: { timeoutMs?: number; status?: number } = {},
  ): Promise<NetworkRequestRecord> {
    const predicate = (record: NetworkRequestRecord): boolean => {
      if (!record.response) return false
      if (options.status !== undefined && record.response.status !== options.status) return false
      if (typeof matcher === "string") return record.url.includes(matcher)
      if (matcher instanceof RegExp) return matcher.test(record.url)
      return matcher(record)
    }
    const existing = this.find(predicate)
    if (existing) return existing
    return poll(() => this.find(predicate), { timeoutMs: options.timeoutMs ?? 30_000, intervalMs: 50, message: `no matching response for ${String(matcher)}` })
  }

  async route(pattern: string | RegExp | ((url: string) => boolean), handler: RouteHandler): Promise<void> {
    const test = typeof pattern === "string" ? (url: string) => url.includes(pattern) || globMatch(pattern, url) : pattern instanceof RegExp ? (url: string) => pattern.test(url) : pattern
    this.#routes.push({ test, handler })
    if (!this.#intercepting) {
      this.#intercepting = true
      await this.#session.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] })
    }
  }

  async unrouteAll(): Promise<void> {
    this.#routes = []
    if (this.#intercepting) {
      this.#intercepting = false
      try {
        await this.#session.send("Fetch.disable")
      } catch {
        // target may be gone
      }
    }
  }

  #bind(): void {
    const session = this.#session
    session.on("Network.requestWillBeSent", (params) => {
      const request = (params.request ?? {}) as Record<string, unknown>
      const requestId = String(params.requestId)
      const existing = this.#records.get(requestId)
      const redirectResponse = params.redirectResponse as Record<string, unknown> | undefined
      if (existing && redirectResponse) {
        this.#applyResponse(existing, redirectResponse)
        existing.finished = true
        existing.redirects.push(String(request.url ?? ""))
        this.#records.delete(requestId)
        this.#order.splice(this.#order.indexOf(requestId), 1)
      }
      const record: NetworkRequestRecord = {
        requestId,
        url: String(request.url ?? ""),
        method: String(request.method ?? "GET"),
        resourceType: String(params.type ?? "Other"),
        headers: (request.headers as Record<string, string>) ?? {},
        postData: typeof request.postData === "string" ? request.postData : undefined,
        frameId: typeof params.frameId === "string" ? params.frameId : undefined,
        startedAt: typeof params.wallTime === "number" ? params.wallTime * 1000 : Date.now(),
        wallTime: typeof params.wallTime === "number" ? params.wallTime : undefined,
        encodedBytes: 0,
        decodedBytes: 0,
        finished: false,
        redirects: existing?.redirects ?? [],
      }
      this.#records.set(requestId, record)
      this.#order.push(requestId)
      this.#trim()
      this.metrics.increment("network.request", 1, { type: record.resourceType })
      this.events.emit("request", record)
    })

    session.on("Network.responseReceived", (params) => {
      const record = this.#records.get(String(params.requestId))
      if (!record) return
      this.#applyResponse(record, (params.response ?? {}) as Record<string, unknown>)
      this.metrics.increment("network.response", 1, { status: record.response?.status ?? 0 })
      this.events.emit("response", record)
    })

    session.on("Network.loadingFinished", (params) => {
      const record = this.#records.get(String(params.requestId))
      if (!record) return
      record.encodedBytes = Number(params.encodedDataLength ?? 0)
      record.finished = true
      record.durationMs = Date.now() - record.startedAt
      this.metrics.observe("network.duration.ms", record.durationMs)
      this.events.emit("finished", record)
    })

    session.on("Network.loadingFailed", (params) => {
      const record = this.#records.get(String(params.requestId))
      if (!record) return
      record.failed = String(params.errorText ?? "failed")
      record.blockedReason = typeof params.blockedReason === "string" ? params.blockedReason : undefined
      record.finished = true
      this.metrics.increment("network.failed", 1)
      this.events.emit("failed", record)
    })

    session.on("Network.webSocketFrameSent", (params) => {
      const response = (params.response ?? {}) as Record<string, unknown>
      this.events.emit("websocket", {
        url: "",
        direction: "sent",
        payload: String(response.payloadData ?? ""),
        opcode: Number(response.opcode ?? 1),
      })
    })

    session.on("Network.webSocketFrameReceived", (params) => {
      const response = (params.response ?? {}) as Record<string, unknown>
      this.events.emit("websocket", {
        url: "",
        direction: "received",
        payload: String(response.payloadData ?? ""),
        opcode: Number(response.opcode ?? 1),
      })
    })

    session.on("Fetch.requestPaused", (params) => {
      void this.#handlePaused(params)
    })
  }

  async #handlePaused(params: Record<string, unknown>): Promise<void> {
    const route = new Route(this.#session, params)
    const handler = this.#routes.find((entry) => entry.test(route.request.url))
    if (!handler) {
      await route.continue()
      return
    }
    try {
      await handler.handler(route)
    } catch (error) {
      this.metrics.increment("network.route.error", 1)
      if (!route.settled) await route.abort()
      this.events.emit("failed", {
        requestId: route.request.url,
        url: route.request.url,
        method: route.request.method,
        resourceType: route.request.resourceType,
        headers: route.request.headers,
        startedAt: Date.now(),
        encodedBytes: 0,
        decodedBytes: 0,
        finished: true,
        failed: error instanceof Error ? error.message : String(error),
        redirects: [],
      })
    }
  }

  #applyResponse(record: NetworkRequestRecord, response: Record<string, unknown>): void {
    record.response = {
      status: Number(response.status ?? 0),
      statusText: String(response.statusText ?? ""),
      headers: (response.headers as Record<string, string>) ?? {},
      mimeType: String(response.mimeType ?? ""),
      remoteIPAddress: typeof response.remoteIPAddress === "string" ? response.remoteIPAddress : undefined,
      remotePort: typeof response.remotePort === "number" ? response.remotePort : undefined,
      fromDiskCache: response.fromDiskCache === true,
      fromServiceWorker: response.fromServiceWorker === true,
      timing: (response.timing as Record<string, number>) ?? undefined,
    }
  }

  #trim(): void {
    while (this.#order.length > this.#maxRecords) {
      const oldest = this.#order.shift()
      if (oldest) this.#records.delete(oldest)
    }
  }
}

function globMatch(pattern: string, url: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")
  return new RegExp(`^${escaped}$`, "i").test(url)
}

export function assertOkResponse(record: NetworkRequestRecord): void {
  if (!record.response) throw new BrowserError(`no response for ${record.url}`, { code: "navigation", details: { url: record.url } })
  if (record.response.status >= 400) {
    throw new BrowserError(`HTTP ${record.response.status} for ${record.url}`, {
      code: "navigation",
      details: { status: record.response.status, url: record.url },
    })
  }
}
