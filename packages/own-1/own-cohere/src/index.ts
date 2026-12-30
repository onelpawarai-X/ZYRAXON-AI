// Copyright (c) 2026 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo, type Provider } from "@zyraxon-ai/own-provider"
import { createProvider } from "@zyraxon-ai/own-provider"
import { HttpClient, type FetchLike, type Logger, type MetricsSink, type RateLimiter, type ResponseCache, type RetryOptions } from "@zyraxon-ai/own-provider-utils"
import { CohereEmbeddingModel, CohereLanguageModel, cohereRerank } from "./model.ts"

export * from "./convert.ts"
export * from "./model.ts"

export const COHERE_BASE_URL = "https://api.cohere.com"

export const COHERE_MODELS: ModelInfo[] = [
  {
    id: "command-a-03-2025",
    name: "Command A",
    contextWindow: 256000,
    pricing: { input: 2.5, output: 10, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true, reasoning: true },
  },
  {
    id: "command-r-plus-08-2024",
    name: "Command R+ (08-2024)",
    contextWindow: 128000,
    pricing: { input: 2.5, output: 10, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true },
  },
  { id: "command-r-08-2024", name: "Command R (08-2024)", contextWindow: 128000, capabilities: { streaming: true, toolCalls: true } },
  { id: "command-r7b-12-2024", name: "Command R7B", contextWindow: 128000, capabilities: { streaming: true, toolCalls: true } },
  { id: "embed-v4.0", name: "Embed v4", type: "embedding" },
  { id: "embed-english-v3.0", name: "Embed English v3", type: "embedding" },
  { id: "rerank-v3.5", name: "Rerank v3.5", type: "rerank" },
]

export interface CohereOptions {
  apiKey?: string
  baseURL?: string
  headers?: Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>)
  fetch?: FetchLike
  timeoutMs?: number
  retries?: RetryOptions
  rateLimiter?: RateLimiter
  cache?: ResponseCache
  metrics?: MetricsSink
  logger?: Logger
  models?: ModelInfo[]
}

export interface CohereProvider extends Provider {
  readonly client: HttpClient
  languageModel(modelId: string): CohereLanguageModel
  embeddingModel(modelId: string): CohereEmbeddingModel
  textEmbeddingModel(modelId: string): CohereEmbeddingModel
  rerank(options: { model?: string; query: string; documents: string[]; topN?: number; abortSignal?: AbortSignal }): ReturnType<typeof cohereRerank>
  models(): Promise<ModelInfo[]>
}

function envKey(): () => string {
  return () => {
    const value = process.env.COHERE_API_KEY
    if (!value) throw new LoadSettingError("Set COHERE_API_KEY or pass apiKey to createCohere()")
    return value
  }
}

export function createCohere(options: CohereOptions = {}): CohereProvider {
  const http = new HttpClient({
    provider: "cohere",
    baseURL: options.baseURL ?? COHERE_BASE_URL,
    apiKey: options.apiKey ?? envKey(),
    headers: options.headers,
    fetch: options.fetch,
    timeoutMs: options.timeoutMs,
    retries: options.retries,
    rateLimiter: options.rateLimiter,
    cache: options.cache,
    metrics: options.metrics,
    logger: options.logger,
    userAgent: "zyraxon-cohere",
  })

  const languageModel = (modelId: string) => new CohereLanguageModel({ providerId: "cohere", modelId, http })
  const embeddingModel = (modelId: string) => new CohereEmbeddingModel({ providerId: "cohere", modelId: modelId || "embed-v4.0", http })
  const listModels = async (): Promise<ModelInfo[]> => {
    const staticModels = options.models ?? COHERE_MODELS
    try {
      const { data } = await http.requestJson<{ models?: Array<{ name: string; context_length?: number; endpoints?: string[] }> }>("/v1/models", {
        query: { page_size: 100 },
        cache: { ttlMs: 300_000 },
      })
      const live: ModelInfo[] = (data.models ?? []).map((model) => ({
        id: model.name,
        contextWindow: model.context_length,
        type: model.endpoints?.includes("embed") ? "embedding" : model.endpoints?.includes("rerank") ? "rerank" : "language",
      }))
      const seen = new Set(live.map((model) => model.id))
      return [...live, ...staticModels.filter((model) => !seen.has(model.id))]
    } catch {
      return staticModels
    }
  }

  const provider = createProvider({ providerId: "cohere", languageModel, embeddingModel, models: listModels })

  return Object.assign(provider, {
    client: http,
    languageModel,
    embeddingModel,
    textEmbeddingModel: embeddingModel,
    rerank: (rerankOptions: { model?: string; query: string; documents: string[]; topN?: number; abortSignal?: AbortSignal }) =>
      cohereRerank(http, { model: rerankOptions.model ?? "rerank-v3.5", ...rerankOptions }),
    models: listModels,
  }) as CohereProvider
}

export const cohere = createCohere()
