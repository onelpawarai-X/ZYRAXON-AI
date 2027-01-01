// Copyright (c) 2027 onelpawarai. All rights reserved.

/** LanguageModelV3 + EmbeddingModelV3 implementation over the OpenAI client. */

import type {
  EmbeddingModelV3,
  FinishReason,
  LanguageModelCallOptions,
  LanguageModelGenerateResult,
  LanguageModelStreamPart,
  LanguageModelStreamResult,
  LanguageModelV3,
  ProviderV3,
  Usage,
} from "@zyraxon-ai/own-ai"
import { OpenAIClient, type OpenAIClientOptions, type RequestOptions } from "./client.ts"
import {
  ToolCallAccumulator,
  mapFinishReason,
  mapUsage,
  parseToolArguments,
  toOpenAIMessages,
  toOpenAIResponseFormat,
  toOpenAIToolChoice,
  toOpenAITools,
  type OpenAIChatRequest,
} from "./chat.ts"

export interface OpenAIProviderSettings extends OpenAIClientOptions {
  name?: string
  /** Send `max_completion_tokens` instead of `max_tokens` (o-series/reasoning models). */
  useCompletionTokens?: boolean
  /** Provider-specific reasoning field on assistant messages (e.g. OpenRouter's `reasoning`). */
  extractReasoning?: (message: { reasoning_content?: string | null; reasoning?: string | null }) => string | undefined
  /** Provider-specific usage mapping, e.g. adding reported cost. */
  mapUsage?: (usage: Record<string, unknown> | null | undefined) => Usage
}

