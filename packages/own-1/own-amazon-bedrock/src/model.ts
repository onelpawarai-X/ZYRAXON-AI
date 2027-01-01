// Copyright (c) 2027 onelpawarai. All rights reserved.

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
import { APICallError, normalizeUsage } from "@zyraxon-ai/own-provider"
import {
  ToolCallAccumulator,
  UsageAccumulator,
  createAsyncQueue,
  decodeAwsEventStream,
  eventStreamPayloadText,
  type HttpClient,
} from "@zyraxon-ai/own-provider-utils"
import type { BedrockContentBlock } from "./convert.ts"
import { buildConverseBody, mapBedrockStopReason } from "./convert.ts"

export interface BedrockUsage {
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  cacheReadInputTokens?: number
  cacheWriteInputTokens?: number
}

export interface BedrockConverseResponse {
  output?: { message?: { role?: string; content?: BedrockContentBlock[] } }
  stopReason?: string
  usage?: BedrockUsage
  metrics?: { latencyMs?: number }
  message?: string
}

export function mapBedrockUsage(usage: BedrockUsage | undefined): LanguageModelUsage {
  if (!usage) return {}
  return normalizeUsage({
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
    cachedInputTokens: usage.cacheReadInputTokens,
    cacheWriteInputTokens: usage.cacheWriteInputTokens,
  })
}

export interface BedrockModelConfig {
  providerId: string
  modelId: string
  http: HttpClient
  baseURL: string
}

function encodeModelId(modelId: string): string {
  return encodeURIComponent(modelId).replace(/%3A/g, ":")
}

export class BedrockLanguageModel implements LanguageModel {
  readonly specificationVersion = "own-v1" as const
  readonly provider: string
  readonly modelId: string
  readonly supportedUrls = { "image/*": [/^https?:\/\/.+/], "application/pdf": [/^https?:\/\/.+/] }
  private readonly config: BedrockModelConfig

  constructor(config: BedrockModelConfig) {
    this.provider = config.providerId
    this.modelId = config.modelId
    this.config = config
  }

  private path(suffix: "converse" | "converse-stream"): string {
    return `/model/${encodeModelId(this.modelId)}/${suffix}`
  }

  async doGenerate(options: LanguageModelCallOptions): Promise<LanguageModelGenerateResult> {
    const warnings: CallWarning[] = []
    const body = buildConverseBody(options, warnings)
    const { data, response } = await this.config.http.postJson<BedrockConverseResponse>(this.path("converse"), body as unknown as JSONValue, {
      signal: options.abortSignal,
      headers: options.headers,
      modelId: this.modelId,
    })
    if (data.message) {
      throw new APICallError(data.message, { url: response.url, provider: this.provider, modelId: this.modelId, responseBody: JSON.stringify(data), isRetryable: false })
    }

    const content: AssistantContentPart[] = []
    for (const block of data.output?.message?.content ?? []) {
      if (typeof block.text === "string" && block.text.length > 0) content.push({ type: "text", text: block.text })
      if (block.reasoningContent?.reasoningText) {
        content.push({ type: "reasoning", text: block.reasoningContent.reasoningText.text, signature: block.reasoningContent.reasoningText.signature })
      }
      if (block.toolUse) {
        content.push({ type: "tool-call", toolCallId: block.toolUse.toolUseId, toolName: block.toolUse.name, input: block.toolUse.input })
      }
    }

    let finishReason = mapBedrockStopReason(data.stopReason)
    if (content.some((part) => part.type === "tool-call") && finishReason.unified === "stop") finishReason = { unified: "tool-calls", raw: data.stopReason }

    return {
      content,
      finishReason,
      usage: mapBedrockUsage(data.usage),
      request: { body: body as unknown as JSONValue },
      response: { headers: response.headers, body: data as unknown as JSONValue, modelId: this.modelId },
      warnings,
    }
  }

  async doStream(options: LanguageModelCallOptions): Promise<{ stream: ReadableStream<LanguageModelStreamPart> }> {
    const warnings: CallWarning[] = []
    const body = buildConverseBody(options, warnings)
    const response = await this.config.http.stream(this.path("converse-stream"), body as unknown as JSONValue, {
      signal: options.abortSignal,
      headers: { accept: "application/vnd.amazon.eventstream", ...(options.headers ?? {}) },
      modelId: this.modelId,
    })
    if (!response.body) throw new APICallError("Bedrock stream had no body", { url: response.url, provider: this.provider, modelId: this.modelId })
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
    let reasoningOpen = false
    let finishRaw: string | undefined

    queue.push({ type: "stream-start", warnings })
    try {
      for await (const message of decodeAwsEventStream(body)) {
        const eventType = (message.headers[":event-type"] as { value?: string } | undefined)?.value ?? ""
        const payload = eventStreamPayloadText(message)
        if (eventType === "messageStart") {
          queue.push({ type: "response-metadata", modelId: this.modelId })
          continue
        }
        if (eventType === "contentBlockStart") {
          const data = JSON.parse(payload) as { contentBlockIndex?: number; start?: { toolUse?: { toolUseId?: string; name?: string } } }
          const toolUse = data.start?.toolUse
          if (toolUse?.name) {
            const key = toolCalls.add({ id: toolUse.toolUseId, name: toolUse.name, index: data.contentBlockIndex })
            openTools.add(key)
            queue.push({ type: "tool-input-start", id: key, toolName: toolUse.name })
          }
          continue
        }
        if (eventType === "contentBlockDelta") {
          const data = JSON.parse(payload) as {
            contentBlockIndex?: number
            delta?: { text?: string; toolUse?: { input?: string }; reasoningContent?: { text?: string; signature?: string } }
          }
          if (data.delta?.text) {
            if (!textOpen) {
              queue.push({ type: "text-start", id: "text-0" })
              textOpen = true
            }
            queue.push({ type: "text-delta", id: "text-0", delta: data.delta.text })
          }
          if (data.delta?.reasoningContent?.text) {
            if (!reasoningOpen) {
              queue.push({ type: "reasoning-start", id: "reasoning-0" })
              reasoningOpen = true
            }
            queue.push({ type: "reasoning-delta", id: "reasoning-0", delta: data.delta.reasoningContent.text })
          }
          if (data.delta?.toolUse?.input) {
            const key = toolCalls.add({ index: data.contentBlockIndex, argumentsDelta: data.delta.toolUse.input })
            queue.push({ type: "tool-input-delta", id: key, delta: data.delta.toolUse.input })
          }
          continue
        }
        if (eventType === "messageStop") {
          const data = JSON.parse(payload) as { stopReason?: string }
          finishRaw = data.stopReason
          continue
        }
        if (eventType === "metadata") {
          const data = JSON.parse(payload) as { usage?: BedrockUsage }
          if (data.usage) usage.set(mapBedrockUsage(data.usage))
          continue
        }
      }

      if (textOpen) queue.push({ type: "text-end", id: "text-0" })
      if (reasoningOpen) queue.push({ type: "reasoning-end", id: "reasoning-0" })
      for (const key of openTools) queue.push({ type: "tool-input-end", id: key })
      const calls = toolCalls.finish()
      for (const call of calls) queue.push({ type: "tool-call", toolCallId: call.toolCallId, toolName: call.toolName, input: call.input })
      let finishReason = mapBedrockStopReason(finishRaw)
      if (calls.length > 0 && finishReason.unified === "stop") finishReason = { unified: "tool-calls", raw: finishRaw }
      queue.push({ type: "finish", finishReason, usage: usage.snapshot() })
      queue.close()
    } catch (error) {
      queue.push({ type: "error", error })
      queue.fail(error)
    }
  }
}
