// Copyright (c) 2027 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo, type Provider } from "@zyraxon-ai/own-provider"
import { createProvider } from "@zyraxon-ai/own-provider"
import { HttpClient, type FetchLike, type Logger, type MetricsSink, type RateLimiter, type ResponseCache, type RetryOptions } from "@zyraxon-ai/own-provider-utils"
import { GoogleEmbeddingModel, GoogleLanguageModel, type GoogleModelConfig } from "./model.ts"

export * from "./convert.ts"
export * from "./model.ts"

export const GOOGLE_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"

export const GOOGLE_MODELS: ModelInfo[] = [
  {
    id: "gemini-2.5-pro",
    name: "Gemini 2.5 Pro",
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    pricing: { input: 1.25, output: 10, cachedInput: 0.31, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true, reasoning: true, vision: true, pdf: true, audio: true },
  },
  {
    id: "gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    pricing: { input: 0.3, output: 2.5, cachedInput: 0.075, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true, reasoning: true, vision: true, pdf: true, audio: true },
  },
  { id: "gemini-2.5-flash-lite", name: "Gemini 2.5 Flash Lite", contextWindow: 1048576, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "gemini-2.0-flash", name: "Gemini 2.0 Flash", contextWindow: 1048576, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "gemini-embedding-001", name: "Gemini Embedding", type: "embedding" },
  { id: "text-embedding-004", name: "Text Embedding 004", type: "embedding" },
]

export interface GoogleOptions {
  apiKey?: string
  baseURL?: string
  headers?: Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>)
  includeThoughts?: boolean
  thinkingBudget?: number
  safetySettings?: Array<{ category: string; threshold: string }>
  fetch?: FetchLike
  timeoutMs?: number
  retries?: RetryOptions
  rateLimiter?: RateLimiter
  cache?: ResponseCache
  metrics?: MetricsSink
  logger?: Logger
  models?: ModelInfo[]
}

export interface GoogleProvider extends Provider {
  readonly client: HttpClient
  languageModel(modelId: string): GoogleLanguageModel
  embeddingModel(modelId: string): GoogleEmbeddingModel
  textEmbeddingModel(modelId: string): GoogleEmbeddingModel
  models(): Promise<ModelInfo[]>
}

function envKey(): () => string {
  return () => {
    const value = process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY
    if (!value) throw new LoadSettingError("Set GOOGLE_GENERATIVE_AI_API_KEY (or GEMINI_API_KEY) or pass apiKey to createGoogle()")
    return value
  }
}

export function createGoogle(options: GoogleOptions = {}): GoogleProvider {
  const http = new HttpClient({
    provider: "google",
    baseURL: options.baseURL ?? process.env.GOOGLE_GENERATIVE_AI_BASE_URL ?? GOOGLE_BASE_URL,
    apiKey: options.apiKey ?? envKey(),
    authHeader: (key) => ({ "x-goog-api-key": key }),
    headers: options.headers,
    fetch: options.fetch,
    timeoutMs: options.timeoutMs,
    retries: options.retries,
    rateLimiter: options.rateLimiter,
    cache: options.cache,
    metrics: options.metrics,
    logger: options.logger,
    userAgent: "zyraxon-google",
  })

  const modelConfig = (modelId: string): GoogleModelConfig => ({
    providerId: "google",
    modelId,
    http,
    includeThoughts: options.includeThoughts,
    thinkingBudget: options.thinkingBudget,
    safetySettings: options.safetySettings,
  })

  const languageModel = (modelId: string) => new GoogleLanguageModel(modelConfig(modelId))
  const embeddingModel = (modelId: string) => new GoogleEmbeddingModel(modelConfig(modelId))

  const listModels = async (): Promise<ModelInfo[]> => {
    const staticModels = options.models ?? GOOGLE_MODELS
    try {
      const { data } = await http.requestJson<{
        models?: Array<{ name: string; displayName?: string; inputTokenLimit?: number; outputTokenLimit?: number; supportedGenerationMethods?: string[] }>
      }>("/models", { query: { pageSize: 200 }, cache: { ttlMs: 300_000 } })
      const live: ModelInfo[] = (data.models ?? []).map((model) => ({
        id: model.name.replace(/^models\//, ""),
        name: model.displayName,
        contextWindow: model.inputTokenLimit,
        maxOutputTokens: model.outputTokenLimit,
        type: model.supportedGenerationMethods?.includes("embedContent") || model.supportedGenerationMethods?.includes("batchEmbedContents") ? "embedding" : "language",
      }))
      const seen = new Set(live.map((model) => model.id))
      return [...live, ...staticModels.filter((model) => !seen.has(model.id))]
    } catch {
      return staticModels
    }
  }

  const provider = createProvider({
    providerId: "google",
    languageModel,
    embeddingModel,
    models: listModels,
  })

  return Object.assign(provider, { client: http, languageModel, embeddingModel, textEmbeddingModel: embeddingModel, models: listModels }) as GoogleProvider
}

export const google = createGoogle()
