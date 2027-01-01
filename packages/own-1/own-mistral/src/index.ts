// Copyright (c) 2027 onelpawarai. All rights reserved.

import { APICallError, LoadSettingError, type JSONValue, type ModelInfo } from "@zyraxon-ai/own-provider"
import { sseJsonStream } from "@zyraxon-ai/own-provider-utils"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"

export const MISTRAL_BASE_URL = "https://api.mistral.ai/v1"

export const MISTRAL_MODELS: ModelInfo[] = [
  {
    id: "mistral-large-latest",
    name: "Mistral Large",
    contextWindow: 131072,
    pricing: { input: 2, output: 6, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true },
  },
  {
    id: "mistral-medium-latest",
    name: "Mistral Medium",
    contextWindow: 131072,
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true },
  },
  { id: "mistral-small-latest", name: "Mistral Small", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true } },
  { id: "open-mistral-nemo", name: "Mistral NeMo", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true } },
  { id: "codestral-latest", name: "Codestral", contextWindow: 262144, capabilities: { streaming: true, toolCalls: true } },
  { id: "pixtral-large-latest", name: "Pixtral Large", contextWindow: 131072, capabilities: { streaming: true, vision: true } },
  { id: "ministral-8b-latest", name: "Ministral 8B", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true } },
  { id: "mistral-embed", name: "Mistral Embed", type: "embedding" },
]

export interface MistralOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL">> {
  apiKey?: string
  baseURL?: string
}

export interface FimRequest {
  prompt: string
  suffix?: string
  maxTokens?: number
  temperature?: number
  stop?: string[]
  abortSignal?: AbortSignal
}

function envKey(): () => string {
  return () => {
    const value = process.env.MISTRAL_API_KEY
    if (!value) throw new LoadSettingError("Set MISTRAL_API_KEY or pass apiKey to createMistral()")
    return value
  }
}

export interface MistralProvider extends OpenAICompatibleProvider {
  /** Fill-in-the-middle completion (codestral) returning the raw text. */
  fimComplete(modelId: string, request: FimRequest): Promise<{ text: string; usage?: { inputTokens?: number; outputTokens?: number } }>
}

export function createMistral(options: MistralOptions = {}): MistralProvider {
  const { apiKey, baseURL, ...rest } = options
  const base = createOpenAICompatible({
    providerId: "mistral",
    name: "Mistral AI",
    baseURL: baseURL ?? MISTRAL_BASE_URL,
    apiKey: apiKey ?? envKey(),
    supportsStructuredOutputs: true,
    supportsImages: true,
    supportsSystemMessages: true,
    defaultEmbeddingModel: "mistral-embed",
    models: MISTRAL_MODELS,
    userAgent: "zyraxon-mistral",
    ...rest,
  })

  return Object.assign(base, {
    async fimComplete(modelId: string, request: FimRequest) {
      const body: JSONValue = {
        model: modelId,
        prompt: request.prompt,
        ...(request.suffix !== undefined ? { suffix: request.suffix } : {}),
        ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.stop ? { stop: request.stop } : {}),
      }
      const { data, response } = await base.client.postJson<{
        choices?: Array<{ message?: { content?: string } }>
        usage?: { prompt_tokens?: number; completion_tokens?: number }
      }>("/fim/completions", body, { signal: request.abortSignal, modelId })
      const text = data.choices?.[0]?.message?.content
      if (typeof text !== "string") {
        throw new APICallError("FIM response contained no completion", { url: response.url, provider: "mistral", modelId, isRetryable: false })
      }
      return { text, usage: { inputTokens: data.usage?.prompt_tokens, outputTokens: data.usage?.completion_tokens } }
    },
  }) as MistralProvider
}

export const mistral = createMistral()
export { sseJsonStream }
