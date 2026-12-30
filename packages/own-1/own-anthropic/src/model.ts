// Copyright (c) 2026 onelpawarai. All rights reserved.

import type {
  AssistantContentPart,
  CallWarning,
  JSONValue,
  LanguageModel,
  LanguageModelCallOptions,
  LanguageModelGenerateResult,
  LanguageModelStreamPart,
  LanguageModelUsage,
} from "@zyraxon-ai/own-provider"
import { APICallError, mapFinishReason, normalizeUsage } from "@zyraxon-ai/own-provider"
import {
  ToolCallAccumulator,
  UsageAccumulator,
  createAsyncQueue,
  parsePartialJson,
  parseSSEStream,
  type HttpClient,
} from "@zyraxon-ai/own-provider-utils"
import type { AnthropicContentBlock, AnthropicRequestBody } from "./convert.ts"
import { buildAnthropicBody } from "./convert.ts"

export interface AnthropicResponse {
  id?: string
  type?: string
  role?: string
  model?: string
  content?: AnthropicContentBlock[]
  stop_reason?: string | null
  stop_sequence?: string | null
  usage?: {
    input_tokens?: number
    output_tokens?: number
    cache_creation_input_tokens?: number
    cache_read_input_tokens?: number
    server_tool_use?: { web_search_requests?: number }
  }
  error?: { type?: string; message?: string }
}

export interface AnthropicModelConfig {
  providerId: string
  modelId: string
  http: HttpClient
  defaultMaxTokens: number
  sendReasoning: boolean
  cacheControl?: boolean
  thinkingBudgetTokens?: number
  betaFeatures?: string[]
}

export function mapAnthropicUsage(usage: AnthropicResponse["usage"]): LanguageModelUsage {
  if (!usage) return {}
  const cached = usage.cache_read_input_tokens ?? 0
  const cacheWrite = usage.cache_creation_input_tokens ?? 0
  const input = (usage.input_tokens ?? 0) + cached + cacheWrite
  return normalizeUsage({
    inputTokens: input,
    outputTokens: usage.output_tokens,
    cachedInputTokens: cached,
    cacheWriteInputTokens: cacheWrite,
    raw: usage as unknown as JSONValue as never,
  })
}

function mapStopReason(reason: string | null | undefined): { unified: ReturnType<typeof mapFinishReason>["unified"]; raw?: string } {
  if (!reason) return { unified: "unknown" }
  switch (reason) {
    case "end_turn":
    case "stop_sequence":
      return mapFinishReason("stop")
    case "max_tokens":
      return mapFinishReason("length")
    case "tool_use":
      return mapFinishReason("tool_use")
    case "refusal":
      return mapFinishReason("content_filter")
    case "pause_turn":
      return { unified: "other", raw: reason }
    default:
      return mapFinishReason(reason)
  }
}

function blocksToContent(blocks: AnthropicContentBlock[]): AssistantContentPart[] {
  const content: AssistantContentPart[] = []
  for (const block of blocks) {
    switch (block.type) {
      case "text":
        if (block.text.length > 0) content.push({ type: "text", text: block.text })
        break
      case "thinking":
        content.push({ type: "reasoning", text: block.thinking, signature: block.signature })
        break
      case "redacted_thinking":
        content.push({ type: "reasoning", text: "", providerOptions: { anthropic: { redacted: block.data } } })
        break
      case "tool_use":
        content.push({ type: "tool-call", toolCallId: block.id, toolName: block.name, input: block.input })
        break
      case "tool_result":
        break
      default: {
        const maybeCitation = block as unknown as { type: string; url?: string; title?: string; source?: string }
        if (maybeCitation.url) {
          content.push({ type: "source", id: `source-${content.length}`, sourceType: "url", url: maybeCitation.url, title: maybeCitation.title })
        }
      }
    }
  }
  return content
}

export class AnthropicLanguageModel implements LanguageModel {
  readonly specificationVersion = "own-v1" as const
  readonly provider: string
  readonly modelId: string
  readonly supportedUrls = { "image/*": [/^https?:\/\/.+/], "application/pdf": [/^https?:\/\/.+/] }
  private readonly config: AnthropicModelConfig

