// Copyright (c) 2026 onelpawarai. All rights reserved.

/** OpenAI wire types, request mapping and SSE stream parsing. */

import type { JSONSchema, LanguageModelTool, ModelMessage, ToolChoice } from "@zyraxon-ai/own-ai"

export type OpenAIChatRole = "system" | "developer" | "user" | "assistant" | "tool"

export interface OpenAIChatMessage {
  role: OpenAIChatRole
  content: string | OpenAIContentPart[] | null
  name?: string
  tool_call_id?: string
  tool_calls?: OpenAIToolCall[]
  reasoning_content?: string
}

export type OpenAIContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } }
  | { type: "input_audio"; input_audio: { data: string; format: string } }

export interface OpenAIToolCall {
  id: string
  type: "function"
  function: { name: string; arguments: string }
}

export interface OpenAITool {
  type: "function"
  function: { name: string; description?: string; parameters: JSONSchema; strict?: boolean }
}

export interface OpenAIChatRequest {
  model: string
  messages: OpenAIChatMessage[]
  tools?: OpenAITool[]
  tool_choice?: "auto" | "none" | "required" | { type: "function"; function: { name: string } }
  temperature?: number
  top_p?: number
  max_tokens?: number
  max_completion_tokens?: number
  stop?: string[]
  seed?: number
  presence_penalty?: number
  frequency_penalty?: number
  response_format?: { type: "text" } | { type: "json_object" } | { type: "json_schema"; json_schema: { name: string; schema: JSONSchema; strict?: boolean; description?: string } }
  stream?: boolean
  stream_options?: { include_usage?: boolean }
  user?: string
  [key: string]: unknown
}

export interface OpenAIUsage {
  /** OpenRouter/Venice report per-request cost in credits/USD here. */
  cost?: number
  [key: string]: unknown
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
  prompt_tokens_details?: { cached_tokens?: number }
  completion_tokens_details?: { reasoning_tokens?: number }
}

export interface OpenAIChatChoice {
  index: number
  message?: {
    role: "assistant"
    content: string | null
    tool_calls?: OpenAIToolCall[]
    reasoning_content?: string | null
    refusal?: string | null
  }
  delta?: {
    role?: "assistant"
    content?: string | null
    tool_calls?: Array<{ index: number; id?: string; type?: "function"; function?: { name?: string; arguments?: string } }>
    reasoning_content?: string | null
  }
  finish_reason?: string | null
}

export interface OpenAIChatResponse {
  id: string
  object: string
  created: number
  model: string
  choices: OpenAIChatChoice[]
  usage?: OpenAIUsage
  system_fingerprint?: string
}

export interface OpenAIStreamChunk {
  id: string
  object: string
  created: number
  model: string
  choices: OpenAIChatChoice[]
  usage?: OpenAIUsage | null
}

function imageUrl(part: { image: Uint8Array | string; mediaType?: string }): string {
  if (typeof part.image === "string") {
    return part.image.startsWith("data:") || part.image.startsWith("http") ? part.image : `data:${part.mediaType ?? "image/png"};base64,${part.image}`
  }
  return `data:${part.mediaType ?? "image/png"};base64,${Buffer.from(part.image).toString("base64")}`
}

export function toOpenAIMessages(messages: ModelMessage[]): OpenAIChatMessage[] {
  const output: OpenAIChatMessage[] = []
  for (const message of messages) {
    if (message.role === "system") {
      output.push({ role: "system", content: message.content })
      continue
    }
    if (message.role === "user") {
      if (typeof message.content === "string") output.push({ role: "user", content: message.content })
      else
        output.push({
          role: "user",
          content: message.content.map((part): OpenAIContentPart => {
            if (part.type === "text") return { type: "text", text: part.text }
            if (part.type === "image") return { type: "image_url", image_url: { url: imageUrl(part) } }
            return { type: "text", text: `[file ${part.filename ?? "attachment"}]` }
          }),
        })
      continue
    }
    if (message.role === "assistant") {
      if (typeof message.content === "string") {
        output.push({ role: "assistant", content: message.content })
        continue
      }
      const text = message.content
        .filter((part) => part.type === "text")
        .map((part) => (part as { text: string }).text)
        .join("")
      const reasoning = message.content
        .filter((part) => part.type === "reasoning")
        .map((part) => (part as { text: string }).text)
        .join("")
      const toolCalls = message.content
        .filter((part) => part.type === "tool-call")
        .map((part) => {
          const call = part as { toolCallId: string; toolName: string; input: unknown }
          return {
            id: call.toolCallId,
            type: "function" as const,
            function: { name: call.toolName, arguments: JSON.stringify(call.input ?? {}) },
          }
        })
      output.push({
        role: "assistant",
        content: text.length > 0 ? text : null,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        ...(reasoning ? { reasoning_content: reasoning } : {}),
      })
      continue
    }
    for (const part of message.content) {
      output.push({
        role: "tool",
        tool_call_id: part.toolCallId,
        content: typeof part.output === "string" ? part.output : JSON.stringify(part.output ?? null),
      })
    }
  }
  return output
}

