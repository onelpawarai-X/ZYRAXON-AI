// Copyright (c) 2026 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo } from "@zyraxon-ai/own-provider"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"

export const XAI_BASE_URL = "https://api.x.ai/v1"

export const XAI_MODELS: ModelInfo[] = [
  {
    id: "grok-4",
    name: "Grok 4",
    contextWindow: 256000,
    pricing: { input: 3, output: 15, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true },
  },
  {
    id: "grok-4-fast-reasoning",
    name: "Grok 4 Fast (reasoning)",
    contextWindow: 2000000,
    pricing: { input: 0.2, output: 0.5, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true },
  },
  { id: "grok-4-fast-non-reasoning", name: "Grok 4 Fast", contextWindow: 2000000, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "grok-3", name: "Grok 3", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true } },
  { id: "grok-3-mini", name: "Grok 3 Mini", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "grok-code-fast-1", name: "Grok Code Fast 1", contextWindow: 256000, capabilities: { streaming: true, toolCalls: true } },
  { id: "grok-2-vision-1212", name: "Grok 2 Vision", contextWindow: 32768, capabilities: { streaming: true, vision: true } },
]

export interface XaiOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL">> {
  apiKey?: string
  baseURL?: string
  /** Enable xAI live search for every call (xAI bills per source). */
  liveSearch?: {
    mode?: "off" | "auto" | "on"
    sources?: Array<{ type: "web" | "x" | "news"; country?: string; excludedWebsites?: string[] }>
    returnCitations?: boolean
    maxSearchResults?: number
    fromDate?: string
    toDate?: string
  }
  reasoningEffort?: "low" | "high"
}

function envKey(): () => string {
  return () => {
    const value = process.env.XAI_API_KEY
    if (!value) throw new LoadSettingError("Set XAI_API_KEY or pass apiKey to createXai()")
    return value
  }
}

export function createXai(options: XaiOptions = {}): OpenAICompatibleProvider {
  const { apiKey, baseURL, liveSearch, reasoningEffort, ...rest } = options
  const extraBody: Record<string, unknown> = {}
  if (liveSearch) {
    extraBody.search_parameters = {
      mode: liveSearch.mode ?? "auto",
      return_citations: liveSearch.returnCitations ?? true,
      ...(liveSearch.sources ? { sources: liveSearch.sources } : {}),
      ...(liveSearch.maxSearchResults !== undefined ? { max_search_results: liveSearch.maxSearchResults } : {}),
      ...(liveSearch.fromDate ? { from_date: liveSearch.fromDate } : {}),
      ...(liveSearch.toDate ? { to_date: liveSearch.toDate } : {}),
    }
  }
  if (reasoningEffort) extraBody.reasoning_effort = reasoningEffort
  return createOpenAICompatible({
    providerId: "xai",
    name: "xAI",
    baseURL: baseURL ?? XAI_BASE_URL,
    apiKey: apiKey ?? envKey(),
    supportsReasoning: true,
    reasoningField: "reasoning_content",
    supportsImages: true,
    supportsStructuredOutputs: true,
    supportsAudio: false,
    models: XAI_MODELS,
    extraBody: extraBody as never,
    userAgent: "zyraxon-xai",
    ...rest,
  })
}

export const xai = createXai()
export type { OpenAICompatibleProvider as XaiProvider }
