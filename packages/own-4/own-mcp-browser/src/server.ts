// Copyright (c) 2026 onelpawarai. All rights reserved.

import { BrowserError, Metrics, type MetricsSnapshot } from "@zyraxon-ai/own-browser-core"
import { ErrorCodes, failure, isNotification, isRequest, notification, parseMessage, success, type JsonRpcId, type JsonRpcMessage, type JsonRpcResponse } from "./jsonrpc"
import { describeTool, errorResult, PROTOCOL_VERSION, SUPPORTED_PROTOCOL_VERSIONS, text, type CallToolResult, type InitializeResult, type ToolDefinition, type ToolDescriptor } from "./protocol"
import { assertValid } from "./schema"
import type { ServerTransport } from "./transport"

export interface McpServerOptions {
  name?: string
  version?: string
  title?: string
  instructions?: string
  metrics?: Metrics
  /** Hard cap on a single tool result payload. */
  maxResultChars?: number
  allowedTools?: string[]
  /** Removes every mutating tool from the surface and rejects direct calls. */
  readOnly?: boolean
}

export interface McpServerState {
  initialized: boolean
  clientInfo?: Record<string, unknown>
  protocolVersion: string
  calls: number
  errors: number
}

interface ActiveCall {
  controller: AbortController
}

/**
 * MCP server core: JSON-RPC 2.0 lifecycle, tool registry, argument validation,
 * cancellation, logging notifications and metrics. Transport agnostic so the
 * same server runs over stdio, in-memory (tests) or an embedded socket.
 */
export class McpServer {
  readonly metrics: Metrics
  readonly name: string
  readonly version: string
  readonly title: string
  readonly instructions?: string
  readonly state: McpServerState = { initialized: false, protocolVersion: PROTOCOL_VERSION, calls: 0, errors: 0 }
  #tools = new Map<string, ToolDefinition>()
  #transport?: ServerTransport
  #allowedTools?: Set<string>
  #active = new Map<JsonRpcId, ActiveCall>()
  #queue: Promise<unknown> = Promise.resolve()
  #maxResultChars: number
  readonly readOnly: boolean

  constructor(options: McpServerOptions = {}) {
    this.name = options.name ?? "zyraxon-browser"
    this.version = options.version ?? "1.0.0"
    this.title = options.title ?? "ZYRAXON Own Browser"
    this.instructions = options.instructions
    this.metrics = options.metrics ?? new Metrics()
    this.#maxResultChars = options.maxResultChars ?? 400_000
    this.readOnly = options.readOnly ?? false
    if (options.allowedTools) this.#allowedTools = new Set(options.allowedTools)
  }

