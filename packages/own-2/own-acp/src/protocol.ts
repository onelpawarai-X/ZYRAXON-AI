// Copyright (c) 2026 onelpawarai. All rights reserved.

/** Agent Client Protocol types (protocol version 1). */

export const ACP_PROTOCOL_VERSION = 1

export interface Implementation {
  name: string
  version: string
  title?: string
}

export interface FileSystemCapability {
  readTextFile?: boolean
  writeTextFile?: boolean
}

export interface ClientCapabilities {
  fs?: FileSystemCapability
  terminal?: boolean
}

export interface AgentCapabilities {
  loadSession?: boolean
  promptCapabilities?: {
    image?: boolean
    audio?: boolean
    embeddedContext?: boolean
  }
  mcpCapabilities?: { http?: boolean; sse?: boolean }
}

export interface InitializeParams {
  protocolVersion: number
  clientCapabilities?: ClientCapabilities
  clientInfo?: Implementation
}

export interface InitializeResult {
  protocolVersion: number
  agentCapabilities: AgentCapabilities
  agentInfo?: Implementation
  authMethods?: Array<{ id: string; name: string; description?: string }>
}

export interface McpServerConfig {
  name: string
  command: string
  args?: string[]
  env?: Array<{ name: string; value: string }>
}

export interface NewSessionParams {
  cwd: string
  mcpServers?: McpServerConfig[]
  meta?: Record<string, unknown>
}

export interface SessionMode {
  id: string
  name: string
  description?: string
}

export interface SessionModel {
  id: string
  name: string
  description?: string
}

export interface NewSessionResult {
  sessionId: string
  modes?: { currentModeId: string; availableModes: SessionMode[] }
  models?: { currentModelId: string; availableModels: SessionModel[] }
}

export interface LoadSessionParams extends NewSessionParams {
  sessionId: string
  cwd: string
}

export type TextContent = { type: "text"; text: string; annotations?: Record<string, unknown> }
export type ImageContent = { type: "image"; data: string; mimeType: string }
export type AudioContent = { type: "audio"; data: string; mimeType: string }
export type ResourceLinkContent = { type: "resource_link"; uri: string; name: string; mimeType?: string }
export type EmbeddedResourceContent = {
  type: "resource"
  resource: { uri: string; mimeType?: string; text?: string; blob?: string }
}
export type ContentBlock = TextContent | ImageContent | AudioContent | ResourceLinkContent | EmbeddedResourceContent

export interface PromptParams {
  sessionId: string
  prompt: ContentBlock[]
}

export type StopReason = "end_turn" | "max_tokens" | "max_turn_requests" | "refusal" | "cancelled"

export interface PromptResult {
  stopReason: StopReason
}

export type ToolKind = "read" | "edit" | "delete" | "move" | "search" | "execute" | "think" | "fetch" | "other"
export type ToolStatus = "pending" | "in_progress" | "completed" | "failed"

export interface ToolCallContent {
  type: "content"
  content: ContentBlock
}

export interface ToolCallLocation {
  path: string
  line?: number
}

export interface ToolCallUpdate {
  sessionUpdate: "tool_call"
  toolCallId: string
  title: string
  kind?: ToolKind
  status?: ToolStatus
  content?: ToolCallContent[]
  locations?: ToolCallLocation[]
  rawInput?: unknown
  rawOutput?: unknown
}

export interface ToolCallStatusUpdate {
  sessionUpdate: "tool_call_update"
  toolCallId: string
  status?: ToolStatus
  title?: string
  content?: ToolCallContent[]
  rawOutput?: unknown
}

export interface PlanEntry {
  content: string
  priority: "high" | "medium" | "low"
  status: "pending" | "in_progress" | "completed"
}

export interface SessionNotification {
  sessionId: string
  update:
    | { sessionUpdate: "user_message_chunk"; content: ContentBlock }
    | { sessionUpdate: "agent_message_chunk"; content: ContentBlock }
    | { sessionUpdate: "agent_thought_chunk"; content: ContentBlock }
    | { sessionUpdate: "plan"; entries: PlanEntry[] }
    | { sessionUpdate: "available_commands_update"; availableCommands: Array<{ name: string; description: string }> }
    | ToolCallUpdate
    | ToolCallStatusUpdate
}

export interface PermissionOption {
  optionId: string
  name: string
  kind: "allow_once" | "allow_always" | "reject_once" | "reject_always"
}

export interface RequestPermissionParams {
  sessionId: string
  toolCall: { toolCallId: string; title: string; kind?: ToolKind; rawInput?: unknown }
  options: PermissionOption[]
}

export type PermissionOutcome =
  | { outcome: "selected"; optionId: string }
  | { outcome: "cancelled" }

export interface RequestPermissionResult {
  outcome: PermissionOutcome
}

export interface ReadTextFileParams {
  sessionId: string
  path: string
  line?: number
  limit?: number
}

export interface ReadTextFileResult {
  content: string
}

export interface WriteTextFileParams {
  sessionId: string
  path: string
  content: string
}

export interface CreateTerminalParams {
  sessionId: string
  command: string
  args?: string[]
  cwd?: string
  env?: Array<{ name: string; value: string }>
  outputByteLimit?: number
}

export interface CreateTerminalResult {
  terminalId: string
}

export interface TerminalOutputResult {
  output: string
  truncated: boolean
  exitStatus?: { exitCode: number; signal?: string | null }
}

export interface CancelNotification {
  sessionId: string
}

export function textBlock(text: string): ContentBlock {
  return { type: "text", text }
}
