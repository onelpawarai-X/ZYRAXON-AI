// Copyright (c) 2027 onelpawarai. All rights reserved.

/** MCP server: tools, resources, templates, prompts, logging and server→client requests. */

import { JsonRpcConnection, JsonRpcError, JsonRpcErrorCodes, type Transport } from "./jsonrpc.ts"
import {
  LATEST_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  toToolResult,
  type CallToolResult,
  type ElicitationRequest,
  type ElicitationResult,
  type GetPromptResult,
  type Implementation,
  type InitializeParams,
  type InitializeResult,
  type McpTool,
  type Prompt,
  type PromptMessage,
  type ReadResourceResult,
  type Resource,
  type ResourceTemplate,
  type SamplingRequest,
  type SamplingResult,
  type ServerCapabilities,
} from "./protocol.ts"

export interface ToolConfig {
  title?: string
  description?: string
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  annotations?: McpTool["annotations"]
}

export interface ResourceConfig {
  name?: string
  description?: string
  mimeType?: string
}

export interface PromptConfig {
  title?: string
  description?: string
  arguments?: Prompt["arguments"]
}

export interface ServerOptions {
  name: string
  version: string
  title?: string
  instructions?: string
  capabilities?: ServerCapabilities
  defaultTimeoutMs?: number
}

export interface RequestContext {
  requestId: string | number
  signal?: AbortSignal
  sessionId?: string
}

type ToolHandler = (input: Record<string, unknown>, context: RequestContext) => unknown | Promise<unknown>
type ResourceHandler = (uri: URL, context: RequestContext) => ReadResourceResult | Promise<ReadResourceResult>
type PromptHandler = (args: Record<string, string>, context: RequestContext) => GetPromptResult | Promise<GetPromptResult>

interface RegisteredResource {
  resource: Resource
  handler: ResourceHandler
}

interface RegisteredTemplate {
  template: ResourceTemplate
  matcher: RegExp
  handler: (uri: URL, params: Record<string, string>) => ReadResourceResult | Promise<ReadResourceResult>
}

const PAGE_SIZE = 50

export class McpServer {
  private connection: JsonRpcConnection | undefined
  private readonly tools = new Map<string, { tool: McpTool; handler: ToolHandler }>()
  private readonly resources = new Map<string, RegisteredResource>()
  private readonly templates: RegisteredTemplate[] = []
  private readonly prompts = new Map<string, { prompt: Prompt; handler: PromptHandler }>()
  private initialized = false
  private clientCapabilities: Record<string, unknown> = {}
  private logLevel = "info"
  private sessionId: string | undefined
  readonly instructions?: string

  constructor(private readonly options: ServerOptions) {
    this.instructions = options.instructions
  }

  get serverInfo(): Implementation {
    return this.options.title
      ? { name: this.options.name, version: this.options.version, title: this.options.title }
      : { name: this.options.name, version: this.options.version }
  }

  get isInitialized(): boolean {
    return this.initialized
  }

  get clientSupportsSampling(): boolean {
    return Boolean(this.clientCapabilities.sampling)
  }

  tool(name: string, config: ToolConfig, handler: ToolHandler): this {
    this.tools.set(name, {
      tool: {
        name,
        title: config.title,
        description: config.description,
        inputSchema: config.inputSchema ?? { type: "object", properties: {} },
        outputSchema: config.outputSchema,
        annotations: config.annotations,
      },
      handler,
    })
    return this
  }

  resource(uri: string, config: ResourceConfig, handler: ResourceHandler): this {
    this.resources.set(uri, {
      resource: {
        uri,
        name: config.name ?? uri,
        description: config.description,
        mimeType: config.mimeType,
      },
      handler,
    })
    return this
  }

