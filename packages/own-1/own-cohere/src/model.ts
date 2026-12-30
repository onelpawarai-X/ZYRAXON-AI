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
import { APICallError, normalizeUsage } from "@zyraxon-ai/own-provider"
import {
  ToolCallAccumulator,
  UsageAccumulator,
  createAsyncQueue,
  parsePartialJson,
  sseJsonStream,
  type HttpClient,
} from "@zyraxon-ai/own-provider-utils"
import { buildCohereBody, mapCohereFinishReason } from "./convert.ts"

export interface CohereCitation {
  start?: number
  end?: number
  text?: string
  sources?: Array<{ type?: string; id?: string; url?: string; title?: string; document?: { title?: string; url?: string } }>
}

export interface CohereResponse {
  id?: string
  message?: {
    role?: string
    content?: Array<{ type: string; text?: string }>
    tool_calls?: Array<{ id?: string; type?: string; function?: { name?: string; arguments?: string } }>
    tool_plan?: string
    citations?: CohereCitation[]
  }
  finish_reason?: string
  usage?: { tokens?: { input_tokens?: number; output_tokens?: number }; billed_units?: { input_tokens?: number; output_tokens?: number } }
}

function mapCohereUsage(usage: CohereResponse["usage"]): LanguageModelUsage {
  if (!usage) return {}
  return normalizeUsage({
    inputTokens: usage.tokens?.input_tokens ?? usage.billed_units?.input_tokens,
    outputTokens: usage.tokens?.output_tokens ?? usage.billed_units?.output_tokens,
  })
}

function citationsToSources(citations: CohereCitation[] | undefined): AssistantContentPart[] {
  const sources: AssistantContentPart[] = []
  for (const citation of citations ?? []) {
    for (const source of citation.sources ?? []) {
      const url = source.url ?? source.document?.url
      if (!url) continue
      sources.push({
        type: "source",
        id: source.id ?? `source-${sources.length}`,
        sourceType: "url",
        url,
        title: source.title ?? source.document?.title,
      })
    }
  }
  return sources
}

export interface CohereModelConfig {
  providerId: string
  modelId: string
  http: HttpClient
}

export class CohereLanguageModel implements LanguageModel {
  readonly specificationVersion = "own-v1" as const
  readonly provider: string
  readonly modelId: string
  private readonly config: CohereModelConfig

  constructor(config: CohereModelConfig) {
    this.provider = config.providerId
    this.modelId = config.modelId
    this.config = config
  }

  async doGenerate(options: LanguageModelCallOptions): Promise<LanguageModelGenerateResult> {
    const warnings: CallWarning[] = []
    const body = buildCohereBody(this.modelId, options, false, warnings)
    const { data, response } = await this.config.http.postJson<CohereResponse>("/v2/chat", body as unknown as JSONValue, {
      signal: options.abortSignal,
      headers: options.headers,
      modelId: this.modelId,
    })

    const content: AssistantContentPart[] = []
    for (const part of data.message?.content ?? []) {
      if (part.type === "text" && part.text) content.push({ type: "text", text: part.text })
    }
    for (const call of data.message?.tool_calls ?? []) {
      if (!call.function?.name) continue
      const parsed = parsePartialJson<JSONValue>(call.function.arguments ?? "{}")
      content.push({
        type: "tool-call",
        toolCallId: call.id ?? `call_${content.length}`,
        toolName: call.function.name,
        input: (parsed.value ?? {}) as JSONValue,
      })
    }
    content.push(...citationsToSources(data.message?.citations))

    let finishReason = mapCohereFinishReason(data.finish_reason)
    if (content.some((part) => part.type === "tool-call") && finishReason.unified === "stop") finishReason = { unified: "tool-calls", raw: data.finish_reason }

    return {
      content,
      finishReason,
      usage: mapCohereUsage(data.usage),
      request: { body: body as unknown as JSONValue },
      response: { id: data.id, modelId: this.modelId, headers: response.headers, body: data as unknown as JSONValue },
      warnings,
    }
  }

  async doStream(options: LanguageModelCallOptions): Promise<{ stream: ReadableStream<LanguageModelStreamPart> }> {
    const warnings: CallWarning[] = []
    const body = buildCohereBody(this.modelId, options, true, warnings)
    const response = await this.config.http.stream("/v2/chat", body as unknown as JSONValue, {
      signal: options.abortSignal,
      headers: { accept: "text/event-stream", ...(options.headers ?? {}) },
      modelId: this.modelId,
    })
    if (!response.body) throw new APICallError("Cohere stream had no body", { url: response.url, provider: this.provider, modelId: this.modelId })
    const queue = createAsyncQueue<LanguageModelStreamPart>()
    void this.pump(response.body, queue, warnings)
    return { stream: queue.toReadableStream() }
  }

