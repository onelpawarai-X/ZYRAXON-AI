// Copyright (c) 2026 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo } from "@zyraxon-ai/own-provider"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"

export const ALIBABA_BASE_URL = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"

export const ALIBABA_MODELS: ModelInfo[] = [
  {
    id: "qwen-max",
    name: "Qwen Max",
    contextWindow: 32768,
    pricing: { input: 1.6, output: 6.4, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true },
  },
  {
    id: "qwen-plus",
    name: "Qwen Plus",
    contextWindow: 131072,
    pricing: { input: 0.4, output: 1.2, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true },
  },
  { id: "qwen-turbo", name: "Qwen Turbo", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true } },
  { id: "qwen3-max", name: "Qwen3 Max", contextWindow: 262144, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "qwen3-235b-a22b", name: "Qwen3 235B A22B", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "qwen-vl-max", name: "Qwen VL Max", contextWindow: 32768, capabilities: { streaming: true, vision: true } },
  { id: "qwen2.5-72b-instruct", name: "Qwen2.5 72B Instruct", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true } },
  { id: "text-embedding-v4", name: "Text Embedding v4", type: "embedding" },
]

export interface AlibabaOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL">> {
  apiKey?: string
  baseURL?: string
  /** Enable Qwen3 hybrid thinking mode for every call. */
  enableThinking?: boolean
  thinkingBudget?: number
}

function envKey(): () => string {
  return () => {
    const value = process.env.DASHSCOPE_API_KEY ?? process.env.ALIBABA_API_KEY
    if (!value) throw new LoadSettingError("Set DASHSCOPE_API_KEY or pass apiKey to createAlibaba()")
    return value
  }
}

export function createAlibaba(options: AlibabaOptions = {}): OpenAICompatibleProvider {
  const { apiKey, baseURL, enableThinking, thinkingBudget, ...rest } = options
  const extraBody: Record<string, unknown> = {}
  if (enableThinking !== undefined) extraBody.enable_thinking = enableThinking
  if (thinkingBudget !== undefined) extraBody.thinking_budget = thinkingBudget
  return createOpenAICompatible({
    providerId: "alibaba",
    name: "Alibaba DashScope",
    baseURL: baseURL ?? ALIBABA_BASE_URL,
    apiKey: apiKey ?? envKey(),
    supportsReasoning: true,
    reasoningField: "reasoning_content",
    supportsImages: true,
    supportsStructuredOutputs: true,
    defaultEmbeddingModel: "text-embedding-v4",
    models: ALIBABA_MODELS,
    extraBody: extraBody as never,
    userAgent: "zyraxon-alibaba",
    ...rest,
  })
}

export const alibaba = createAlibaba()
export type { OpenAICompatibleProvider as AlibabaProvider }
