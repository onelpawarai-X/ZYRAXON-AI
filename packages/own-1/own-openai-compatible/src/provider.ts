// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { EmbeddingModel, LanguageModel, ModelInfo, Provider } from "@zyraxon-ai/own-provider"
import { createProvider } from "@zyraxon-ai/own-provider"
import { HttpClient } from "@zyraxon-ai/own-provider-utils"
import type { OpenAICompatibleConfig } from "./config.ts"
import { OPENAI_COMPATIBLE_DEFAULTS } from "./config.ts"
import { OpenAICompatibleChatModel } from "./chat-model.ts"
import { OpenAICompatibleEmbeddingModel } from "./embedding-model.ts"
import type { OpenAIModelsResponse } from "./types.ts"

export interface OpenAICompatibleProvider extends Provider {
  readonly config: OpenAICompatibleConfig
  readonly client: HttpClient
  chatModel(modelId: string): LanguageModel
  embeddingModel(modelId: string): EmbeddingModel
  textEmbeddingModel(modelId: string): EmbeddingModel
  models(): Promise<ModelInfo[]>
}

export function createOpenAICompatible(config: OpenAICompatibleConfig): OpenAICompatibleProvider {
  if (!config.baseURL) throw new Error(`${config.providerId}: baseURL is required`)
  const http = new HttpClient({
    provider: config.providerId,
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    authHeader: config.authHeader,
    headers: config.headers,
    queryParams: config.queryParams,
    fetch: config.fetch,
    timeoutMs: config.timeoutMs,
    retries: config.retries,
    rateLimiter: config.rateLimiter,
    cache: config.cache,
    metrics: config.metrics,
    logger: config.logger,
    userAgent: config.userAgent,
  })

  const languageModel = (modelId: string) => new OpenAICompatibleChatModel({ providerId: config.providerId, modelId, config, http })
  const embeddingModel = (modelId: string) =>
    new OpenAICompatibleEmbeddingModel({
      providerId: config.providerId,
      modelId: modelId || config.defaultEmbeddingModel || "text-embedding-3-small",
      config,
      http,
    })

  const base = createProvider({
    providerId: config.providerId,
    languageModel,
    embeddingModel,
    models: async () => {
      const staticModels = config.models ?? []
      try {
        const { data } = await http.requestJson<OpenAIModelsResponse>(config.modelsPath ?? OPENAI_COMPATIBLE_DEFAULTS.modelsPath, {
          cache: { ttlMs: 300_000 },
        })
        const live: ModelInfo[] = (data.data ?? []).map((model) => ({
          id: model.id,
          createdAt: model.created ? new Date(model.created * 1000).toISOString() : undefined,
          ownedBy: model.owned_by,
          type: /embed/i.test(model.id) ? "embedding" : "language",
          raw: model as never,
        }))
        const seen = new Set(live.map((model) => model.id))
        return [...live, ...staticModels.filter((model) => !seen.has(model.id))]
      } catch {
        return staticModels
      }
    },
  })

  return Object.assign(base, {
    config,
    client: http,
    chatModel: languageModel,
    languageModel,
    embeddingModel,
    textEmbeddingModel: embeddingModel,
  }) as OpenAICompatibleProvider
}
