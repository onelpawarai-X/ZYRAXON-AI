// Copyright (c) 2027 onelpawarai. All rights reserved.

/** MCP protocol types (2025-06-18) covering tools, resources, prompts and sampling. */

export const LATEST_PROTOCOL_VERSION = "2025-06-18"
export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"] as const

export interface Implementation {
  name: string
  version: string
  title?: string
}

export interface ServerCapabilities {
  tools?: { listChanged?: boolean }
  resources?: { subscribe?: boolean; listChanged?: boolean }
  prompts?: { listChanged?: boolean }
  logging?: Record<string, never>
  completions?: Record<string, never>
}

export interface ClientCapabilities {
  roots?: { listChanged?: boolean }
  sampling?: Record<string, never>
  elicitation?: Record<string, never>
  experimental?: Record<string, unknown>
}

export interface InitializeParams {
  protocolVersion: string
  capabilities: ClientCapabilities
  clientInfo: Implementation
}

export interface InitializeResult {
  protocolVersion: string
  capabilities: ServerCapabilities
  serverInfo: Implementation
  instructions?: string
}

export interface ToolAnnotations {
  title?: string
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
}

export interface McpTool {
  name: string
  title?: string
  description?: string
  inputSchema: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  annotations?: ToolAnnotations
}

export type ContentBlock =
  | { type: "text"; text: string; annotations?: Record<string, unknown> }
  | { type: "image"; data: string; mimeType: string }
  | { type: "audio"; data: string; mimeType: string }
  | { type: "resource"; resource: { uri: string; mimeType?: string; text?: string; blob?: string } }
  | { type: "resource_link"; uri: string; name: string; description?: string; mimeType?: string }

export interface CallToolResult {
  content: ContentBlock[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

export interface Resource {
  uri: string
  name: string
  title?: string
  description?: string
  mimeType?: string
  size?: number
}

export interface ResourceTemplate {
  uriTemplate: string
  name: string
  title?: string
  description?: string
  mimeType?: string
}

export interface ReadResourceResult {
  contents: Array<{ uri: string; mimeType?: string; text?: string; blob?: string }>
}

export interface PromptArgument {
  name: string
  description?: string
  required?: boolean
}

export interface Prompt {
  name: string
  title?: string
  description?: string
  arguments?: PromptArgument[]
}

export interface PromptMessage {
  role: "user" | "assistant"
  content: ContentBlock
}

export interface GetPromptResult {
  description?: string
  messages: PromptMessage[]
}

export interface ListResult<T> {
  [key: string]: unknown
  nextCursor?: string
}

export interface SamplingRequest {
  messages: PromptMessage[]
  maxTokens: number
  systemPrompt?: string
  modelPreferences?: {
    hints?: Array<{ name?: string }>
    costPriority?: number
    speedPriority?: number
    intelligencePriority?: number
  }
  temperature?: number
  stopSequences?: string[]
}

export interface SamplingResult {
  role: "assistant"
  content: ContentBlock
  model: string
  stopReason?: string
}

export interface ElicitationRequest {
  message: string
  requestedSchema: Record<string, unknown>
}

export interface ElicitationResult {
  action: "accept" | "decline" | "cancel"
  content?: Record<string, unknown>
}

export interface LoggingLevel {
  level: "debug" | "info" | "notice" | "warning" | "error" | "critical" | "alert" | "emergency"
}

export function textContent(text: string): ContentBlock {
  return { type: "text", text }
}

export function toToolResult(value: unknown, options: { isError?: boolean } = {}): CallToolResult {
  if (value && typeof value === "object" && Array.isArray((value as CallToolResult).content)) {
    return value as CallToolResult
  }
  if (typeof value === "string") return { content: [{ type: "text", text: value }], ...(options.isError ? { isError: true } : {}) }
  const structured = value && typeof value === "object" ? (value as Record<string, unknown>) : undefined
  return {
    content: [{ type: "text", text: JSON.stringify(value ?? null) }],
    ...(structured ? { structuredContent: structured } : {}),
    ...(options.isError ? { isError: true } : {}),
  }
}
