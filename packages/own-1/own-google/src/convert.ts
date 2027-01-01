// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { CallWarning, JSONSchema, JSONValue, LanguageModelCallOptions, Prompt } from "@zyraxon-ai/own-provider"
import { base64Encode, toGoogleSchema, toolResultToText } from "@zyraxon-ai/own-provider-utils"

export interface GooglePart {
  text?: string
  thought?: boolean
  thoughtSignature?: string
  inlineData?: { mimeType: string; data: string }
  fileData?: { mimeType: string; fileUri: string }
  functionCall?: { name: string; args: Record<string, unknown> }
  functionResponse?: { name: string; response: Record<string, unknown> }
}

export interface GoogleContent {
  role: "user" | "model"
  parts: GooglePart[]
}

export interface GoogleGenerationConfig {
  temperature?: number
  topP?: number
  topK?: number
  maxOutputTokens?: number
  stopSequences?: string[]
  candidateCount?: number
  responseMimeType?: string
  responseSchema?: JSONSchema
  presencePenalty?: number
  frequencyPenalty?: number
  seed?: number
  thinkingConfig?: { thinkingBudget?: number; includeThoughts?: boolean }
}

export interface GoogleRequestBody {
  contents: GoogleContent[]
  systemInstruction?: { parts: GooglePart[] }
  generationConfig?: GoogleGenerationConfig
  tools?: Array<{ functionDeclarations: Array<{ name: string; description?: string; parameters: JSONSchema }> }>
  toolConfig?: { functionCallingConfig: { mode: "AUTO" | "ANY" | "NONE"; allowedFunctionNames?: string[] } }
  safetySettings?: Array<{ category: string; threshold: string }>
  cachedContent?: string
  [key: string]: unknown
}

