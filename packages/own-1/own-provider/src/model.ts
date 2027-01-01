// Copyright (c) 2027 onelpawarai. All rights reserved.

import type {
  CallWarning,
  FinishReason,
  LanguageModel,
  LanguageModelCallOptions,
  LanguageModelGenerateResult,
  LanguageModelStreamPart,
  LanguageModelUsage,
  Provider,
  JSONObject,
} from "./types.ts"
import { NoSuchModelError, UnsupportedFunctionalityError } from "./errors.ts"

const FINISH_REASON_MAP: Record<string, FinishReason> = {
  stop: "stop",
  end_turn: "stop",
  stop_sequence: "stop",
  eos: "stop",
  complete: "stop",
  completed: "stop",
  finished: "stop",
  length: "length",
  max_tokens: "length",
  max_output_tokens: "length",
  model_length: "length",
  content_filter: "content-filter",
  content_filtered: "content-filter",
  safety: "content-filter",
  recitation: "content-filter",
  blocked: "content-filter",
  tool_calls: "tool-calls",
  tool_use: "tool-calls",
  function_call: "tool-calls",
  tool_call: "tool-calls",
  error: "error",
  failed: "error",
  other: "other",
  unknown: "unknown",
}

export function mapFinishReason(raw: string | null | undefined): { unified: FinishReason; raw?: string } {
  if (raw == null || raw === "") return { unified: "unknown" }
  const key = raw.toLowerCase()
  return { unified: FINISH_REASON_MAP[key] ?? "other", raw }
}

export function normalizeUsage(usage: LanguageModelUsage): LanguageModelUsage {
  const total =
    usage.totalTokens ??
    (usage.inputTokens !== undefined || usage.outputTokens !== undefined
      ? (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
      : undefined)
  return { ...usage, totalTokens: total }
}

export function addUsage(a: LanguageModelUsage, b: LanguageModelUsage): LanguageModelUsage {
  const sum = (x?: number, y?: number) => (x === undefined && y === undefined ? undefined : (x ?? 0) + (y ?? 0))
  return normalizeUsage({
    inputTokens: sum(a.inputTokens, b.inputTokens),
    outputTokens: sum(a.outputTokens, b.outputTokens),
    reasoningTokens: sum(a.reasoningTokens, b.reasoningTokens),
    cachedInputTokens: sum(a.cachedInputTokens, b.cachedInputTokens),
    cacheWriteInputTokens: sum(a.cacheWriteInputTokens, b.cacheWriteInputTokens),
  })
}

export const EMPTY_USAGE: LanguageModelUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 }

export interface ProviderMetadataInput {
  provider: string
  payload: JSONObject
}

export function providerMetadata(...entries: ProviderMetadataInput[]): Record<string, JSONObject> {
  const out: Record<string, JSONObject> = {}
  for (const entry of entries) out[entry.provider] = entry.payload
  return out
}

export function unsupportedWarning(setting: string, details?: string): CallWarning {
  return { type: "unsupported-setting", setting, details }
}

export function deprecationWarning(setting: string, details?: string): CallWarning {
  return { type: "deprecated", setting, details }
}

export function mergeWarnings(...groups: Array<CallWarning[] | undefined>): CallWarning[] {
  return groups.flatMap((group) => group ?? [])
}

/** Helper for tests and simple providers: collect a stream into a generate-shaped result. */
export async function collectStream(
  stream: ReadableStream<LanguageModelStreamPart>,
): Promise<{ content: Array<Record<string, unknown>>; finishReason: { unified: FinishReason; raw?: string }; usage: LanguageModelUsage; parts: LanguageModelStreamPart[] }> {
  const parts: LanguageModelStreamPart[] = []
  const textByBlock = new Map<string, string>()
  const reasoningByBlock = new Map<string, string>()
  const toolInputs = new Map<string, { toolName: string; json: string }>()
  let finish: { unified: FinishReason; raw?: string } = { unified: "unknown" }
  let usage: LanguageModelUsage = {}
  const reader = stream.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      switch (value.type) {
        case "text-delta":
          textByBlock.set(value.id, (textByBlock.get(value.id) ?? "") + value.delta)
          break
        case "reasoning-delta":
          reasoningByBlock.set(value.id, (reasoningByBlock.get(value.id) ?? "") + value.delta)
          break
        case "tool-input-start":
          toolInputs.set(value.id, { toolName: value.toolName, json: "" })
          break
        case "tool-input-delta":
          {
            const entry = toolInputs.get(value.id)
            if (entry) entry.json += value.delta
          }
          break
        case "finish":
          finish = value.finishReason
          usage = value.usage
          break
        case "error":
          throw value.error
      }
    }
  } finally {
    reader.releaseLock()
  }
  const content: Array<Record<string, unknown>> = []
  for (const [id, text] of reasoningByBlock) content.push({ type: "reasoning", text, blockId: id })
  for (const [id, text] of textByBlock) content.push({ type: "text", text, blockId: id })
  for (const [id, entry] of toolInputs) {
    let input: unknown = {}
    try {
      input = entry.json.length > 0 ? JSON.parse(entry.json) : {}
    } catch {
      input = entry.json
    }
    content.push({ type: "tool-call", toolCallId: id, toolName: entry.toolName, input })
  }
  return { content, finishReason: finish, usage, parts }
}

/** Wrap a provider so unsupported models raise structured errors instead of TypeErrors. */
export function createProvider(options: {
  providerId: string
  languageModel: (modelId: string) => LanguageModel
  embeddingModel?: (modelId: string) => import("./types.ts").EmbeddingModel
  imageModel?: (modelId: string) => import("./types.ts").ImageModel
  transcriptionModel?: (modelId: string) => import("./types.ts").TranscriptionModel
  speechModel?: (modelId: string) => import("./types.ts").SpeechModel
  models?: Provider["models"]
}): Provider {
  const provider: Provider = {
    specificationVersion: "own-v1",
    providerId: options.providerId,
    languageModel(modelId) {
      if (!modelId) throw new NoSuchModelError("", "language")
      return options.languageModel(modelId)
    },
    models: options.models,
  }
  if (options.embeddingModel) {
    provider.embeddingModel = options.embeddingModel
    provider.textEmbeddingModel = options.embeddingModel
  }
  if (options.imageModel) provider.imageModel = options.imageModel
  if (options.transcriptionModel) provider.transcriptionModel = options.transcriptionModel
  if (options.speechModel) provider.speechModel = options.speechModel
  return provider
}

export function assertSupported(condition: unknown, functionality: string, message?: string): asserts condition {
  if (!condition) throw new UnsupportedFunctionalityError(functionality, message)
}

export function extractText(options: LanguageModelCallOptions): string {
  return options.prompt
    .flatMap((message) =>
      typeof message.content === "string"
        ? [message.content]
        : message.content.map((part) => (part.type === "text" ? part.text : "")),
    )
    .join("\n")
}