  constructor(config: AnthropicModelConfig) {
    this.provider = config.providerId
    this.modelId = config.modelId
    this.config = config
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      "anthropic-version": "2023-06-01",
      ...(this.config.betaFeatures && this.config.betaFeatures.length > 0 ? { "anthropic-beta": this.config.betaFeatures.join(",") } : {}),
      ...(extra ?? {}),
    }
  }

  async doGenerate(options: LanguageModelCallOptions): Promise<LanguageModelGenerateResult> {
    const warnings: CallWarning[] = []
    const body = buildAnthropicBody(
      this.modelId,
      options,
      {
        defaultMaxTokens: this.config.defaultMaxTokens,
        sendReasoning: this.config.sendReasoning,
        cacheControl: this.config.cacheControl,
        thinkingBudgetTokens: this.config.thinkingBudgetTokens,
      },
      false,
      warnings,
    )
    const { data, response } = await this.config.http.postJson<AnthropicResponse>("/messages", body as unknown as JSONValue, {
      signal: options.abortSignal,
      headers: this.headers(options.headers),
      modelId: this.modelId,
    })
    if (data.error) {
      throw new APICallError(data.error.message ?? "Anthropic error", {
        url: response.url,
        provider: this.provider,
        modelId: this.modelId,
        responseBody: JSON.stringify(data.error),
        isRetryable: false,
      })
    }

    const content = blocksToContent(data.content ?? [])
    let finishReason = mapStopReason(data.stop_reason)
    if (content.some((part) => part.type === "tool-call") && finishReason.unified === "stop") finishReason = { unified: "tool-calls", raw: data.stop_reason ?? undefined }

    return {
      content,
      finishReason,
      usage: mapAnthropicUsage(data.usage),
      request: { body: body as unknown as JSONValue },
      response: {
        id: data.id,
        modelId: data.model ?? this.modelId,
        headers: response.headers,
        body: data as unknown as JSONValue,
      },
      warnings,
    }
  }

  async doStream(options: LanguageModelCallOptions): Promise<{ stream: ReadableStream<LanguageModelStreamPart> }> {
    const warnings: CallWarning[] = []
    const body = buildAnthropicBody(
      this.modelId,
      options,
      {
        defaultMaxTokens: this.config.defaultMaxTokens,
        sendReasoning: this.config.sendReasoning,
        cacheControl: this.config.cacheControl,
        thinkingBudgetTokens: this.config.thinkingBudgetTokens,
      },
      true,
      warnings,
    )
    const response = await this.config.http.stream("/messages", body as unknown as JSONValue, {
      signal: options.abortSignal,
      headers: this.headers({ accept: "text/event-stream", ...(options.headers ?? {}) }),
      modelId: this.modelId,
    })
    if (!response.body) throw new APICallError("Anthropic stream had no body", { url: response.url, provider: this.provider, modelId: this.modelId })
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
    const toolCalls = new ToolCallAccumulator()
    const blockTypes = new Map<number, { type: string; id?: string; signature?: string }>()
    const openTools = new Set<string>()
    let finishRaw: string | undefined

    queue.push({ type: "stream-start", warnings })
    try {
      for await (const event of parseSSEStream(stream)) {
        const type = event.event ?? ""
        const data = event.data.trim().length > 0 ? (JSON.parse(event.data) as Record<string, never>) : ({} as Record<string, never>)
        switch (type) {
          case "message_start": {
            const message = (data.message ?? {}) as unknown as AnthropicResponse
            queue.push({ type: "response-metadata", id: message.id, modelId: message.model ?? this.modelId })
            usage.add(mapAnthropicUsage(message.usage))
            break
          }
          case "content_block_start": {
            const index = Number(data.index ?? 0)
            const block = (data.content_block ?? {}) as unknown as AnthropicContentBlock
            blockTypes.set(index, { type: block.type })
            if (block.type === "text") queue.push({ type: "text-start", id: `text-${index}` })
            else if (block.type === "thinking") queue.push({ type: "reasoning-start", id: `reasoning-${index}` })
            else if (block.type === "tool_use") {
              const key = toolCalls.add({ id: block.id, name: block.name, index })
              openTools.add(key)
              queue.push({ type: "tool-input-start", id: key, toolName: block.name })
            }
            break
          }
          case "content_block_delta": {
            const index = Number(data.index ?? 0)
            const delta = (data.delta ?? {}) as { type?: string; text?: string; partial_json?: string; thinking?: string; signature?: string }
            if (delta.type === "text_delta" && delta.text) queue.push({ type: "text-delta", id: `text-${index}`, delta: delta.text })
            else if (delta.type === "thinking_delta" && delta.thinking) queue.push({ type: "reasoning-delta", id: `reasoning-${index}`, delta: delta.thinking })
            else if (delta.type === "signature_delta" && delta.signature) {
              const entry = blockTypes.get(index)
              if (entry) entry.signature = delta.signature
            } else if (delta.type === "input_json_delta" && delta.partial_json) {
              const entry = blockTypes.get(index)
              const key = toolCalls.add({ id: entry?.id, index, argumentsDelta: delta.partial_json })
              queue.push({ type: "tool-input-delta", id: key, delta: delta.partial_json })
            }
            break
          }
          case "content_block_stop": {
            const index = Number(data.index ?? 0)
            const entry = blockTypes.get(index)
            if (!entry) break
            if (entry.type === "text") queue.push({ type: "text-end", id: `text-${index}` })
            else if (entry.type === "thinking") {
              queue.push({
                type: "reasoning-end",
                id: `reasoning-${index}`,
                providerMetadata: entry.signature ? { anthropic: { signature: entry.signature } } : undefined,
              })
            }
            break
          }
          case "message_delta": {
            const delta = (data.delta ?? {}) as { stop_reason?: string }
            if (delta.stop_reason) finishRaw = delta.stop_reason
            const deltaUsage = (data.usage ?? {}) as AnthropicResponse["usage"]
            if (deltaUsage?.output_tokens !== undefined) usage.add({ outputTokens: deltaUsage.output_tokens })
            break
          }
          case "error": {
            const error = (data.error ?? {}) as { message?: string; type?: string }
            throw new APICallError(error.message ?? "Anthropic stream error", {
              url: "",
              provider: this.provider,
              modelId: this.modelId,
              isRetryable: error.type === "overloaded_error",
              code: error.type,
            })
          }
          default:
            break
        }
      }

      for (const key of openTools) queue.push({ type: "tool-input-end", id: key })
      const calls = toolCalls.finish()
      for (const call of calls) queue.push({ type: "tool-call", toolCallId: call.toolCallId, toolName: call.toolName, input: call.input })
      let finishReason = mapStopReason(finishRaw)
      if (calls.length > 0 && finishReason.unified === "stop") finishReason = { unified: "tool-calls", raw: finishRaw }
      queue.push({ type: "finish", finishReason, usage: usage.snapshot() })
      queue.close()
    } catch (error) {
      queue.push({ type: "error", error })
      queue.fail(error)
    }
  }

  /** Exact prompt token count using Anthropic's count_tokens endpoint. */
  async countTokens(options: LanguageModelCallOptions): Promise<number> {
    const warnings: CallWarning[] = []
    const body = buildAnthropicBody(
      this.modelId,
      options,
      { defaultMaxTokens: this.config.defaultMaxTokens, sendReasoning: this.config.sendReasoning },
      false,
      warnings,
    )
    const { messages, system, tools } = body
    const { data } = await this.config.http.postJson<{ input_tokens?: number }>(
      "/messages/count_tokens",
      { model: this.modelId, messages, ...(system ? { system } : {}), ...(tools ? { tools } : {}) } as unknown as JSONValue,
      { headers: this.headers(), modelId: this.modelId },
    )
    return data.input_tokens ?? 0
  }
}

export { parsePartialJson }
export type { AnthropicRequestBody }
