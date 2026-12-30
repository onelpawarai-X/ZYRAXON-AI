// Copyright (c) 2026 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo } from "@zyraxon-ai/own-provider"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"

export const CEREBRAS_BASE_URL = "https://api.cerebras.ai/v1"

export const CEREBRAS_MODELS: ModelInfo[] = [
  { id: "llama3.1-8b", name: "Llama 3.1 8B", contextWindow: 32768, capabilities: { streaming: true, toolCalls: true } },
  { id: "llama-3.3-70b", name: "Llama 3.3 70B", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true } },
  { id: "llama3.1-70b", name: "Llama 3.1 70B", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true } },
  { id: "qwen-3-32b", name: "Qwen 3 32B", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "gpt-oss-120b", name: "GPT-OSS 120B", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "zai-glm-4.6", name: "GLM 4.6", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
]

export interface CerebrasOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL">> {
  apiKey?: string
  baseURL?: string
}

function envKey(): () => string {
  return () => {
    const value = process.env.CEREBRAS_API_KEY
    if (!value) throw new LoadSettingError("Set CEREBRAS_API_KEY or pass apiKey to createCerebras()")
    return value
  }
}

export function createCerebras(options: CerebrasOptions = {}): OpenAICompatibleProvider {
  const { apiKey, baseURL, ...rest } = options
  return createOpenAICompatible({
    providerId: "cerebras",
    name: "Cerebras",
    baseURL: baseURL ?? CEREBRAS_BASE_URL,
    apiKey: apiKey ?? envKey(),
    supportsReasoning: true,
    reasoningField: "reasoning",
    models: CEREBRAS_MODELS,
    userAgent: "zyraxon-cerebras",
    ...rest,
  })
}

export const cerebras = createCerebras()
export type { OpenAICompatibleProvider as CerebrasProvider }
