// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { CallWarning, JSONSchema, JSONValue, LanguageModelCallOptions, Prompt } from "@zyraxon-ai/own-provider"
import { toolResultToText } from "@zyraxon-ai/own-provider-utils"

export interface CohereToolCall {
  id: string
  type: "function"
  function: { name: string; arguments: string }
}

export interface CohereMessage {
  role: "user" | "assistant" | "system" | "tool"
  content?: string
  tool_calls?: CohereToolCall[]
  tool_plan?: string
  tool_call_id?: string
}

export interface CohereRequestBody {
  model: string
  messages: CohereMessage[]
  tools?: Array<{ type: "function"; function: { name: string; description?: string; parameters: JSONSchema } }>
  temperature?: number
  p?: number
  k?: number
  max_tokens?: number
  stop_sequences?: string[]
  seed?: number
  frequency_penalty?: number
  presence_penalty?: number
  response_format?: { type: "json_object"; schema: JSONSchema } | { type: "text" }
  stream?: boolean
  documents?: Array<{ data: Record<string, JSONValue> }>
  [key: string]: unknown
}

export function buildCohereBody(modelId: string, options: LanguageModelCallOptions, stream: boolean, warnings: CallWarning[]): CohereRequestBody {
  const messages: CohereMessage[] = []
  for (const message of options.prompt) {
    if (message.role === "system") {
      messages.push({ role: "system", content: message.content })
      continue
    }
    if (message.role === "user") {
      const text = message.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("")
      const files = message.content.filter((part) => part.type === "file")
      if (files.length > 0) warnings.push({ type: "unsupported-setting", setting: "file-input", details: "Cohere text chat does not accept inline files" })
      messages.push({ role: "user", content: text })
      continue
    }
    if (message.role === "assistant") {
      const text = message.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .join("")
      const toolCalls = message.content
        .filter((part) => part.type === "tool-call")
        .map((part) => ({
          id: part.type === "tool-call" ? part.toolCallId : "",
          type: "function" as const,
          function: { name: part.type === "tool-call" ? part.toolName : "", arguments: JSON.stringify(part.type === "tool-call" ? part.input : {}) },
        }))
      messages.push({ role: "assistant", content: text, ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}) })
      continue
    }
    if (message.role === "tool") {
      for (const part of message.content) {
        if (part.type !== "tool-result") continue
        messages.push({ role: "tool", tool_call_id: part.toolCallId, content: toolResultToText(part.output) })
      }
    }
  }

  const body: CohereRequestBody = { model: modelId, messages }
  if (options.temperature !== undefined) body.temperature = options.temperature
  if (options.topP !== undefined) body.p = options.topP
  if (options.topK !== undefined) body.k = options.topK
  if (options.maxOutputTokens !== undefined) body.max_tokens = options.maxOutputTokens
  if (options.stopSequences && options.stopSequences.length > 0) body.stop_sequences = options.stopSequences
  if (options.seed !== undefined) body.seed = options.seed
  if (options.frequencyPenalty !== undefined) body.frequency_penalty = options.frequencyPenalty
  if (options.presencePenalty !== undefined) body.presence_penalty = options.presencePenalty

  if (options.tools && options.tools.length > 0) {
    const tools: NonNullable<CohereRequestBody["tools"]> = []
    for (const tool of options.tools) {
      if (tool.type !== "function") {
        warnings.push({ type: "unsupported-tool", setting: tool.name })
        continue
      }
      tools.push({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.inputSchema } })
    }
    if (tools.length > 0) body.tools = tools
  }

  if (options.responseFormat?.type === "json") {
    body.response_format = options.responseFormat.schema
      ? { type: "json_object", schema: options.responseFormat.schema }
      : { type: "json_object", schema: { type: "object" } }
  }

  const providerOptions = options.providerOptions?.cohere
  if (providerOptions) {
    for (const [key, value] of Object.entries(providerOptions)) body[key] = value
  }
  if (stream) body.stream = true
  return body
}

export function mapCohereFinishReason(reason: string | undefined): { unified: "stop" | "length" | "content-filter" | "tool-calls" | "error" | "other" | "unknown"; raw?: string } {
  switch (reason) {
    case "COMPLETE":
    case "STOP_SEQUENCE":
      return { unified: "stop", raw: reason }
    case "MAX_TOKENS":
      return { unified: "length", raw: reason }
    case "TOOL_CALL":
      return { unified: "tool-calls", raw: reason }
    case "ERROR":
    case "TIMEOUT":
      return { unified: "error", raw: reason }
    case "USER_CANCEL":
      return { unified: "other", raw: reason }
    default:
      return reason ? { unified: "other", raw: reason } : { unified: "unknown" }
  }
}
