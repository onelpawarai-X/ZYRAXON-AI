// Copyright (c) 2026 onelpawarai. All rights reserved.

import type {
  AssistantContentPart,
  CallWarning,
  EmbeddingCallOptions,
  EmbeddingModel,
  EmbeddingResult,
  JSONValue,
  LanguageModel,
  LanguageModelCallOptions,
  LanguageModelGenerateResult,
  LanguageModelStreamPart,
  LanguageModelUsage,
} from "@zyraxon-ai/own-provider"
import { APICallError, ContentFilterError, normalizeUsage } from "@zyraxon-ai/own-provider"
import { UsageAccumulator, createAsyncQueue, sseJsonStream, type HttpClient } from "@zyraxon-ai/own-provider-utils"
import type { GooglePart, GoogleRequestBody } from "./convert.ts"
import { buildGoogleBody, mapGoogleFinishReason } from "./convert.ts"

export interface GoogleCandidate {
  content?: { role?: string; parts?: GooglePart[] }
  finishReason?: string
  safetyRatings?: Array<{ category?: string; probability?: string; blocked?: boolean }>
  groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> }
}

export interface GoogleResponse {
  candidates?: GoogleCandidate[]
  usageMetadata?: {
    promptTokenCount?: number
    candidatesTokenCount?: number
    totalTokenCount?: number
    cachedContentTokenCount?: number
    thoughtsTokenCount?: number
  }
  promptFeedback?: { blockReason?: string; blockReasonMessage?: string }
  error?: { code?: number; message?: string; status?: string }
  modelVersion?: string
  responseId?: string
}

export function mapGoogleUsage(usage: GoogleResponse["usageMetadata"]): LanguageModelUsage {
  if (!usage) return {}
  const output = (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0)
  return normalizeUsage({
    inputTokens: usage.promptTokenCount,
    outputTokens: output,
    totalTokens: usage.totalTokenCount,
    cachedInputTokens: usage.cachedContentTokenCount,
    reasoningTokens: usage.thoughtsTokenCount,
  })
}

export interface GoogleModelConfig {
  providerId: string
  modelId: string
  http: HttpClient
  includeThoughts?: boolean
  thinkingBudget?: number
  safetySettings?: Array<{ category: string; threshold: string }>
  supportedUrls?: Record<string, RegExp[]>
  /** Override the URL path (Vertex uses project/location paths). */
  pathBuilder?: (modelId: string, suffix: string) => string
}

function normalizeModelPath(modelId: string): string {
  return modelId.startsWith("models/") ? modelId.slice("models/".length) : modelId
}

export function partsToContent(parts: GooglePart[]): AssistantContentPart[] {
  const content: AssistantContentPart[] = []
  for (const part of parts) {
    if (part.functionCall) {
      content.push({
        type: "tool-call",
        toolCallId: `call_${content.length}_${part.functionCall.name}`,
        toolName: part.functionCall.name,
        input: (part.functionCall.args ?? {}) as JSONValue,
      })
      continue
    }
    if (typeof part.text === "string") {
      if (part.thought) content.push({ type: "reasoning", text: part.text, signature: part.thoughtSignature })
      else if (part.text.length > 0) content.push({ type: "text", text: part.text })
    }
  }
  return content
}

export class GoogleLanguageModel implements LanguageModel {
  readonly specificationVersion = "own-v1" as const
  readonly provider: string
  readonly modelId: string
  readonly supportedUrls: Record<string, RegExp[]>
  private readonly config: GoogleModelConfig

  constructor(config: GoogleModelConfig) {
    this.provider = config.providerId
    this.modelId = config.modelId
    this.config = config
    this.supportedUrls = config.supportedUrls ?? {
      "image/*": [/^https?:\/\/.+/],
      "application/pdf": [/^https?:\/\/.+/],
      "audio/*": [/^https?:\/\/.+/],
    }
  }

  private path(suffix: string): string {
    if (this.config.pathBuilder) return this.config.pathBuilder(this.modelId, suffix)
    return `/models/${encodeURIComponent(normalizeModelPath(this.modelId))}:${suffix}`
  }

  private buildBody(options: LanguageModelCallOptions, warnings: CallWarning[]): GoogleRequestBody {
    return buildGoogleBody(
      options,
      { includeThoughts: this.config.includeThoughts, thinkingBudget: this.config.thinkingBudget, safetySettings: this.config.safetySettings },
      warnings,
    )
  }

