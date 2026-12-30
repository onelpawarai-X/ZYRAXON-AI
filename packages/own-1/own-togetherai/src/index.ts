// Copyright (c) 2026 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo } from "@zyraxon-ai/own-provider"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"

export const TOGETHER_BASE_URL = "https://api.together.xyz/v1"

export const TOGETHER_MODELS: ModelInfo[] = [
  {
    id: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    name: "Llama 3.3 70B Turbo",
    contextWindow: 131072,
    pricing: { input: 0.88, output: 0.88, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true },
  },
  {
    id: "Qwen/Qwen2.5-72B-Instruct-Turbo",
    name: "Qwen 2.5 72B Turbo",
    contextWindow: 32768,
    pricing: { input: 1.2, output: 1.2, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true },
  },
  { id: "mistralai/Mixtral-8x7B-Instruct-v0.1", name: "Mixtral 8x7B", contextWindow: 32768, capabilities: { streaming: true } },
  { id: "deepseek-ai/DeepSeek-V3", name: "DeepSeek V3", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "meta-llama/Llama-Vision-Free", name: "Llama Vision Free", contextWindow: 131072, capabilities: { streaming: true, vision: true } },
  { id: "togethercomputer/m2-bert-80M-8k-retrieval", name: "M2 BERT Retrieval", type: "embedding" },
]

export interface TogetherAIOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL">> {
  apiKey?: string
  baseURL?: string
}

function envKey(): () => string {
  return () => {
    const value = process.env.TOGETHER_API_KEY
    if (!value) throw new LoadSettingError("Set TOGETHER_API_KEY or pass apiKey to createTogetherAI()")
    return value
  }
}

export function createTogetherAI(options: TogetherAIOptions = {}): OpenAICompatibleProvider {
  const { apiKey, baseURL, ...rest } = options
  return createOpenAICompatible({
    providerId: "togetherai",
    name: "Together AI",
    baseURL: baseURL ?? TOGETHER_BASE_URL,
    apiKey: apiKey ?? envKey(),
    supportsStructuredOutputs: true,
    supportsImages: true,
    defaultEmbeddingModel: "togethercomputer/m2-bert-80M-8k-retrieval",
    models: TOGETHER_MODELS,
    userAgent: "zyraxon-togetherai",
    ...rest,
  })
}

export const togetherai = createTogetherAI()
export type { OpenAICompatibleProvider as TogetherAIProvider }