export function toOpenAITools(tools: LanguageModelTool[] | undefined): OpenAITool[] | undefined {
  if (!tools || tools.length === 0) return undefined
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
      ...(tool.providerOptions?.strict === true ? { strict: true } : {}),
    },
  }))
}

export function toOpenAIToolChoice(choice: ToolChoice | undefined): OpenAIChatRequest["tool_choice"] {
  if (!choice) return undefined
  switch (choice.type) {
    case "auto":
      return "auto"
    case "none":
      return "none"
    case "required":
      return "required"
    case "tool":
      return { type: "function", function: { name: choice.toolName } }
  }
}

export function toOpenAIResponseFormat(format: {
  type: "text" | "json"
  schema?: JSONSchema
  name?: string
  description?: string
}): OpenAIChatRequest["response_format"] {
  if (format.type === "text") return { type: "text" }
  if (format.schema)
    return {
      type: "json_schema",
      json_schema: { name: format.name ?? "response", schema: format.schema, strict: true, description: format.description },
    }
  return { type: "json_object" }
}

export function mapFinishReason(reason: string | null | undefined): "stop" | "length" | "content-filter" | "tool-calls" | "error" | "other" | "unknown" {
  switch (reason) {
    case "stop":
      return "stop"
    case "length":
      return "length"
    case "content_filter":
      return "content-filter"
    case "tool_calls":
    case "function_call":
      return "tool-calls"
    case null:
    case undefined:
      return "unknown"
    default:
      return "other"
  }
}

export function mapUsage(usage: OpenAIUsage | null | undefined): {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  reasoningTokens?: number
  cachedInputTokens?: number
} {
  if (!usage) return {}
  return {
    inputTokens: usage.prompt_tokens,
    outputTokens: usage.completion_tokens,
    totalTokens: usage.total_tokens,
    reasoningTokens: usage.completion_tokens_details?.reasoning_tokens,
    cachedInputTokens: usage.prompt_tokens_details?.cached_tokens,
  }
}

/** Accumulates streamed tool-call argument fragments per index. */
export class ToolCallAccumulator {
  private readonly calls = new Map<number, { id: string; name: string; arguments: string }>()

  push(delta: NonNullable<OpenAIChatChoice["delta"]>["tool_calls"]): Array<{ index: number; id: string; name: string; arguments: string }> {
    const updated: Array<{ index: number; id: string; name: string; arguments: string }> = []
    for (const fragment of delta ?? []) {
      const current = this.calls.get(fragment.index) ?? { id: fragment.id ?? "", name: fragment.function?.name ?? "", arguments: "" }
      if (fragment.id) current.id = fragment.id
      if (fragment.function?.name) current.name = fragment.function.name
      if (fragment.function?.arguments) current.arguments += fragment.function.arguments
      this.calls.set(fragment.index, current)
      updated.push({ index: fragment.index, ...current })
    }
    return updated
  }

  finish(): Array<{ id: string; name: string; arguments: string }> {
    return [...this.calls.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, call]) => call)
  }
}

/** Parses a tool-call argument string, tolerating partial/invalid JSON. */
export function parseToolArguments(raw: string): unknown {
  if (!raw.trim()) return {}
  try {
    return JSON.parse(raw)
  } catch {
    return { __raw: raw }
  }
}