  async doGenerate(options: LanguageModelCallOptions): Promise<LanguageModelGenerateResult> {
    const warnings: CallWarning[] = []
    const body = this.buildBody(options, warnings)
    const { data, response } = await this.config.http.postJson<GoogleResponse>(this.path("generateContent"), body as unknown as JSONValue, {
      signal: options.abortSignal,
      headers: options.headers,
      modelId: this.modelId,
    })
    if (data.error) {
      throw new APICallError(data.error.message ?? "Google error", {
        url: response.url,
        provider: this.provider,
        modelId: this.modelId,
        statusCode: data.error.code,
        responseBody: JSON.stringify(data.error),
        isRetryable: false,
      })
    }
    if (data.promptFeedback?.blockReason) {
      throw new ContentFilterError(data.promptFeedback.blockReasonMessage ?? `Blocked: ${data.promptFeedback.blockReason}`, {
        provider: this.provider,
        modelId: this.modelId,
        raw: data.promptFeedback as unknown as JSONValue,
      })
    }

    const candidate = data.candidates?.[0]
    const content = partsToContent(candidate?.content?.parts ?? [])
    for (const chunk of candidate?.groundingMetadata?.groundingChunks ?? []) {
      if (chunk.web?.uri) {
        content.push({ type: "source", id: `source-${content.length}`, sourceType: "url", url: chunk.web.uri, title: chunk.web.title })
      }
    }
    let finishReason = mapGoogleFinishReason(candidate?.finishReason)
    if (content.some((part) => part.type === "tool-call") && finishReason.unified === "stop") {
      finishReason = { unified: "tool-calls", raw: candidate?.finishReason }
    }

    return {
      content,
      finishReason,
      usage: mapGoogleUsage(data.usageMetadata),
      request: { body: body as unknown as JSONValue },
      response: {
        id: data.responseId,
        modelId: data.modelVersion ?? this.modelId,
        headers: response.headers,
        body: data as unknown as JSONValue,
      },
      warnings,
    }
  }

  async doStream(options: LanguageModelCallOptions): Promise<{ stream: ReadableStream<LanguageModelStreamPart> }> {
    const warnings: CallWarning[] = []
    const body = this.buildBody(options, warnings)
    const response = await this.config.http.stream(this.path("streamGenerateContent"), body as unknown as JSONValue, {
      signal: options.abortSignal,
      headers: { accept: "text/event-stream", ...(options.headers ?? {}) },
      query: { alt: "sse" },
      modelId: this.modelId,
    })
    if (!response.body) throw new APICallError("Google stream had no body", { url: response.url, provider: this.provider, modelId: this.modelId })

    const queue = createAsyncQueue<LanguageModelStreamPart>()
    void this.pump(response.body, queue, warnings)
    return { stream: queue.toReadableStream() }
  }

