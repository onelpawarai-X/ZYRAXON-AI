// Copyright (c) 2027 onelpawarai. All rights reserved.

import type {
  CallWarning,
  JSONValue,
  LanguageModel,
  LanguageModelCallOptions,
  LanguageModelGenerateResult,
  LanguageModelStreamPart,
  LanguageModelUsage,
  AssistantContentPart,
} from "@zyraxon-ai/own-provider"
import { APICallError, mapFinishReason, normalizeUsage } from "@zyraxon-ai/own-provider"
import {
  HttpClient,
  ToolCallAccumulator,
  UsageAccumulator,
  createAsyncQueue,
  parsePartialJson,
  sseJsonStream,
  type Logger,
  type MetricsSink,
  type ResponseCache,
  type RetryOptions,
  type RateLimiter,
  type FetchLike,
} from "@zyraxon-ai/own-provider-utils"
import type { OpenAICompatibleConfig } from "./config.ts"
import { OPENAI_COMPATIBLE_DEFAULTS } from "./config.ts"
import { annotationsToSources, buildRequestBody, contentToText, mapUsage } from "./convert.ts"
import type { OpenAIChatChunk, OpenAIChatResponse, OpenAIChoice, OpenAIChoiceMessage } from "./types.ts"

export interface ChatModelDeps {
  providerId: string
  modelId: string
  config: OpenAICompatibleConfig
  http: HttpClient
}

export class OpenAICompatibleChatModel implements LanguageModel {
  readonly specificationVersion = "own-v1" as const
  readonly provider: string
  readonly modelId: string
  readonly supportedUrls: Record<string, RegExp[]> = {
    "image/*": [/^https?:\/\/.+/],
    "audio/*": [/^https?:\/\/.+/],
  }
  private readonly config: OpenAICompatibleConfig
  private readonly http: HttpClient

  constructor(deps: ChatModelDeps) {
    this.provider = deps.providerId
    this.modelId = deps.modelId
    this.config = deps.config
    this.http = deps.http
  }

  private get chatPath(): string {
    const configured = this.config.chatPath
    if (typeof configured === "function") return configured(this.modelId)
    return configured ?? OPENAI_COMPATIBLE_DEFAULTS.chatPath
  }

  async doGenerate(options: LanguageModelCallOptions): Promise<LanguageModelGenerateResult> {
    const warnings: CallWarning[] = []
    const body = buildRequestBody(this.modelId, options, this.config, {}, warnings)
    const { data, response } = await this.http.postJson<OpenAIChatResponse>(this.chatPath, body as unknown as JSONValue, {
      signal: options.abortSignal,
      headers: options.headers,
      modelId: this.modelId,
    })

    if (data.error) {
      throw new APICallError(data.error.message ?? "Provider returned an error", {
        url: response.url,
        statusCode: 200,
        responseBody: JSON.stringify(data.error),
        provider: this.provider,
        modelId: this.modelId,
        isRetryable: false,
      })
    }

    const choice = data.choices?.[0]
    const message: OpenAIChoiceMessage = choice?.message ?? { role: "assistant" }
    const content: AssistantContentPart[] = []

    const reasoning = message.reasoning_content ?? message.reasoning
    if (reasoning) content.push({ type: "reasoning", text: reasoning })

    const text = contentToText(message.content)
    if (text.length > 0) content.push({ type: "text", text })
    if (message.refusal) content.push({ type: "text", text: message.refusal, providerOptions: { [this.provider]: { refusal: true } } })

    for (const source of annotationsToSources(message.annotations)) content.push(source)
    const topLevelCitations = (data as unknown as { citations?: unknown }).citations
    if (Array.isArray(topLevelCitations)) {
      topLevelCitations.forEach((citation, index) => {
        if (typeof citation === "string") content.push({ type: "source", id: `citation-${index}`, sourceType: "url", url: citation })
      })
    }

    for (const toolCall of message.tool_calls ?? []) {
      const name = toolCall.function?.name
      if (!name) continue
      const parsed = parsePartialJson<JSONValue>(toolCall.function?.arguments ?? "{}")
      content.push({
        type: "tool-call",
        toolCallId: toolCall.id ?? `call_${content.length}`,
        toolName: name,
        input: (parsed.value ?? {}) as JSONValue,
      })
    }

    let finishReason = mapFinishReason(choice?.finish_reason ?? undefined)
    if (content.some((part) => part.type === "tool-call") && finishReason.unified === "stop") finishReason = { unified: "tool-calls", raw: choice?.finish_reason ?? undefined }

    const usage: LanguageModelUsage = normalizeUsage(mapUsage(data.usage))
    const transformed = this.config.transformResponse ? this.config.transformResponse(data as unknown as Record<string, unknown>, { modelId: this.modelId }) : undefined

    return {
      content,
      finishReason,
      usage,
      request: { body: body as unknown as JSONValue },
      response: {
        id: data.id,
        timestamp: data.created ? new Date(data.created * 1000) : undefined,
        modelId: data.model ?? this.modelId,
        headers: response.headers,
        body: (transformed ?? data) as unknown as JSONValue,
      },
      warnings,
    }
  }

