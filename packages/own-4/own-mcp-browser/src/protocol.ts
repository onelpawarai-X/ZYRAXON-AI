// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { JsonSchema } from "./schema"

export const PROTOCOL_VERSION = "2025-06-18"
export const SUPPORTED_PROTOCOL_VERSIONS = [PROTOCOL_VERSION, "2025-03-26", "2024-11-05"]

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }
  | { type: "resource"; resource: { uri: string; mimeType?: string; text?: string } }

export interface CallToolResult {
  content: ContentBlock[]
  isError?: boolean
  structuredContent?: unknown
}

export interface ToolContext {
  signal: AbortSignal
  requestId: string | number
  log(level: "debug" | "info" | "warning" | "error", message: string): void
}

export interface ToolDefinition {
  name: string
  title: string
  description: string
  inputSchema: JsonSchema
  /** Mutating tools are removed entirely in read-only mode. */
  mutating?: boolean
  handler: (args: Record<string, unknown>, context: ToolContext) => Promise<CallToolResult> | CallToolResult
}

export interface ToolDescriptor {
  name: string
  title: string
  description: string
  inputSchema: JsonSchema
  annotations?: {
    readOnlyHint?: boolean
    destructiveHint?: boolean
    idempotentHint?: boolean
    openWorldHint?: boolean
  }
}

export function describeTool(tool: ToolDefinition): ToolDescriptor {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: {
      readOnlyHint: tool.mutating !== true,
      destructiveHint: tool.mutating === true,
      openWorldHint: true,
    },
  }
}

export interface InitializeResult {
  protocolVersion: string
  capabilities: Record<string, unknown>
  serverInfo: { name: string; version: string; title?: string }
  instructions?: string
}

export function text(value: string): ContentBlock {
  return { type: "text", text: value }
}

export function image(data: Uint8Array, mimeType = "image/png"): ContentBlock {
  return { type: "image", data: Buffer.from(data).toString("base64"), mimeType }
}

export function errorResult(message: string, data?: unknown): CallToolResult {
  return {
    content: [{ type: "text", text: data === undefined ? message : `${message}\n${JSON.stringify(data, null, 2)}` }],
    isError: true,
  }
}