  resourceTemplate(
    uriTemplate: string,
    config: ResourceConfig,
    handler: (uri: URL, params: Record<string, string>) => ReadResourceResult | Promise<ReadResourceResult>,
  ): this {
    const names: string[] = []
    const pattern = uriTemplate.replace(/\{([^}]+)\}/g, (_match, name: string) => {
      names.push(name)
      return "([^/]+)"
    })
    this.templates.push({
      template: { uriTemplate, name: config.name ?? uriTemplate, description: config.description, mimeType: config.mimeType },
      matcher: new RegExp(`^${pattern}$`),
      handler: (uri, params) => handler(uri, params),
    })
    this.uriTemplateNames.set(uriTemplate, names)
    return this
  }

  private readonly uriTemplateNames = new Map<string, string[]>()

  prompt(name: string, config: PromptConfig, handler: PromptHandler): this {
    this.prompts.set(name, {
      prompt: { name, title: config.title, description: config.description, arguments: config.arguments },
      handler,
    })
    return this
  }

  private capabilities(): ServerCapabilities {
    const capabilities: ServerCapabilities = { ...this.options.capabilities }
    if (this.tools.size > 0 && !capabilities.tools) capabilities.tools = { listChanged: false }
    if ((this.resources.size > 0 || this.templates.length > 0) && !capabilities.resources)
      capabilities.resources = { subscribe: false, listChanged: false }
    if (this.prompts.size > 0 && !capabilities.prompts) capabilities.prompts = { listChanged: false }
    capabilities.logging ??= {}
    return capabilities
  }

  async connect(transport: Transport, options: { sessionId?: string } = {}): Promise<JsonRpcConnection> {
    const connection = new JsonRpcConnection(transport, { defaultTimeoutMs: this.options.defaultTimeoutMs ?? 60_000 })
    this.connection = connection
    this.sessionId = options.sessionId
    this.registerHandlers(connection)
    await connection.start()
    return connection
  }

  private registerHandlers(connection: JsonRpcConnection): void {
    connection.onRequest("initialize", (params) => {
      const input = (params ?? {}) as InitializeParams
      this.clientCapabilities = (input.capabilities ?? {}) as Record<string, unknown>
      this.initialized = true
      const requested = input.protocolVersion
      const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
        ? requested
        : LATEST_PROTOCOL_VERSION
      const result: InitializeResult = {
        protocolVersion,
        capabilities: this.capabilities(),
        serverInfo: this.serverInfo,
        ...(this.instructions ? { instructions: this.instructions } : {}),
      }
      return result
    })

    connection.onNotification("notifications/initialized", () => {
      this.initialized = true
    })

    connection.onRequest("ping", () => ({}))

    connection.onRequest("tools/list", (params) => {
      const cursor = (params as { cursor?: string } | undefined)?.cursor
      const all = [...this.tools.values()].map((entry) => entry.tool)
      return paginate(all, cursor, "tools")
    })

    connection.onRequest("tools/call", async (params, id) => {
      const input = params as { name?: string; arguments?: Record<string, unknown> }
      if (!input?.name) throw new JsonRpcError(JsonRpcErrorCodes.invalidParams, "tool name is required")
      const entry = this.tools.get(input.name)
      if (!entry) throw new JsonRpcError(JsonRpcErrorCodes.invalidParams, `unknown tool "${input.name}"`)
      const context: RequestContext = { requestId: id, sessionId: this.sessionId }
      try {
        const result = await entry.handler(input.arguments ?? {}, context)
        return toToolResult(result)
      } catch (error) {
        if (error instanceof JsonRpcError) throw error
        const message = error instanceof Error ? error.message : String(error)
        const failure: CallToolResult = { content: [{ type: "text", text: message }], isError: true }
        return failure
      }
    })

    connection.onRequest("resources/list", (params) => {
      const cursor = (params as { cursor?: string } | undefined)?.cursor
      return paginate(
        [...this.resources.values()].map((entry) => entry.resource),
        cursor,
        "resources",
      )
    })

    connection.onRequest("resources/templates/list", (params) => {
      const cursor = (params as { cursor?: string } | undefined)?.cursor
      return paginate(
        this.templates.map((entry) => entry.template),
        cursor,
        "resourceTemplates",
      )
    })

    connection.onRequest("resources/read", async (params, id) => {
      const input = params as { uri?: string }
      if (!input?.uri) throw new JsonRpcError(JsonRpcErrorCodes.invalidParams, "uri is required")
      let uri: URL
      try {
        uri = new URL(input.uri)
      } catch {
        throw new JsonRpcError(JsonRpcErrorCodes.invalidParams, `invalid uri "${input.uri}"`)
      }
      const direct = this.resources.get(input.uri)
      if (direct) return direct.handler(uri, { requestId: id, sessionId: this.sessionId })
      for (const template of this.templates) {
        const match = template.matcher.exec(input.uri)
        if (!match) continue
        const names = this.uriTemplateNames.get(template.template.uriTemplate) ?? []
        const values = Object.fromEntries(names.map((name, index) => [name, decodeURIComponent(match[index + 1] ?? "")]))
        return template.handler(uri, values)
      }
      throw new JsonRpcError(JsonRpcErrorCodes.resourceNotFound, `resource "${input.uri}" not found`)
    })

    connection.onRequest("prompts/list", (params) => {
      const cursor = (params as { cursor?: string } | undefined)?.cursor
      return paginate(
        [...this.prompts.values()].map((entry) => entry.prompt),
        cursor,
        "prompts",
      )
    })

    connection.onRequest("prompts/get", async (params, id) => {
      const input = params as { name?: string; arguments?: Record<string, string> }
      if (!input?.name) throw new JsonRpcError(JsonRpcErrorCodes.invalidParams, "prompt name is required")
      const entry = this.prompts.get(input.name)
      if (!entry) throw new JsonRpcError(JsonRpcErrorCodes.invalidParams, `unknown prompt "${input.name}"`)
      for (const argument of entry.prompt.arguments ?? []) {
        if (argument.required && input.arguments?.[argument.name] === undefined)
          throw new JsonRpcError(JsonRpcErrorCodes.invalidParams, `missing required argument "${argument.name}"`)
      }
      return entry.handler(input.arguments ?? {}, { requestId: id, sessionId: this.sessionId })
    })

    connection.onRequest("logging/setLevel", (params) => {
      const level = (params as { level?: string } | undefined)?.level
      if (!level) throw new JsonRpcError(JsonRpcErrorCodes.invalidParams, "level is required")
      this.logLevel = level
      return {}
    })
  }

  private requireConnection(): JsonRpcConnection {
    if (!this.connection) throw new JsonRpcError(JsonRpcErrorCodes.internalError, "server is not connected")
    return this.connection
  }

  /** Sends a log notification to the connected client. */
  log(level: "debug" | "info" | "warning" | "error", data: unknown, logger = "own-mcp"): void {
    this.requireConnection().notify("notifications/message", { level, data, logger })
  }

  /** Requests an LLM completion from the client (server-initiated sampling). */
  async createMessage(request: SamplingRequest, options: { timeoutMs?: number } = {}): Promise<SamplingResult> {
    return this.requireConnection().request<SamplingResult>("sampling/createMessage", request, options)
  }

  /** Asks the client for structured input (elicitation). */
  async elicit(request: ElicitationRequest, options: { timeoutMs?: number } = {}): Promise<ElicitationResult> {
    return this.requireConnection().request<ElicitationResult>("elicitation/create", request, options)
  }

  /** Sends a progress notification for a long running request. */
  progress(progressToken: string | number, progress: number, total?: number, message?: string): void {
    this.requireConnection().notify("notifications/progress", { progressToken, progress, total, message })
  }

  notifyResourceUpdated(uri: string): void {
    this.requireConnection().notify("notifications/resources/updated", { uri })
  }

  get currentLogLevel(): string {
    return this.logLevel
  }

  async close(): Promise<void> {
    await this.connection?.close()
    this.connection = undefined
  }
}

function paginate<T>(items: T[], cursor: string | undefined, key: string): Record<string, unknown> {
  const start = cursor ? Number.parseInt(cursor, 10) : 0
  if (Number.isNaN(start) || start < 0) throw new JsonRpcError(JsonRpcErrorCodes.invalidParams, `invalid cursor "${cursor}"`)
  const page = items.slice(start, start + PAGE_SIZE)
  const next = start + PAGE_SIZE < items.length ? String(start + PAGE_SIZE) : undefined
  return { [key]: page, ...(next ? { nextCursor: next } : {}) }
}

export function promptMessage(role: PromptMessage["role"], text: string): PromptMessage {
  return { role, content: { type: "text", text } }
}
