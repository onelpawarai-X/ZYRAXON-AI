// Copyright (c) 2026 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo } from "@zyraxon-ai/own-provider"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"

export const GROQ_BASE_URL = "https://api.groq.com/openai/v1"

export const GROQ_MODELS: ModelInfo[] = [
  {
    id: "llama-3.3-70b-versatile",
    name: "Llama 3.3 70B Versatile",
    contextWindow: 131072,
    maxOutputTokens: 32768,
    pricing: { input: 0.59, output: 0.79, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true, reasoning: true },
  },
  { id: "llama-3.1-8b-instant", name: "Llama 3.1 8B Instant", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true } },
  { id: "openai/gpt-oss-120b", name: "GPT-OSS 120B", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "openai/gpt-oss-20b", name: "GPT-OSS 20B", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "qwen/qwen3-32b", name: "Qwen3 32B", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "deepseek-r1-distill-llama-70b", name: "DeepSeek R1 Distill Llama 70B", contextWindow: 131072, capabilities: { streaming: true, reasoning: true } },
  { id: "moonshotai/kimi-k2-instruct", name: "Kimi K2 Instruct", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true } },
  { id: "whisper-large-v3", name: "Whisper Large v3", type: "transcription" },
]

export interface GroqOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL">> {
  apiKey?: string
  baseURL?: string
  /** `parsed` returns reasoning separately, `raw` keeps provider tags, `hidden` drops it. */
  reasoningFormat?: "parsed" | "raw" | "hidden"
}

function envKey(name: string): () => string {
  return () => {
    const value = process.env[name]
    if (!value) throw new LoadSettingError(`Set ${name} or pass apiKey to createGroq()`)
    return value
  }
}

export function createGroq(options: GroqOptions = {}): OpenAICompatibleProvider {
  const { apiKey, baseURL, reasoningFormat, ...rest } = options
  return createOpenAICompatible({
    providerId: "groq",
    name: "Groq",
    baseURL: baseURL ?? GROQ_BASE_URL,
    apiKey: apiKey ?? envKey("GROQ_API_KEY"),
    supportsReasoning: true,
    reasoningField: "reasoning",
    supportsStructuredOutputs: true,
    extraBody: { reasoning_format: reasoningFormat ?? "parsed" },
    models: GROQ_MODELS,
    userAgent: "zyraxon-groq",
    ...rest,
  })
}

/** Lazy singleton reading GROQ_API_KEY at call time. */
export const groq = createGroq()
export type { OpenAICompatibleProvider as GroqProvider }