export class OpenAILanguageModel implements LanguageModelV3 {
  readonly specificationVersion = "v3" as const
  readonly provider: string
  readonly supportedUrls = { "image/*": [/^https?:\/\//, /^data:/] }

  constructor(
    readonly modelId: string,
    private readonly client: OpenAIClient,
    private readonly settings: OpenAIProviderSettings = {},
  ) {
    this.provider = settings.name ?? "openai"
  }

  private buildRequest(options: LanguageModelCallOptions): OpenAIChatRequest & { stream?: false } {
    const providerOptions = (options.providerOptions?.[this.provider] ?? {}) as Record<string, unknown>
    return {
      model: this.modelId,
      messages: toOpenAIMessages(options.prompt),
      tools: toOpenAITools(options.tools),
      tool_choice: toOpenAIToolChoice(options.toolChoice),
      temperature: options.temperature,
      top_p: options.topP,
      ...(options.maxOutputTokens === undefined
        ? {}
        : this.settings.useCompletionTokens
          ? { max_completion_tokens: options.maxOutputTokens }
          : { max_tokens: options.maxOutputTokens }),
      stop: options.stopSequences,
      seed: options.seed,
      presence_penalty: options.presencePenalty,
      frequency_penalty: options.frequencyPenalty,
      response_format: options.responseFormat ? toOpenAIResponseFormat(options.responseFormat) : undefined,
      ...providerOptions,
    }
  }

  private requestOptions(options: LanguageModelCallOptions): RequestOptions {
    return { signal: options.abortSignal, headers: options.headers }
  }

  async doGenerate(options: LanguageModelCallOptions): Promise<LanguageModelGenerateResult> {
    const request = this.buildRequest(options)
    const response = await this.client.chatCompletion(request, this.requestOptions(options))
    const choice = response.choices[0]
    const content: LanguageModelGenerateResult["content"] = []
    const reasoning = this.settings.extractReasoning
      ? this.settings.extractReasoning(choice?.message ?? {})
      : (choice?.message?.reasoning_content ?? undefined)
    if (reasoning) content.push({ type: "reasoning", text: reasoning })
    if (choice?.message?.content) content.push({ type: "text", text: choice.message.content })
    for (const call of choice?.message?.tool_calls ?? []) {
      content.push({
        type: "tool-call",
        toolCallId: call.id,
        toolName: call.function.name,
        input: parseToolArguments(call.function.arguments),
      })
    }
    return {
      content,
      finishReason: mapFinishReason(choice?.finish_reason),
      usage: this.settings.mapUsage
        ? this.settings.mapUsage(response.usage as Record<string, unknown> | undefined)
        : (mapUsage(response.usage) as Usage),
      request: { body: request },
      response: {
        id: response.id,
        modelId: response.model,
        timestamp: new Date(response.created * 1000),
      },
      providerMetadata: response.system_fingerprint ? { [this.provider]: { systemFingerprint: response.system_fingerprint } } : undefined,
    }
  }

  async doStream(options: LanguageModelCallOptions): Promise<LanguageModelStreamResult> {
    const request = this.buildRequest(options)
    const chunks = this.client.streamChat(request, this.requestOptions(options))
    const self = this
    let finishReason: FinishReason = "unknown"
    let usage: Usage = {}
    let textId = "text-0"
    let reasoningId = "reasoning-0"
    let textOpen = false
    let reasoningOpen = false

    const stream = new ReadableStream<LanguageModelStreamPart>({
      async start(controller) {
        const accumulator = new ToolCallAccumulator()
        const emittedToolInputs = new Set<number>()
        try {
          controller.enqueue({ type: "stream-start" })
          for await (const chunk of chunks) {
            if (chunk.id) controller.enqueue({ type: "response-metadata", id: chunk.id, modelId: chunk.model, timestamp: new Date(chunk.created * 1000) })
            if (chunk.usage)
              usage = self.settings.mapUsage
                ? self.settings.mapUsage(chunk.usage as Record<string, unknown>)
                : (mapUsage(chunk.usage) as Usage)
            const choice = chunk.choices[0]
            if (!choice) continue
            const delta = choice.delta
            const reasoningDelta = delta
              ? self.settings.extractReasoning
                ? self.settings.extractReasoning(delta as { reasoning_content?: string | null; reasoning?: string | null })
                : (delta.reasoning_content ?? undefined)
              : undefined
            if (reasoningDelta) {
              if (!reasoningOpen) {
                controller.enqueue({ type: "reasoning-start", id: reasoningId })
                reasoningOpen = true
              }
              controller.enqueue({ type: "reasoning-delta", id: reasoningId, delta: reasoningDelta })
            }
            if (delta?.content) {
              if (!textOpen) {
                controller.enqueue({ type: "text-start", id: textId })
                textOpen = true
              }
              controller.enqueue({ type: "text-delta", id: textId, delta: delta.content })
            }
            if (delta?.tool_calls) {
              for (const call of accumulator.push(delta.tool_calls)) {
                if (!emittedToolInputs.has(call.index)) {
                  emittedToolInputs.add(call.index)
                  controller.enqueue({
                    type: "tool-input-start",
                    id: call.id || `call-${call.index}`,
                    toolName: call.name,
                  })
                }
                const fragment = delta.tool_calls.find((entry) => entry.index === call.index)?.function?.arguments
                if (fragment)
                  controller.enqueue({ type: "tool-input-delta", id: call.id || `call-${call.index}`, delta: fragment })
              }
            }
            if (choice.finish_reason) finishReason = mapFinishReason(choice.finish_reason)
          }

          if (reasoningOpen) controller.enqueue({ type: "reasoning-end", id: reasoningId })
          if (textOpen) controller.enqueue({ type: "text-end", id: textId })
          for (const call of accumulator.finish()) {
            controller.enqueue({ type: "tool-input-end", id: call.id })
            controller.enqueue({
              type: "tool-call",
              toolCallId: call.id,
              toolName: call.name,
              input: call.arguments,
            })
          }
          controller.enqueue({ type: "finish", finishReason, usage })
          controller.close()
        } catch (error) {
          controller.enqueue({ type: "error", error })
          controller.close()
        }
      },
      cancel() {
        void self
      },
    })

    return { stream, request: { body: request } }
  }
}

export class OpenAIEmbeddingModel implements EmbeddingModelV3 {
  readonly specificationVersion = "v3" as const
  readonly provider: string
  readonly maxEmbeddingsPerCall = 2048

  constructor(
    readonly modelId: string,
    private readonly client: OpenAIClient,
    settings: OpenAIProviderSettings = {},
  ) {
    this.provider = settings.name ?? "openai"
  }

  async doEmbed(options: { values: string[]; abortSignal?: AbortSignal; headers?: Record<string, string> }) {
    const response = await this.client.embeddings.create(
      { model: this.modelId, input: options.values },
      { signal: options.abortSignal, headers: options.headers },
    )
    return {
      embeddings: response.data.sort((left, right) => left.index - right.index).map((entry) => entry.embedding),
      usage: { tokens: response.usage.prompt_tokens },
    }
  }
}

export interface OpenAIProvider extends ProviderV3 {
  readonly name: string
  readonly client: OpenAIClient
  chat(modelId: string): OpenAILanguageModel
  languageModel(modelId: string): OpenAILanguageModel
  embedding(modelId: string): OpenAIEmbeddingModel
  embeddingModel(modelId: string): OpenAIEmbeddingModel
  textEmbeddingModel(modelId: string): OpenAIEmbeddingModel
}

export function createOpenAI(settings: OpenAIProviderSettings = {}): OpenAIProvider {
  const client = new OpenAIClient(settings)
  const name = settings.name ?? "openai"
  return {
    name,
    client,
    chat: (modelId: string) => new OpenAILanguageModel(modelId, client, settings),
    languageModel: (modelId: string) => new OpenAILanguageModel(modelId, client, settings),
    embedding: (modelId: string) => new OpenAIEmbeddingModel(modelId, client, settings),
    embeddingModel: (modelId: string) => new OpenAIEmbeddingModel(modelId, client, settings),
    textEmbeddingModel: (modelId: string) => new OpenAIEmbeddingModel(modelId, client, settings),
  }
}
