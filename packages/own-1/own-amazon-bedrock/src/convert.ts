// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { CallWarning, JSONSchema, JSONValue, LanguageModelCallOptions, Prompt } from "@zyraxon-ai/own-provider"
import { base64Encode, toolResultToText } from "@zyraxon-ai/own-provider-utils"

export interface BedrockContentBlock {
  text?: string
  image?: { format: string; source: { bytes: string } }
  document?: { format: string; name: string; source: { bytes: string } }
  toolUse?: { toolUseId: string; name: string; input: JSONValue }
  toolResult?: { toolUseId: string; content: Array<{ text?: string; json?: JSONValue }>; status?: "success" | "error" }
  reasoningContent?: { reasoningText?: { text: string; signature?: string } }
}

export interface BedrockMessage {
  role: "user" | "assistant"
  content: BedrockContentBlock[]
}

export interface BedrockConverseBody {
  messages: BedrockMessage[]
  system?: Array<{ text: string }>
  inferenceConfig?: { maxTokens?: number; temperature?: number; topP?: number; stopSequences?: string[] }
  toolConfig?: { tools: Array<{ toolSpec: { name: string; description?: string; inputSchema: { json: JSONSchema } } }> }
  additionalModelRequestFields?: Record<string, JSONValue>
}

export function buildConverseBody(options: LanguageModelCallOptions, warnings: CallWarning[]): BedrockConverseBody {
  const messages: BedrockMessage[] = []
  const system: Array<{ text: string }> = []

  for (const message of options.prompt) {
    if (message.role === "system") {
      system.push({ text: message.content })
      continue
    }
    if (message.role === "user") {
      const content: BedrockContentBlock[] = []
      for (const part of message.content) {
        if (part.type === "text") content.push({ text: part.text })
        else if (part.type === "file" && part.mediaType.startsWith("image/")) {
          content.push({
            image: {
              format: part.mediaType.split("/")[1] ?? "png",
              source: { bytes: typeof part.data === "string" ? part.data : base64Encode(part.data) },
            },
          })
        } else if (part.type === "file" && part.mediaType === "application/pdf") {
          content.push({
            document: {
              format: "pdf",
              name: part.filename ?? "document",
              source: { bytes: typeof part.data === "string" ? part.data : base64Encode(part.data) },
            },
          })
        } else if (part.type === "file") {
          warnings.push({ type: "unsupported-setting", setting: "file-input", details: `Unsupported media type ${part.mediaType}` })
        }
      }
      if (content.length > 0) messages.push({ role: "user", content })
      continue
    }
    if (message.role === "assistant") {
      const content: BedrockContentBlock[] = []
      for (const part of message.content) {
        if (part.type === "text") content.push({ text: part.text })
        else if (part.type === "reasoning") content.push({ reasoningContent: { reasoningText: { text: part.text, signature: part.signature } } })
        else if (part.type === "tool-call") content.push({ toolUse: { toolUseId: part.toolCallId, name: part.toolName, input: part.input } })
      }
      if (content.length > 0) messages.push({ role: "assistant", content })
      continue
    }
    if (message.role === "tool") {
      const content: BedrockContentBlock[] = []
      for (const part of message.content) {
        if (part.type !== "tool-result") continue
        const isError = part.output.type === "error-text" || part.output.type === "error-json"
        content.push({
          toolResult: {
            toolUseId: part.toolCallId,
            content:
              part.output.type === "json" || part.output.type === "error-json"
                ? [{ json: part.output.value }]
                : [{ text: toolResultToText(part.output) }],
            status: isError ? "error" : "success",
          },
        })
      }
      if (content.length > 0) messages.push({ role: "user", content })
    }
  }

  const body: BedrockConverseBody = { messages }
  if (system.length > 0) body.system = system
  const inferenceConfig: NonNullable<BedrockConverseBody["inferenceConfig"]> = {}
  if (options.maxOutputTokens !== undefined) inferenceConfig.maxTokens = options.maxOutputTokens
  if (options.temperature !== undefined) inferenceConfig.temperature = options.temperature
  if (options.topP !== undefined) inferenceConfig.topP = options.topP
  if (options.stopSequences && options.stopSequences.length > 0) inferenceConfig.stopSequences = options.stopSequences
  if (Object.keys(inferenceConfig).length > 0) body.inferenceConfig = inferenceConfig
  if (options.topK !== undefined) warnings.push({ type: "unsupported-setting", setting: "topK", details: "Bedrock Converse has no topK" })
  if (options.seed !== undefined) warnings.push({ type: "unsupported-setting", setting: "seed" })

  if (options.tools && options.tools.length > 0) {
    const tools: NonNullable<NonNullable<BedrockConverseBody["toolConfig"]>["tools"]> = []
    for (const tool of options.tools) {
      if (tool.type !== "function") {
        warnings.push({ type: "unsupported-tool", setting: tool.name })
        continue
      }
      tools.push({ toolSpec: { name: tool.name, description: tool.description, inputSchema: { json: tool.inputSchema } } })
    }
    if (tools.length > 0) body.toolConfig = { tools }
  }

  const providerOptions = options.providerOptions?.bedrock
  if (providerOptions) body.additionalModelRequestFields = providerOptions as Record<string, JSONValue>
  return body
}

export function mapBedrockStopReason(reason: string | undefined): { unified: "stop" | "length" | "content-filter" | "tool-calls" | "error" | "other" | "unknown"; raw?: string } {
  switch (reason) {
    case "end_turn":
    case "stop_sequence":
      return { unified: "stop", raw: reason }
    case "max_tokens":
      return { unified: "length", raw: reason }
    case "content_filtered":
    case "guardrail_intervened":
      return { unified: "content-filter", raw: reason }
    case "tool_use":
      return { unified: "tool-calls", raw: reason }
    default:
      return reason ? { unified: "other", raw: reason } : { unified: "unknown" }
  }
}
