// Copyright (c) 2027 onelpawarai. All rights reserved.

/** MCP client: lifecycle, tools/resources/prompts and sampling/elicitation handlers. */

import { JsonRpcConnection, type Transport } from "./jsonrpc.ts"
import {
  LATEST_PROTOCOL_VERSION,
  type CallToolResult,
  type ClientCapabilities,
  type ElicitationRequest,
  type ElicitationResult,
  type GetPromptResult,
  type InitializeResult,
  type McpTool,
  type Prompt,
  type ReadResourceResult,
  type Resource,
  type ResourceTemplate,
  type SamplingRequest,
  type SamplingResult,
} from "./protocol.ts"

export interface ClientOptions {
  name: string
  version: string
  capabilities?: ClientCapabilities
  defaultTimeoutMs?: number
  onSampling?: (request: SamplingRequest) => SamplingResult | Promise<SamplingResult>
  onElicitation?: (request: ElicitationRequest) => ElicitationResult | Promise<ElicitationResult>
  onLogging?: (level: string, data: unknown, logger?: string) => void
  onResourceUpdated?: (uri: string) => void
  onProgress?: (progress: { progressToken: string | number; progress: number; total?: number; message?: string }) => void
}

export interface ListToolsResult {
  tools: McpTool[]
  nextCursor?: string
}

export class McpClient {
  private connection: JsonRpcConnection | undefined
  private serverInfo: InitializeResult["serverInfo"] | undefined
  private serverCapabilities: InitializeResult["capabilities"] = {}
  private protocolVersion: string | undefined

  constructor(private readonly options: ClientOptions) {}

  get info(): { name: string; version: string } {
    return { name: this.options.name, version: this.options.version }
  }

  get server(): InitializeResult["serverInfo"] | undefined {
    return this.serverInfo
  }

  get capabilities(): InitializeResult["capabilities"] {
    return this.serverCapabilities
  }

  get negotiatedVersion(): string | undefined {
    return this.protocolVersion
  }

  async connect(transport: Transport): Promise<InitializeResult> {
    const connection = new JsonRpcConnection(transport, { defaultTimeoutMs: this.options.defaultTimeoutMs ?? 60_000 })
    this.connection = connection
    this.registerClientHandlers(connection)
    await connection.start()
    const result = await connection.request<InitializeResult>("initialize", {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: this.options.capabilities ?? { sampling: {}, elicitation: {} },
      clientInfo: { name: this.options.name, version: this.options.version },
    })
    this.serverInfo = result.serverInfo
    this.serverCapabilities = result.capabilities
    this.protocolVersion = result.protocolVersion
    connection.notify("notifications/initialized")
    return result
  }

  private registerClientHandlers(connection: JsonRpcConnection): void {
    connection.onRequest("sampling/createMessage", async (params) => {
      if (!this.options.onSampling) throw new Error("sampling is not supported by this client")
      return this.options.onSampling(params as SamplingRequest)
    })
    connection.onRequest("elicitation/create", async (params) => {
      if (!this.options.onElicitation) throw new Error("elicitation is not supported by this client")
      return this.options.onElicitation(params as ElicitationRequest)
    })
    connection.onRequest("roots/list", () => ({ roots: [] }))
    connection.onNotification("notifications/message", (params) => {
      const input = params as { level?: string; data?: unknown; logger?: string }
      this.options.onLogging?.(input.level ?? "info", input.data, input.logger)
    })
    connection.onNotification("notifications/resources/updated", (params) => {
      this.options.onResourceUpdated?.((params as { uri: string }).uri)
    })
    connection.onNotification("notifications/progress", (params) => {
      this.options.onProgress?.(params as { progressToken: string | number; progress: number; total?: number; message?: string })
    })
  }

  private requireConnection(): JsonRpcConnection {
    if (!this.connection) throw new Error("client is not connected")
    return this.connection
  }

  ping(options: { timeoutMs?: number } = {}): Promise<unknown> {
    return this.requireConnection().request("ping", undefined, options)
  }

  listTools(options: { cursor?: string; timeoutMs?: number } = {}): Promise<ListToolsResult> {
    return this.requireConnection().request("tools/list", options.cursor ? { cursor: options.cursor } : undefined, options)
  }

  /** Lists every tool, following pagination cursors. */
  async listAllTools(options: { timeoutMs?: number } = {}): Promise<McpTool[]> {
    const tools: McpTool[] = []
    let cursor: string | undefined
    do {
      const page = await this.listTools({ ...options, cursor })
      tools.push(...page.tools)
      cursor = page.nextCursor
    } while (cursor)
    return tools
  }

  callTool(name: string, args: Record<string, unknown> = {}, options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<CallToolResult> {
    return this.requireConnection().request("tools/call", { name, arguments: args }, options)
  }

  listResources(options: { cursor?: string; timeoutMs?: number } = {}): Promise<{ resources: Resource[]; nextCursor?: string }> {
    return this.requireConnection().request("resources/list", options.cursor ? { cursor: options.cursor } : undefined, options)
  }

  listResourceTemplates(options: { cursor?: string; timeoutMs?: number } = {}): Promise<{ resourceTemplates: ResourceTemplate[]; nextCursor?: string }> {
    return this.requireConnection().request(
      "resources/templates/list",
      options.cursor ? { cursor: options.cursor } : undefined,
      { timeoutMs: options.timeoutMs },
    )
  }

  readResource(uri: string, options: { timeoutMs?: number } = {}): Promise<ReadResourceResult> {
    return this.requireConnection().request("resources/read", { uri }, options)
  }

  listPrompts(options: { cursor?: string; timeoutMs?: number } = {}): Promise<{ prompts: Prompt[]; nextCursor?: string }> {
    return this.requireConnection().request("prompts/list", options.cursor ? { cursor: options.cursor } : undefined, {
      timeoutMs: options.timeoutMs,
    })
  }

  getPrompt(name: string, args: Record<string, string> = {}, options: { timeoutMs?: number } = {}): Promise<GetPromptResult> {
    return this.requireConnection().request("prompts/get", { name, arguments: args }, options)
  }

  setLogLevel(level: "debug" | "info" | "warning" | "error", options: { timeoutMs?: number } = {}): Promise<unknown> {
    return this.requireConnection().request("logging/setLevel", { level }, options)
  }

  async close(): Promise<void> {
    await this.connection?.close()
    this.connection = undefined
  }
}
