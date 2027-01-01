// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { CallWarning, JSONSchema, JSONValue, LanguageModelCallOptions, Prompt } from "@zyraxon-ai/own-provider"
import { base64Encode, toolResultToText } from "@zyraxon-ai/own-provider-utils"

export interface AnthropicTextBlock {
  type: "text"
  text: string
  cache_control?: { type: "ephemeral" }
}
export interface AnthropicImageBlock {
  type: "image"
  source: { type: "base64"; media_type: string; data: string } | { type: "url"; url: string }
}
export interface AnthropicDocumentBlock {
  type: "document"
  source: { type: "base64"; media_type: string; data: string } | { type: "text"; media_type: "text/plain"; data: string }
  title?: string
}
export interface AnthropicToolUseBlock {
  type: "tool_use"
  id: string
  name: string
  input: JSONValue
}
export interface AnthropicToolResultBlock {
  type: "tool_result"
  tool_use_id: string
  content: string | Array<AnthropicTextBlock | AnthropicImageBlock>
  is_error?: boolean
}
export interface AnthropicThinkingBlock {
  type: "thinking"
  thinking: string
  signature?: string
}
export interface AnthropicRedactedThinkingBlock {
  type: "redacted_thinking"
  data: string
}
export type AnthropicContentBlock =
  | AnthropicTextBlock
  | AnthropicImageBlock
  | AnthropicDocumentBlock
  | AnthropicToolUseBlock
  | AnthropicToolResultBlock
  | AnthropicThinkingBlock
  | AnthropicRedactedThinkingBlock

export interface AnthropicMessage {
  role: "user" | "assistant"
  content: string | AnthropicContentBlock[]
}

export interface AnthropicTool {
  name: string
  description?: string
  input_schema: JSONSchema
  cache_control?: { type: "ephemeral" }
}

export interface AnthropicRequestBody {
  model: string
  max_tokens: number
  messages: AnthropicMessage[]
  system?: string | AnthropicTextBlock[]
  tools?: AnthropicTool[]
  tool_choice?: { type: "auto" | "any" | "tool"; name?: string; disable_parallel_tool_use?: boolean }
  temperature?: number
  top_p?: number
  top_k?: number
  stop_sequences?: string[]
  stream?: boolean
  thinking?: { type: "enabled"; budget_tokens: number }
  metadata?: { user_id?: string }
  [key: string]: unknown
}