  registerTool(tool: ToolDefinition): this {
    if (this.#tools.has(tool.name)) throw new Error(`tool ${tool.name} already registered`)
    this.#tools.set(tool.name, tool)
    return this
  }

  registerTools(tools: ToolDefinition[]): this {
    for (const tool of tools) this.registerTool(tool)
    return this
  }

  hasTool(name: string): boolean {
    return this.#tools.has(name)
  }

  tools(): ToolDefinition[] {
    return [...this.#tools.values()].filter((tool) => this.#isAllowed(tool.name) && !(this.readOnly && tool.mutating))
  }

  descriptors(): ToolDescriptor[] {
    return this.tools().map(describeTool)
  }

  connect(transport: ServerTransport): void {
    this.#transport = transport
    transport.onMessage((raw) => {
      void this.#handleRaw(raw)
    })
    transport.onClose(() => {
      this.metrics.increment("mcp.transport.closed")
    })
  }

  notify(method: string, params?: Record<string, unknown>): void {
    this.#transport?.send(notification(method, params))
  }

  log(level: "debug" | "info" | "warning" | "error", message: string, data?: Record<string, unknown>): void {
    this.notify("notifications/message", { level, logger: this.name, data: { message, ...(data ?? {}) } })
    this.metrics.increment("mcp.log", 1, { level })
  }

  snapshot(): { state: McpServerState; metrics: MetricsSnapshot } {
    return { state: { ...this.state }, metrics: this.metrics.snapshot() }
  }

  async close(): Promise<void> {
    for (const [, call] of this.#active) call.controller.abort()
    this.#active.clear()
    this.#transport?.close()
  }

  /** Handles one raw JSON-RPC frame. Returns the response, if any. */
  async handle(raw: string): Promise<JsonRpcResponse | null> {
    let message: JsonRpcMessage
    try {
      message = parseMessage(raw)
    } catch (error) {
      this.metrics.increment("mcp.parse_error")
      return failure(null, (error as { code?: number }).code ?? ErrorCodes.ParseError, (error as Error).message)
    }
    if (isNotification(message)) {
      this.#handleNotification(message)
      return null
    }
    if (!isRequest(message)) return null
    return this.#handleRequest(message)
  }

  async #handleRaw(raw: string): Promise<void> {
    const response = await this.handle(raw)
    if (response) this.#transport?.send(response)
  }

  #handleNotification(message: { method: string; params?: Record<string, unknown> }): void {
    if (message.method === "notifications/initialized") {
      this.state.initialized = true
      this.metrics.increment("mcp.initialized")
      return
    }
    if (message.method === "notifications/cancelled") {
      const requestId = message.params?.requestId as JsonRpcId | undefined
      if (requestId !== undefined) {
        this.#active.get(requestId)?.controller.abort()
        this.#active.delete(requestId)
        this.metrics.increment("mcp.cancelled")
      }
      return
    }
    if (message.method === "notifications/roots/list_changed") return
    this.metrics.increment("mcp.unknown_notification", 1, { method: message.method })
  }

  async #handleRequest(request: { id: JsonRpcId; method: string; params?: Record<string, unknown> }): Promise<JsonRpcResponse> {
    this.metrics.increment("mcp.request", 1, { method: request.method })
    try {
      switch (request.method) {
        case "initialize":
          return success(request.id, this.#initialize(request.params))
        case "ping":
          return success(request.id, {})
        case "tools/list":
          return success(request.id, { tools: this.descriptors() })
        case "tools/call":
          return success(request.id, await this.#callTool(request.id, request.params))
        case "resources/list":
          return success(request.id, { resources: [] })
        case "resources/read":
          return failure(request.id, ErrorCodes.InvalidParams, "no resources are exposed")
        case "prompts/list":
          return success(request.id, { prompts: [] })
        case "logging/setLevel":
          return success(request.id, {})
        default:
          return failure(request.id, ErrorCodes.MethodNotFound, `unknown method ${request.method}`)
      }
    } catch (error) {
      this.state.errors += 1
      this.metrics.increment("mcp.error", 1, { method: request.method })
      const code = (error as { name?: string }).name === "InvalidParams" ? ErrorCodes.InvalidParams : ErrorCodes.InternalError
      return failure(request.id, code, error instanceof Error ? error.message : String(error))
    }
  }

  #initialize(params: Record<string, unknown> | undefined): InitializeResult {
    const requested = typeof params?.protocolVersion === "string" ? params.protocolVersion : PROTOCOL_VERSION
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSION
    this.state.protocolVersion = protocolVersion
    this.state.clientInfo = (params?.clientInfo as Record<string, unknown> | undefined) ?? undefined
    this.state.initialized = true
    return {
      protocolVersion,
      capabilities: {
        tools: { listChanged: false },
        logging: {},
        resources: { subscribe: false, listChanged: false },
      },
      serverInfo: { name: this.name, version: this.version, title: this.title },
      ...(this.instructions ? { instructions: this.instructions } : {}),
    }
  }

  async #callTool(requestId: JsonRpcId, params: Record<string, unknown> | undefined): Promise<CallToolResult> {
    const name = typeof params?.name === "string" ? params.name : ""
    const tool = this.#tools.get(name)
    if (tool && this.readOnly && tool.mutating) {
      this.state.errors += 1
      return errorResult(`tool ${name} is disabled in read-only mode`)
    }
    if (!tool || !this.#isAllowed(name)) {
      this.state.errors += 1
      this.metrics.increment("mcp.tool.unknown", 1, { tool: name })
      return errorResult(`unknown tool: ${name}`)
    }
    const args = (params?.arguments as Record<string, unknown> | undefined) ?? {}
    try {
      assertValid(tool.inputSchema, args)
    } catch (error) {
      this.state.errors += 1
      this.metrics.increment("mcp.tool.invalid_args", 1, { tool: name })
      return errorResult((error as Error).message)
    }
    const controller = new AbortController()
    this.#active.set(requestId, { controller })
    this.state.calls += 1
    const started = performance.now()
    try {
      const result = await this.#enqueue(async () =>
        Promise.resolve(
          tool.handler(args, {
            signal: controller.signal,
            requestId,
            log: (level, message) => this.log(level, message, { tool: name }),
          }),
        ),
      )
      this.metrics.observe("mcp.tool.ms", performance.now() - started, { tool: name })
      this.metrics.increment("mcp.tool.ok", 1, { tool: name })
      return this.#cap(result)
    } catch (error) {
      this.state.errors += 1
      this.metrics.increment("mcp.tool.error", 1, { tool: name })
      const details = error instanceof BrowserError ? { code: error.code, ...error.details } : undefined
      return errorResult(error instanceof Error ? error.message : String(error), details)
    } finally {
      this.#active.delete(requestId)
    }
  }

  #cap(result: CallToolResult): CallToolResult {
    let total = 0
    const content = result.content.map((block) => {
      if (block.type !== "text") return block
      total += block.text.length
      if (total <= this.#maxResultChars) return block
      const overflow = total - this.#maxResultChars
      return text(`${block.text.slice(0, Math.max(0, block.text.length - overflow))}\n[truncated ${overflow} characters]`)
    })
    return { ...result, content }
  }

  #isAllowed(name: string): boolean {
    return this.#allowedTools === undefined || this.#allowedTools.has(name)
  }

  /** Serialises tool execution: browser state is inherently sequential. */
  #enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(task, task)
    this.#queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }
}