  private async pump(
    body: ReadableStream<Uint8Array>,
    queue: ReturnType<typeof createAsyncQueue<LanguageModelStreamPart>>,
    warnings: CallWarning[],
  ): Promise<void> {
    const usage = new UsageAccumulator()
    const toolCalls = new ToolCallAccumulator()
    const openTools = new Set<string>()
    let textOpen = false
    let finishRaw: string | undefined
    let responseId: string | undefined

    queue.push({ type: "stream-start", warnings })
    try {
      for await (const event of sseJsonStream<Record<string, unknown>>(body)) {
        const type = String(event.data.type ?? event.event ?? "")
        const delta = (event.data.delta ?? {}) as Record<string, never>
        if (type === "message-start") {
          const id = (event.data.id as string | undefined) ?? (delta.message_id as string | undefined)
          responseId = id
          queue.push({ type: "response-metadata", id, modelId: this.modelId })
          continue
        }
        if (type === "content-delta") {
          const text = (delta.message as { content?: { text?: string } } | undefined)?.content?.text
          if (text) {
            if (!textOpen) {
              queue.push({ type: "text-start", id: "text-0" })
              textOpen = true
            }
            queue.push({ type: "text-delta", id: "text-0", delta: text })
          }
          continue
        }
        if (type === "tool-call-start") {
          const toolCall = (delta.message as { tool_calls?: { id?: string; function?: { name?: string; arguments?: string } } } | undefined)?.tool_calls
          if (toolCall?.function?.name) {
            const key = toolCalls.add({
              id: toolCall.id,
              name: toolCall.function.name,
              index: event.data.index as number | undefined,
              argumentsDelta: toolCall.function.arguments,
            })
            openTools.add(key)
            queue.push({ type: "tool-input-start", id: key, toolName: toolCall.function.name })
            if (toolCall.function.arguments) queue.push({ type: "tool-input-delta", id: key, delta: toolCall.function.arguments })
          }
          continue
        }
        if (type === "tool-call-delta") {
          const args = (delta.message as { tool_calls?: { function?: { arguments?: string } } } | undefined)?.tool_calls?.function?.arguments
          if (args) {
            const key = toolCalls.add({ index: event.data.index as number | undefined, argumentsDelta: args })
            queue.push({ type: "tool-input-delta", id: key, delta: args })
          }
          continue
        }
        if (type === "citation-start") {
          const citation = (delta.message as { citations?: CohereCitation } | undefined)?.citations
          for (const source of citationsToSources(citation ? [citation] : [])) {
            if (source.type === "source" && source.url) queue.push({ type: "source", id: source.id ?? `source-${openTools.size}`, sourceType: "url", url: source.url, title: source.title })
          }
          continue
        }
        if (type === "message-end") {
          const messageDelta = (delta as { finish_reason?: string; usage?: CohereResponse["usage"] }).finish_reason
            ? (delta as { finish_reason?: string; usage?: CohereResponse["usage"] })
            : ((event.data.delta as { finish_reason?: string; usage?: CohereResponse["usage"] }) ?? {})
          if (messageDelta.finish_reason) finishRaw = messageDelta.finish_reason
          if (messageDelta.usage) usage.set(mapCohereUsage(messageDelta.usage))
          continue
        }
      }

      if (textOpen) queue.push({ type: "text-end", id: "text-0" })
      for (const key of openTools) queue.push({ type: "tool-input-end", id: key })
      const calls = toolCalls.finish()
      for (const call of calls) queue.push({ type: "tool-call", toolCallId: call.toolCallId, toolName: call.toolName, input: call.input })
      let finishReason = mapCohereFinishReason(finishRaw)
      if (calls.length > 0 && finishReason.unified === "stop") finishReason = { unified: "tool-calls", raw: finishRaw }
      queue.push({ type: "finish", finishReason, usage: usage.snapshot() })
      queue.close()
      void responseId
    } catch (error) {
      queue.push({ type: "error", error })
      queue.fail(error)
    }
  }
}

export class CohereEmbeddingModel implements EmbeddingModel {
  readonly specificationVersion = "own-v1" as const
  readonly provider: string
  readonly modelId: string
  readonly maxEmbeddingsPerCall = 96
  readonly supportsParallelCalls = true
  private readonly config: CohereModelConfig

  constructor(config: CohereModelConfig) {
    this.provider = config.providerId
    this.modelId = config.modelId
    this.config = config
  }

  async doEmbed(options: EmbeddingCallOptions): Promise<EmbeddingResult> {
    if (options.values.length === 0) return { embeddings: [], usage: { tokens: 0 }, response: {}, warnings: [] }
    const { data, response } = await this.config.http.postJson<{
      embeddings?: { float?: number[][] }
      meta?: { billed_units?: { input_tokens?: number } }
    }>(
      "/v2/embed",
      {
        model: this.modelId,
        texts: options.values,
        input_type: "search_document",
        embedding_types: ["float"],
        ...(options.providerOptions?.cohere ?? {}),
      } as unknown as JSONValue,
      { signal: options.abortSignal, headers: options.headers, modelId: this.modelId },
    )
    return {
      embeddings: data.embeddings?.float ?? [],
      usage: { tokens: data.meta?.billed_units?.input_tokens ?? 0 },
      response: { headers: response.headers, modelId: this.modelId, body: data as unknown as JSONValue },
      warnings: [],
    }
  }
}

export interface CohereRerankResult {
  results: Array<{ index: number; relevanceScore: number }>
  usage?: { tokens: number }
}

export async function cohereRerank(
  http: HttpClient,
  options: { model: string; query: string; documents: string[]; topN?: number; abortSignal?: AbortSignal },
): Promise<CohereRerankResult> {
  const { data } = await http.postJson<{
    results?: Array<{ index: number; relevance_score: number }>
    meta?: { billed_units?: { search_units?: number } }
  }>(
    "/v2/rerank",
    {
      model: options.model,
      query: options.query,
      documents: options.documents.map((text) => ({ text })),
      ...(options.topN !== undefined ? { top_n: options.topN } : {}),
    } as unknown as JSONValue,
    { signal: options.abortSignal, modelId: options.model },
  )
  return {
    results: (data.results ?? []).map((result) => ({ index: result.index, relevanceScore: result.relevance_score })),
    usage: data.meta?.billed_units?.search_units !== undefined ? { tokens: data.meta.billed_units.search_units } : undefined,
  }
}
