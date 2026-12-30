// Copyright (c) 2026 onelpawarai. All rights reserved.

import type {
  CallWarning,
  JSONSchema,
  LanguageModelCallOptions,
  LanguageModelMessage,
  Prompt,
  ResponseFormat,
  Tool,
  ToolChoice,
} from "@zyraxon-ai/own-provider"
import { base64Encode, toStrictSchema, toolResultToText } from "@zyraxon-ai/own-provider-utils"
import type { OpenAICompatibleConfig } from "./config.ts"
import type {
  OpenAIChatMessage,
  OpenAIContentPart,
  OpenAIRequestBody,
  OpenAIResponseFormat,
  OpenAITool,
  OpenAIToolChoice,
  OpenAIUsage,
} from "./types.ts"

function fileToUrl(data: Uint8Array | string, mediaType: string): string {
  if (typeof data === "string") {
    if (data.startsWith("data:") || /^https?:\/\//.test(data)) return data
    return `data:${mediaType};base64,${data}`
  }
  return `data:${mediaType};base64,${base64Encode(data)}`
}

export function convertUserMessage(
  message: Extract<LanguageModelMessage, { role: "user" }>,
  config: Required<Pick<OpenAICompatibleConfig, "supportsImages" | "supportsAudio">>,
  warnings: CallWarning[],
): OpenAIChatMessage {
  const parts: OpenAIContentPart[] = []
  let textOnly = true
  for (const part of message.content) {
    if (part.type === "text") {
      parts.push({ type: "text", text: part.text })
      continue
    }
    if (part.type === "file") {
      if (part.mediaType.startsWith("image/")) {
        if (!config.supportsImages) {
          warnings.push({ type: "unsupported-setting", setting: "image-input", details: `Provider ${config.supportsImages} does not accept images` })
          continue
        }
        textOnly = false
        parts.push({ type: "image_url", image_url: { url: fileToUrl(part.data, part.mediaType) } })
      } else if (part.mediaType.startsWith("audio/")) {
        if (!config.supportsAudio) {
          warnings.push({ type: "unsupported-setting", setting: "audio-input" })
          continue
        }
        textOnly = false
        parts.push({
          type: "input_audio",
          input_audio: { data: typeof part.data === "string" ? part.data : base64Encode(part.data), format: part.mediaType.split("/")[1] ?? "wav" },
        })
      } else {
        warnings.push({ type: "unsupported-setting", setting: "file-input", details: `Unsupported media type ${part.mediaType}` })
      }
    }
  }
  return { role: "user", content: textOnly ? parts.map((part) => (part.type === "text" ? part.text : "")).join("") : parts }
}

export function convertAssistantMessage(
  message: Extract<LanguageModelMessage, { role: "assistant" }>,
  options: { sendReasoning: boolean; reasoningField: "reasoning_content" | "reasoning" | "none" },
): OpenAIChatMessage {
  const text = message.content
    .filter((part) => part.type === "text")
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("")
  const reasoning = message.content
    .filter((part) => part.type === "reasoning")
    .map((part) => (part.type === "reasoning" ? part.text : ""))
    .join("")
  const toolCalls = message.content
    .filter((part) => part.type === "tool-call")
    .map((part) => ({
      id: part.type === "tool-call" ? part.toolCallId : "",
      type: "function" as const,
      function: { name: part.type === "tool-call" ? part.toolName : "", arguments: JSON.stringify(part.type === "tool-call" ? part.input : {}) },
    }))
  const out: OpenAIChatMessage = { role: "assistant", content: text.length > 0 ? text : toolCalls.length > 0 ? null : "" }
  if (toolCalls.length > 0) out.tool_calls = toolCalls
  if (options.sendReasoning && reasoning.length > 0 && options.reasoningField !== "none") {
    ;(out as unknown as Record<string, unknown>)[options.reasoningField] = reasoning
  }
  return out
}

export function convertMessages(
  prompt: Prompt,
  config: OpenAICompatibleConfig & { supportsImages: boolean; supportsAudio: boolean },
  options: { sendReasoning: boolean; reasoningField: "reasoning_content" | "reasoning" | "none" },
  warnings: CallWarning[],
): OpenAIChatMessage[] {
  const messages: OpenAIChatMessage[] = []
  for (const message of prompt) {
    switch (message.role) {
      case "system":
        if (config.supportsSystemMessages === false) {
          messages.push({ role: "user", content: message.content })
          warnings.push({ type: "unsupported-setting", setting: "system-message", details: "Provider has no system role; converted to user message" })
        } else {
          messages.push({ role: config.supportsDeveloperRole ? "developer" : "system", content: message.content })
        }
        break
      case "user":
        messages.push(convertUserMessage(message, { supportsImages: config.supportsImages, supportsAudio: config.supportsAudio }, warnings))
        break
      case "assistant":
        messages.push(convertAssistantMessage(message, options))
        break
      case "tool":
        for (const part of message.content) {
          if (part.type === "tool-result") {
            messages.push({ role: "tool", tool_call_id: part.toolCallId, content: toolResultToText(part.output) })
          }
        }
        break
    }
  }
  return messages
}

export function convertTools(tools: Tool[] | undefined, warnings: CallWarning[]): OpenAITool[] | undefined {
  if (!tools || tools.length === 0) return undefined
  const out: OpenAITool[] = []
  for (const tool of tools) {
    if (tool.type !== "function") {
      warnings.push({ type: "unsupported-tool", setting: tool.name, details: "Provider-defined tools are not supported by this provider" })
      continue
    }
    out.push({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters: (tool.strict ? toStrictSchema(tool.inputSchema) : tool.inputSchema) as Record<string, never>,
        ...(tool.strict ? { strict: true } : {}),
      },
    })
  }
  return out.length > 0 ? out : undefined
}