function partToGoogle(part: { type: string; text?: string; data?: Uint8Array | string; mediaType?: string; filename?: string }): GooglePart | undefined {
  if (part.type === "text") return { text: part.text }
  if (part.type === "file") {
    const mediaType = part.mediaType ?? "application/octet-stream"
    if (typeof part.data === "string" && /^https?:\/\//.test(part.data)) return { fileData: { mimeType: mediaType, fileUri: part.data } }
    if (typeof part.data === "string") return { inlineData: { mimeType: mediaType, data: part.data } }
    return { inlineData: { mimeType: mediaType, data: base64Encode(part.data ?? new Uint8Array()) } }
  }
  return undefined
}

export function convertPrompt(prompt: Prompt, warnings: CallWarning[]): { contents: GoogleContent[]; systemInstruction?: { parts: GooglePart[] } } {
  const contents: GoogleContent[] = []
  const systemParts: GooglePart[] = []

  for (const message of prompt) {
    if (message.role === "system") {
      systemParts.push({ text: message.content })
      continue
    }
    if (message.role === "user") {
      const parts = message.content.map((part) => partToGoogle(part)).filter((part): part is GooglePart => Boolean(part))
      if (parts.length > 0) contents.push({ role: "user", parts })
      continue
    }
    if (message.role === "assistant") {
      const parts: GooglePart[] = []
      for (const part of message.content) {
        if (part.type === "text") parts.push({ text: part.text })
        else if (part.type === "reasoning") {
          parts.push({ text: part.text, thought: true, ...(part.signature ? { thoughtSignature: part.signature } : {}) })
        } else if (part.type === "tool-call") {
          parts.push({ functionCall: { name: part.toolName, args: (part.input ?? {}) as Record<string, unknown> } })
        }
      }
      if (parts.length > 0) contents.push({ role: "model", parts })
      continue
    }
    if (message.role === "tool") {
      const parts: GooglePart[] = []
      for (const part of message.content) {
        if (part.type !== "tool-result") continue
        parts.push({
          functionResponse: {
            name: part.toolName,
            response: part.output.type === "json" || part.output.type === "error-json"
              ? { result: part.output.value as JSONValue }
              : { result: toolResultToText(part.output) },
          },
        })
      }
      if (parts.length > 0) contents.push({ role: "user", parts })
    }
  }

  return { contents, systemInstruction: systemParts.length > 0 ? { parts: systemParts } : undefined }
}

export function buildGoogleBody(
  options: LanguageModelCallOptions,
  config: { includeThoughts?: boolean; thinkingBudget?: number; safetySettings?: GoogleRequestBody["safetySettings"] },
  warnings: CallWarning[],
): GoogleRequestBody {
  const { contents, systemInstruction } = convertPrompt(options.prompt, warnings)
  const body: GoogleRequestBody = { contents }
  if (systemInstruction) body.systemInstruction = systemInstruction

  const generationConfig: GoogleGenerationConfig = {}
  if (options.temperature !== undefined) generationConfig.temperature = options.temperature
  if (options.topP !== undefined) generationConfig.topP = options.topP
  if (options.topK !== undefined) generationConfig.topK = options.topK
  if (options.maxOutputTokens !== undefined) generationConfig.maxOutputTokens = options.maxOutputTokens
  if (options.stopSequences && options.stopSequences.length > 0) generationConfig.stopSequences = options.stopSequences
  if (options.presencePenalty !== undefined) generationConfig.presencePenalty = options.presencePenalty
  if (options.frequencyPenalty !== undefined) generationConfig.frequencyPenalty = options.frequencyPenalty
  if (options.seed !== undefined) generationConfig.seed = options.seed
  if (config.includeThoughts || config.thinkingBudget !== undefined) {
    generationConfig.thinkingConfig = {
      ...(config.includeThoughts !== undefined ? { includeThoughts: config.includeThoughts } : {}),
      ...(config.thinkingBudget !== undefined ? { thinkingBudget: config.thinkingBudget } : {}),
    }
  }
  if (options.responseFormat?.type === "json") {
    generationConfig.responseMimeType = "application/json"
    if (options.responseFormat.schema) generationConfig.responseSchema = toGoogleSchema(options.responseFormat.schema)
  }
  if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig

  if (options.tools && options.tools.length > 0) {
    const declarations: Array<{ name: string; description?: string; parameters: JSONSchema }> = []
    for (const tool of options.tools) {
      if (tool.type !== "function") {
        warnings.push({ type: "unsupported-tool", setting: tool.name })
        continue
      }
      declarations.push({ name: tool.name, description: tool.description, parameters: toGoogleSchema(tool.inputSchema) })
    }
    if (declarations.length > 0) {
      body.tools = [{ functionDeclarations: declarations }]
      if (options.toolChoice) {
        if (options.toolChoice.type === "auto") body.toolConfig = { functionCallingConfig: { mode: "AUTO" } }
        else if (options.toolChoice.type === "none") body.toolConfig = { functionCallingConfig: { mode: "NONE" } }
        else if (options.toolChoice.type === "required") body.toolConfig = { functionCallingConfig: { mode: "ANY" } }
        else body.toolConfig = { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [options.toolChoice.toolName] } }
      }
    }
  }

  if (config.safetySettings) body.safetySettings = config.safetySettings
  const providerOptions = options.providerOptions?.google
  if (providerOptions) {
    for (const [key, value] of Object.entries(providerOptions)) body[key] = value
  }
  return body
}

export function mapGoogleFinishReason(reason: string | undefined): { unified: "stop" | "length" | "content-filter" | "tool-calls" | "error" | "other" | "unknown"; raw?: string } {
  switch (reason) {
    case "STOP":
      return { unified: "stop", raw: reason }
    case "MAX_TOKENS":
      return { unified: "length", raw: reason }
    case "SAFETY":
    case "RECITATION":
    case "BLOCKLIST":
    case "PROHIBITED_CONTENT":
    case "SPII":
      return { unified: "content-filter", raw: reason }
    case "MALFORMED_FUNCTION_CALL":
    case "UNEXPECTED_TOOL_CALL":
      return { unified: "error", raw: reason }
    case "OTHER":
      return { unified: "other", raw: reason }
    default:
      return reason ? { unified: "other", raw: reason } : { unified: "unknown" }
  }
}
