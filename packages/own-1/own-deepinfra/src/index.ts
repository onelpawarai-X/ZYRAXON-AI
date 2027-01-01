// Copyright (c) 2027 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo } from "@zyraxon-ai/own-provider"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"

export const DEEPINFRA_BASE_URL = "https://api.deepinfra.com/v1/openai"

export const DEEPINFRA_MODELS: ModelInfo[] = [
  {
    id: "meta-llama/Meta-Llama-3.1-70B-Instruct",
    name: "Llama 3.1 70B Instruct",
    contextWindow: 131072,
    pricing: { input: 0.23, output: 0.4, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true },
  },
  {
    id: "meta-llama/Meta-Llama-3.1-8B-Instruct",
    name: "Llama 3.1 8B Instruct",
    contextWindow: 131072,
    pricing: { input: 0.03, output: 0.05, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true },
  },
  { id: "Qwen/Qwen2.5-72B-Instruct", name: "Qwen 2.5 72B Instruct", contextWindow: 32768, capabilities: { streaming: true, toolCalls: true } },
  { id: "deepseek-ai/DeepSeek-V3", name: "DeepSeek V3", contextWindow: 163840, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "mistralai/Mixtral-8x7B-Instruct-v0.1", name: "Mixtral 8x7B Instruct", contextWindow: 32768, capabilities: { streaming: true } },
  { id: "BAAI/bge-m3", name: "BGE M3", type: "embedding" },
  { id: "openai/whisper-large-v3", name: "Whisper Large v3", type: "transcription" },
]

export interface DeepInfraOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL">> {
  apiKey?: string
  baseURL?: string
}

function envKey(): () => string {
  return () => {
    const value = process.env.DEEPINFRA_API_KEY
    if (!value) throw new LoadSettingError("Set DEEPINFRA_API_KEY or pass apiKey to createDeepInfra()")
    return value
  }
}

export function createDeepInfra(options: DeepInfraOptions = {}): OpenAICompatibleProvider {
  const { apiKey, baseURL, ...rest } = options
  return createOpenAICompatible({
    providerId: "deepinfra",
    name: "DeepInfra",
    baseURL: baseURL ?? DEEPINFRA_BASE_URL,
    apiKey: apiKey ?? envKey(),
    supportsStructuredOutputs: true,
    defaultEmbeddingModel: "BAAI/bge-m3",
    models: DEEPINFRA_MODELS,
    userAgent: "zyraxon-deepinfra",
    ...rest,
  })
}

export const deepinfra = createDeepInfra()
export type { OpenAICompatibleProvider as DeepInfraProvider }