export function convertToolChoice(toolChoice: ToolChoice | undefined, warnings: CallWarning[]): OpenAIToolChoice | undefined {
  if (!toolChoice) return undefined
  switch (toolChoice.type) {
    case "auto":
      return "auto"
    case "none":
      return "none"
    case "required":
      return "required"
    case "tool":
      return { type: "function", function: { name: toolChoice.toolName } }
    default:
      warnings.push({ type: "unsupported-setting", setting: "toolChoice" })
      return undefined
  }
}

export function convertResponseFormat(
  responseFormat: ResponseFormat | undefined,
  config: OpenAICompatibleConfig,
  warnings: CallWarning[],
): OpenAIResponseFormat | undefined {
  if (!responseFormat || responseFormat.type === "text") return undefined
  if (responseFormat.schema) {
    if (config.supportsStructuredOutputs === false) {
      warnings.push({ type: "unsupported-setting", setting: "responseFormat", details: "Provider has no json_schema support; using json_object" })
      return { type: "json_object" }
    }
    return {
      type: "json_schema",
      json_schema: {
        name: responseFormat.name ?? "response",
        schema: responseFormat.schema as Record<string, never>,
        strict: true,
        ...(responseFormat.description ? { description: responseFormat.description } : {}),
      },
    }
  }
  return { type: "json_object" }
}

export function mapUsage(usage: OpenAIUsage | undefined): {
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

export function buildRequestBody(
  modelId: string,
  options: LanguageModelCallOptions,
  config: OpenAICompatibleConfig,
  extra: { stream?: boolean },
  warnings: CallWarning[],
): OpenAIRequestBody {
  const supportsImages = config.supportsImages !== false
  const supportsAudio = config.supportsAudio === true
  const reasoningField = config.reasoningField ?? "reasoning_content"
  const messages = convertMessages(
    options.prompt,
    { ...config, supportsImages, supportsAudio },
    { sendReasoning: true, reasoningField },
    warnings,
  )

  const body: OpenAIRequestBody = { model: modelId, messages }
  const maxTokensField = config.maxTokensField ?? "max_tokens"
  if (options.maxOutputTokens !== undefined) body[maxTokensField] = options.maxOutputTokens
  if (options.temperature !== undefined) body.temperature = options.temperature
  if (options.topP !== undefined) body.top_p = options.topP
  if (options.topK !== undefined) body.top_k = options.topK
  if (options.presencePenalty !== undefined) body.presence_penalty = options.presencePenalty
  if (options.frequencyPenalty !== undefined) body.frequency_penalty = options.frequencyPenalty
  if (options.stopSequences && options.stopSequences.length > 0) body.stop = options.stopSequences
  if (options.seed !== undefined) body.seed = options.seed

  const tools = convertTools(options.tools, warnings)
  if (tools) {
    body.tools = tools
    if (config.supportsToolChoice !== false && options.toolChoice) body.tool_choice = convertToolChoice(options.toolChoice, warnings)
    if (config.supportsParallelToolCalls === false) body.parallel_tool_calls = false
  } else if (options.toolChoice && options.toolChoice.type !== "auto") {
    warnings.push({ type: "unsupported-setting", setting: "toolChoice", details: "toolChoice ignored because no tools were provided" })
  }

  const responseFormat = convertResponseFormat(options.responseFormat, config, warnings)
  if (responseFormat) body.response_format = responseFormat

  const providerOptions = options.providerOptions?.[config.providerId]
  if (providerOptions) {
    for (const [key, value] of Object.entries(providerOptions)) {
      if (value === undefined) continue
      body[key] = value as never
    }
  }
  if (config.extraBody) Object.assign(body, config.extraBody)
  if (extra.stream) {
    body.stream = true
    if (config.includeUsage !== false) body.stream_options = { include_usage: true }
  }
  return config.transformRequestBody ? config.transformRequestBody(body, { modelId, providerOptions: options.providerOptions }) : body
}

/** Converts provider annotations (Perplexity/XAI citations) into source parts. */
export function annotationsToSources(
  annotations: Array<{ type: string; url?: string; title?: string }> | undefined,
): Array<{ type: "source"; id: string; sourceType: "url"; url: string; title?: string }> {
  if (!annotations) return []
  const sources: Array<{ type: "source"; id: string; sourceType: "url"; url: string; title?: string }> = []
  annotations.forEach((annotation, index) => {
    if (!annotation.url) return
    sources.push({ type: "source", id: `source-${index}`, sourceType: "url", url: annotation.url, title: annotation.title })
  })
  return sources
}

export function contentToText(content: string | OpenAIContentPart[] | null | undefined): string {
  if (typeof content === "string") return content
  if (Array.isArray(content)) return content.map((part) => (part.type === "text" ? part.text : "")).join("")
  return ""
}

export function jsonSchemaOrUndefined(value: unknown): JSONSchema | undefined {
  return value && typeof value === "object" ? (value as JSONSchema) : undefined
}
