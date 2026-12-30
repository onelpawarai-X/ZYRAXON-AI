// Copyright (c) 2026 onelpawarai. All rights reserved.

import { LoadSettingError, type LanguageModelGenerateResult, type ModelInfo } from "@zyraxon-ai/own-provider"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"

export const PERPLEXITY_BASE_URL = "https://api.perplexity.ai"

export const PERPLEXITY_MODELS: ModelInfo[] = [
  {
    id: "sonar",
    name: "Sonar",
    contextWindow: 128000,
    pricing: { input: 1, output: 1, per: "1M-tokens" },
    capabilities: { streaming: true },
  },
  {
    id: "sonar-pro",
    name: "Sonar Pro",
    contextWindow: 200000,
    pricing: { input: 3, output: 15, per: "1M-tokens" },
    capabilities: { streaming: true },
  },
  { id: "sonar-reasoning", name: "Sonar Reasoning", contextWindow: 128000, capabilities: { streaming: true, reasoning: true } },
  { id: "sonar-reasoning-pro", name: "Sonar Reasoning Pro", contextWindow: 128000, capabilities: { streaming: true, reasoning: true } },
  { id: "sonar-deep-research", name: "Sonar Deep Research", contextWindow: 128000, capabilities: { streaming: true, reasoning: true } },
]

export interface PerplexityOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL">> {
  apiKey?: string
  baseURL?: string
  /** Restrict results to a recency window. */
  searchRecencyFilter?: "hour" | "day" | "week" | "month" | "year"
  /** Restrict/deny domains, e.g. ["-reddit.com"]. */
  searchDomainFilter?: string[]
  returnImages?: boolean
  returnRelatedQuestions?: boolean
}

function envKey(): () => string {
  return () => {
    const value = process.env.PERPLEXITY_API_KEY
    if (!value) throw new LoadSettingError("Set PERPLEXITY_API_KEY or pass apiKey to createPerplexity()")
    return value
  }
}

export function createPerplexity(options: PerplexityOptions = {}): OpenAICompatibleProvider {
  const { apiKey, baseURL, searchRecencyFilter, searchDomainFilter, returnImages, returnRelatedQuestions, ...rest } = options
  const extraBody: Record<string, unknown> = {}
  if (searchRecencyFilter) extraBody.search_recency_filter = searchRecencyFilter
  if (searchDomainFilter) extraBody.search_domain_filter = searchDomainFilter
  if (returnImages !== undefined) extraBody.return_images = returnImages
  if (returnRelatedQuestions !== undefined) extraBody.return_related_questions = returnRelatedQuestions
  return createOpenAICompatible({
    providerId: "perplexity",
    name: "Perplexity",
    baseURL: baseURL ?? PERPLEXITY_BASE_URL,
    apiKey: apiKey ?? envKey(),
    supportsStructuredOutputs: false,
    supportsImages: false,
    supportsToolChoice: false,
    supportsReasoning: true,
    reasoningField: "reasoning_content",
    models: PERPLEXITY_MODELS,
    extraBody: extraBody as never,
    userAgent: "zyraxon-perplexity",
    ...rest,
  })
}

/** Collects citation URLs from a Perplexity result (source parts or `citations`). */
export function extractCitations(result: LanguageModelGenerateResult): string[] {
  const urls = result.content
    .filter((part) => part.type === "source")
    .map((part) => (part.type === "source" ? part.url : undefined))
    .filter((url): url is string => Boolean(url))
  const raw = result.response.body as { citations?: unknown } | undefined
  if (raw && Array.isArray(raw.citations)) {
    for (const citation of raw.citations) if (typeof citation === "string" && !urls.includes(citation)) urls.push(citation)
  }
  return urls
}

export const perplexity = createPerplexity()
export type { OpenAICompatibleProvider as PerplexityProvider }