  private async pump(
    stream: ReadableStream<Uint8Array>,
    queue: ReturnType<typeof createAsyncQueue<LanguageModelStreamPart>>,
    warnings: CallWarning[],
  ): Promise<void> {
    const usage = new UsageAccumulator()
    let textOpen = false
    let reasoningOpen = false
    let finishRaw: string | undefined
    let toolIndex = 0

    queue.push({ type: "stream-start", warnings })
    try {
      for await (const event of sseJsonStream<GoogleResponse>(stream)) {
        const chunk = event.data
        if (chunk.error) {
          throw new APICallError(chunk.error.message ?? "Google stream error", {
            url: "",
            provider: this.provider,
            modelId: this.modelId,
            statusCode: chunk.error.code,
            isRetryable: false,
          })
        }
        if (chunk.usageMetadata) usage.set(mapGoogleUsage(chunk.usageMetadata))
        if (chunk.responseId) queue.push({ type: "response-metadata", id: chunk.responseId, modelId: chunk.modelVersion ?? this.modelId })
        const candidate = chunk.candidates?.[0]
        if (!candidate) continue
        if (candidate.finishReason) finishRaw = candidate.finishReason
        for (const part of candidate.content?.parts ?? []) {
          if (part.functionCall) {
            const id = `call_${toolIndex++}_${part.functionCall.name}`
            const args = JSON.stringify(part.functionCall.args ?? {})
            queue.push({ type: "tool-input-start", id, toolName: part.functionCall.name })
            queue.push({ type: "tool-input-delta", id, delta: args })
            queue.push({ type: "tool-input-end", id })
            queue.push({ type: "tool-call", toolCallId: id, toolName: part.functionCall.name, input: (part.functionCall.args ?? {}) as JSONValue })
            continue
          }
          if (typeof part.text !== "string" || part.text.length === 0) continue
          if (part.thought) {
            if (!reasoningOpen) {
              queue.push({ type: "reasoning-start", id: "reasoning-0" })
              reasoningOpen = true
            }
            queue.push({ type: "reasoning-delta", id: "reasoning-0", delta: part.text })
          } else {
            if (!textOpen) {
              queue.push({ type: "text-start", id: "text-0" })
              textOpen = true
            }
            queue.push({ type: "text-delta", id: "text-0", delta: part.text })
          }
        }
        for (const grounding of candidate.groundingMetadata?.groundingChunks ?? []) {
          if (grounding.web?.uri) {
            queue.push({ type: "source", id: `source-${grounding.web.uri}`, sourceType: "url", url: grounding.web.uri, title: grounding.web.title })
          }
        }
      }
      if (textOpen) queue.push({ type: "text-end", id: "text-0" })
      if (reasoningOpen) queue.push({ type: "reasoning-end", id: "reasoning-0" })
      let finishReason = mapGoogleFinishReason(finishRaw)
      if (finishReason.unified === "stop" && toolIndex > 0) finishReason = { unified: "tool-calls", raw: finishRaw }
      queue.push({ type: "finish", finishReason, usage: usage.snapshot() })
      queue.close()
    } catch (error) {
      queue.push({ type: "error", error })
      queue.fail(error)
    }
  }

  /** Exact prompt token count via the :countTokens endpoint. */
  async countTokens(options: LanguageModelCallOptions): Promise<number> {
    const warnings: CallWarning[] = []
    const body = this.buildBody(options, warnings)
    const { data } = await this.config.http.postJson<{ totalTokens?: number }>(
      this.path("countTokens"),
      { contents: body.contents, ...(body.systemInstruction ? { systemInstruction: body.systemInstruction } : {}), ...(body.tools ? { tools: body.tools } : {}) } as unknown as JSONValue,
      { modelId: this.modelId },
    )
    return data.totalTokens ?? 0
  }
}

export class GoogleEmbeddingModel implements EmbeddingModel {
  readonly specificationVersion = "own-v1" as const
  readonly provider: string
  readonly modelId: string
  readonly maxEmbeddingsPerCall = 100
  readonly supportsParallelCalls = true
  private readonly config: GoogleModelConfig

  constructor(config: GoogleModelConfig) {
    this.provider = config.providerId
    this.modelId = config.modelId
    this.config = config
  }

  async doEmbed(options: EmbeddingCallOptions): Promise<EmbeddingResult> {
    if (options.values.length === 0) return { embeddings: [], usage: { tokens: 0 }, response: {}, warnings: [] }
    const model = `models/${normalizeModelPath(this.modelId)}`
    const { data, response } = await this.config.http.postJson<{
      embeddings?: Array<{ values?: number[] }>
      usageMetadata?: { promptTokenCount?: number }
      error?: { message?: string }
    }>(
      `/models/${encodeURIComponent(normalizeModelPath(this.modelId))}:batchEmbedContents`,
      {
        requests: options.values.map((value) => ({ model, content: { parts: [{ text: value }] } })),
        ...(options.providerOptions?.google ?? {}),
      } as unknown as JSONValue,
      { signal: options.abortSignal, headers: options.headers, modelId: this.modelId },
    )
    if (data.error) {
      throw new APICallError(data.error.message ?? "Google embedding error", { url: response.url, provider: this.provider, modelId: this.modelId, isRetryable: false })
    }
    return {
      embeddings: (data.embeddings ?? []).map((entry) => entry.values ?? []),
      usage: { tokens: data.usageMetadata?.promptTokenCount ?? 0 },
      response: { headers: response.headers, modelId: this.modelId, body: data as unknown as JSONValue },
      warnings: [],
    }
  }
}