function imageSource(data: Uint8Array | string, mediaType: string): AnthropicImageBlock["source"] {
  if (typeof data === "string") {
    if (/^https?:\/\//.test(data)) return { type: "url", url: data }
    if (data.startsWith("data:")) {
      const match = /^data:([^;]+);base64,(.*)$/s.exec(data)
      if (match) return { type: "base64", media_type: match[1], data: match[2] }
    }
    return { type: "base64", media_type: mediaType, data }
  }
  return { type: "base64", media_type: mediaType, data: base64Encode(data) }
}

/** Converts a unified prompt into Anthropic messages plus a system prompt. */
export function convertPrompt(
  prompt: Prompt,
  options: { sendReasoning: boolean; warnings: CallWarning[] },
): { messages: AnthropicMessage[]; system?: string | AnthropicTextBlock[] } {
  const messages: AnthropicMessage[] = []
  const systemBlocks: AnthropicTextBlock[] = []

  for (const message of prompt) {
    if (message.role === "system") {
      systemBlocks.push({ type: "text", text: message.content })
      continue
    }
    if (message.role === "user") {
      const blocks: AnthropicContentBlock[] = []
      for (const part of message.content) {
        if (part.type === "text") blocks.push({ type: "text", text: part.text })
        else if (part.type === "file" && part.mediaType.startsWith("image/")) {
          blocks.push({ type: "image", source: imageSource(part.data, part.mediaType) })
        } else if (part.type === "file" && part.mediaType === "application/pdf") {
          blocks.push({
            type: "document",
            source: typeof part.data === "string" ? { type: "text", media_type: "text/plain", data: part.data } : { type: "base64", media_type: part.mediaType, data: base64Encode(part.data) },
            title: part.filename,
          })
        } else if (part.type === "file") {
          options.warnings.push({ type: "unsupported-setting", setting: "file-input", details: `Unsupported media type ${part.mediaType}` })
        }
      }
      if (blocks.length > 0) messages.push({ role: "user", content: blocks })
      continue
    }
    if (message.role === "assistant") {
      const blocks: AnthropicContentBlock[] = []
      for (const part of message.content) {
        if (part.type === "text") blocks.push({ type: "text", text: part.text })
        else if (part.type === "reasoning" && options.sendReasoning) {
          if (part.signature) blocks.push({ type: "thinking", thinking: part.text, signature: part.signature })
          else blocks.push({ type: "thinking", thinking: part.text })
        } else if (part.type === "tool-call") {
          blocks.push({ type: "tool_use", id: part.toolCallId, name: part.toolName, input: part.input })
        }
      }
      if (blocks.length > 0) messages.push({ role: "assistant", content: blocks })
      continue
    }
    if (message.role === "tool") {
      const blocks: AnthropicContentBlock[] = []
      for (const part of message.content) {
        if (part.type !== "tool-result") continue
        const content: AnthropicToolResultBlock["content"] = []
        if (part.output.type === "content") {
          for (const item of part.output.value) {
            if (item.type === "text") content.push({ type: "text", text: item.text })
            else if (item.mediaType.startsWith("image/")) content.push({ type: "image", source: imageSource(item.data, item.mediaType) })
          }
        } else {
          content.push({ type: "text", text: toolResultToText(part.output) })
        }
        blocks.push({
          type: "tool_result",
          tool_use_id: part.toolCallId,
          content,
          ...(part.output.type === "error-text" || part.output.type === "error-json" ? { is_error: true } : {}),
        })
      }
      if (blocks.length > 0) messages.push({ role: "user", content: blocks })
    }
  }

  return {
    messages,
    system: systemBlocks.length === 0 ? undefined : systemBlocks.length === 1 ? systemBlocks[0].text : systemBlocks,
  }
}

export function buildAnthropicBody(
  modelId: string,
  options: LanguageModelCallOptions,
  config: { defaultMaxTokens: number; sendReasoning: boolean; cacheControl?: boolean; thinkingBudgetTokens?: number },
  stream: boolean,
  warnings: CallWarning[],
): AnthropicRequestBody {
  const { messages, system } = convertPrompt(options.prompt, { sendReasoning: config.sendReasoning, warnings })
  const body: AnthropicRequestBody = {
    model: modelId,
    max_tokens: options.maxOutputTokens ?? config.defaultMaxTokens,
    messages,
  }
  if (system) {
    body.system = config.cacheControl && typeof system === "string" ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] : system
  }
  if (options.temperature !== undefined) body.temperature = options.temperature
  if (options.topP !== undefined) body.top_p = options.topP
  if (options.topK !== undefined) body.top_k = options.topK
  if (options.stopSequences && options.stopSequences.length > 0) body.stop_sequences = options.stopSequences
  if (options.seed !== undefined) warnings.push({ type: "unsupported-setting", setting: "seed" })

  if (options.tools && options.tools.length > 0) {
    const tools: AnthropicTool[] = []
    for (const tool of options.tools) {
      if (tool.type !== "function") {
        warnings.push({ type: "unsupported-tool", setting: tool.name })
        continue
      }
      tools.push({
        name: tool.name,
        description: tool.description,
        input_schema: tool.inputSchema,
        ...(config.cacheControl ? { cache_control: { type: "ephemeral" as const } } : {}),
      })
    }
    if (tools.length > 0) {
      body.tools = tools
      if (options.toolChoice) {
        if (options.toolChoice.type === "auto") body.tool_choice = { type: "auto" }
        else if (options.toolChoice.type === "none") warnings.push({ type: "unsupported-setting", setting: "toolChoice", details: "Anthropic has no 'none' tool choice" })
        else if (options.toolChoice.type === "required") body.tool_choice = { type: "any" }
        else body.tool_choice = { type: "tool", name: options.toolChoice.toolName }
      }
    }
  }

  const providerOptions = options.providerOptions?.anthropic
  if (providerOptions) {
    for (const [key, value] of Object.entries(providerOptions)) {
      if (value !== undefined) body[key] = value
    }
  }
  const budget = config.thinkingBudgetTokens
  if (budget && budget > 0) body.thinking = { type: "enabled", budget_tokens: budget }
  if (stream) body.stream = true
  return body
}