  async doStream(options: LanguageModelCallOptions): Promise<{ stream: ReadableStream<LanguageModelStreamPart> }> {
    const warnings: CallWarning[] = []
    const body = buildRequestBody(this.modelId, options, this.config, { stream: true }, warnings)
    const response = await this.http.stream(this.chatPath, body as unknown as JSONValue, {
      signal: options.abortSignal,
      headers: { accept: "text/event-stream", ...(options.headers ?? {}) },
      modelId: this.modelId,
    })
    if (!response.body) throw new APICallError("Streaming response had no body", { url: response.url, provider: this.provider, modelId: this.modelId })

    const queue = createAsyncQueue<LanguageModelStreamPart>()
    void this.pump(response.body, queue, warnings, options)
    return { stream: queue.toReadableStream() }
  }

  private async pump(
    body: ReadableStream<Uint8Array>,
    queue: ReturnType<typeof createAsyncQueue<LanguageModelStreamPart>>,
    warnings: CallWarning[],
    options: LanguageModelCallOptions,
  ): Promise<void> {
    const toolCalls = new ToolCallAccumulator()
    const usage = new UsageAccumulator()
    let textOpen = false
    let reasoningOpen = false
    let finishRaw: string | undefined
    let startedToolIds = new Set<string>()

    queue.push({ type: "stream-start", warnings })

    const closeText = () => {
      if (!textOpen) return
      queue.push({ type: "text-end", id: "text-0" })
      textOpen = false
    }
    const closeReasoning = () => {
      if (!reasoningOpen) return
      queue.push({ type: "reasoning-end", id: "reasoning-0" })
      reasoningOpen = false
    }

    try {
      for await (const event of sseJsonStream<OpenAIChatChunk>(body)) {
        const chunk = event.data
        if (options.includeRawChunks) queue.push({ type: "raw", rawValue: chunk as unknown as JSONValue })
        if (chunk.error) throw new APICallError(chunk.error.message ?? "Stream error", { url: "", provider: this.provider, modelId: this.modelId, isRetryable: false })
        if (chunk.id) queue.push({ type: "response-metadata", id: chunk.id, modelId: chunk.model ?? this.modelId, timestamp: chunk.created ? new Date(chunk.created * 1000) : undefined })
        if (chunk.usage) usage.set(mapUsage(chunk.usage))
        const chunkCitations = (chunk as unknown as { citations?: unknown }).citations
        if (Array.isArray(chunkCitations)) {
          chunkCitations.forEach((citation, index) => {
            if (typeof citation === "string") queue.push({ type: "source", id: `citation-${index}`, sourceType: "url", url: citation })
          })
        }

        const choice = chunk.choices?.[0]
        if (!choice) continue
        const delta: NonNullable<OpenAIChoice["delta"]> = choice.delta ?? { role: "assistant" }

        const reasoningDelta = delta.reasoning_content ?? delta.reasoning
        if (reasoningDelta) {
          if (!reasoningOpen) {
            queue.push({ type: "reasoning-start", id: "reasoning-0" })
            reasoningOpen = true
          }
          queue.push({ type: "reasoning-delta", id: "reasoning-0", delta: reasoningDelta })
        }

        const textDelta = contentToText(delta.content)
        if (textDelta.length > 0) {
          if (!textOpen) {
            queue.push({ type: "text-start", id: "text-0" })
            textOpen = true
          }
          queue.push({ type: "text-delta", id: "text-0", delta: textDelta })
        }

        for (const toolDelta of delta.tool_calls ?? []) {
          const key = toolCalls.add({
            index: toolDelta.index,
            id: toolDelta.id,
            name: toolDelta.function?.name,
            argumentsDelta: toolDelta.function?.arguments,
          })
          if (toolDelta.function?.name && !startedToolIds.has(key)) {
            startedToolIds.add(key)
            queue.push({ type: "tool-input-start", id: key, toolName: toolDelta.function.name })
          }
          if (toolDelta.function?.arguments) queue.push({ type: "tool-input-delta", id: key, delta: toolDelta.function.arguments })
        }

        if (choice.finish_reason) finishRaw = choice.finish_reason
      }

      closeText()
      closeReasoning()
      for (const key of startedToolIds) queue.push({ type: "tool-input-end", id: key })
      const calls = toolCalls.finish()
      for (const call of calls) queue.push({ type: "tool-call", toolCallId: call.toolCallId, toolName: call.toolName, input: call.input })

      let finishReason = mapFinishReason(finishRaw)
      if (calls.length > 0 && finishReason.unified === "stop") finishReason = { unified: "tool-calls", raw: finishRaw }
      queue.push({ type: "finish", finishReason, usage: usage.snapshot() })
      queue.close()
    } catch (error) {
      queue.push({ type: "error", error })
      queue.fail(error)
    }
  }
}
