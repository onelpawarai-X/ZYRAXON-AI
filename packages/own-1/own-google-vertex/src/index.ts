// Copyright (c) 2027 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo, type Provider } from "@zyraxon-ai/own-provider"
import { createProvider } from "@zyraxon-ai/own-provider"
import { HttpClient, type FetchLike, type Logger, type MetricsSink, type RateLimiter, type ResponseCache, type RetryOptions } from "@zyraxon-ai/own-provider-utils"
import { GoogleEmbeddingModel, GoogleLanguageModel, type GoogleModelConfig } from "@zyraxon-ai/own-google"
import { TokenProvider, metadataServerToken, resolveCredentials, type ServiceAccount } from "./auth.ts"

export * from "./auth.ts"

export const VERTEX_MODELS: ModelInfo[] = [
  {
    id: "gemini-2.5-pro",
    name: "Gemini 2.5 Pro (Vertex)",
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    pricing: { input: 1.25, output: 10, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true, reasoning: true, vision: true, pdf: true },
  },
  {
    id: "gemini-2.5-flash",
    name: "Gemini 2.5 Flash (Vertex)",
    contextWindow: 1048576,
    maxOutputTokens: 65536,
    pricing: { input: 0.3, output: 2.5, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, structuredOutputs: true, reasoning: true, vision: true, pdf: true },
  },
  { id: "gemini-2.0-flash", name: "Gemini 2.0 Flash (Vertex)", contextWindow: 1048576, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "text-embedding-005", name: "Text Embedding 005", type: "embedding" },
  { id: "text-multilingual-embedding-002", name: "Multilingual Embedding 002", type: "embedding" },
]

export interface VertexOptions {
  project?: string
  location?: string
  /** Service account JSON (string or object); falls back to GOOGLE_APPLICATION_CREDENTIALS. */
  serviceAccount?: ServiceAccount | string
  accessToken?: string
  /** Express-mode API key (no OAuth). */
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

export interface VertexProvider extends Provider {
  readonly client: HttpClient
  readonly project?: string
  readonly location: string
  languageModel(modelId: string): GoogleLanguageModel
  embeddingModel(modelId: string): GoogleEmbeddingModel
  textEmbeddingModel(modelId: string): GoogleEmbeddingModel
  models(): Promise<ModelInfo[]>
}

function vertexBaseURL(location: string, override?: string): string {
  if (override) return override
  if (process.env.GOOGLE_VERTEX_BASE_URL) return process.env.GOOGLE_VERTEX_BASE_URL
  if (location === "global") return "https://aiplatform.googleapis.com/v1"
  return `https://${location}-aiplatform.googleapis.com/v1`
}

export function createGoogleVertex(options: VertexOptions = {}): VertexProvider {
  const project = options.project ?? process.env.GOOGLE_VERTEX_PROJECT ?? process.env.GOOGLE_CLOUD_PROJECT
  const location = options.location ?? process.env.GOOGLE_VERTEX_LOCATION ?? "us-central1"
  if (!project && !options.apiKey) throw new LoadSettingError("Vertex AI requires a project (GOOGLE_VERTEX_PROJECT) unless using express-mode apiKey")

  const fetchImpl = options.fetch ?? ((input: string | URL | Request, init?: RequestInit) => fetch(input, init))
  let tokenProviderPromise: Promise<TokenProvider | undefined> | undefined

  const getTokenProvider = async (): Promise<TokenProvider | undefined> => {
    if (options.apiKey) return undefined
    if (options.accessToken) return new TokenProvider({ accessToken: options.accessToken, fetch: fetchImpl })
    tokenProviderPromise ??= (async () => {
      const resolved = await resolveCredentials({ serviceAccount: options.serviceAccount, fetch: fetchImpl })
      if (resolved.tokenProvider) return resolved.tokenProvider
      try {
        const token = await metadataServerToken(fetchImpl)
        return new TokenProvider({ accessToken: token, fetch: fetchImpl })
      } catch {
        return undefined
      }
    })()
    const provider = await tokenProviderPromise
    if (!provider) throw new LoadSettingError("Vertex AI credentials not found: pass serviceAccount/accessToken/apiKey or set GOOGLE_APPLICATION_CREDENTIALS")
    return provider
  }

  const http = new HttpClient({
    provider: "google-vertex",
    baseURL: vertexBaseURL(location, options.baseURL),
    apiKey: options.apiKey
      ? options.apiKey
      : async () => {
          const provider = await getTokenProvider()
          if (!provider) throw new LoadSettingError("Vertex AI token provider unavailable")
          return provider.getToken()
        },
    authHeader: options.apiKey ? (key) => ({ "x-goog-api-key": key }) : (token) => ({ authorization: `Bearer ${token}` }),
    headers: options.headers,
    fetch: fetchImpl,
    timeoutMs: options.timeoutMs,
    retries: options.retries,
    rateLimiter: options.rateLimiter,
    cache: options.cache,
    metrics: options.metrics,
    logger: options.logger,
    userAgent: "zyraxon-google-vertex",
  })

  const pathBuilder = (modelId: string, suffix: string): string => {
    const model = modelId.startsWith("publishers/") || modelId.startsWith("projects/")
      ? modelId
      : `projects/${project}/locations/${location}/publishers/google/models/${modelId.replace(/^models\//, "")}`
    return `/${model}:${suffix}`
  }

  const modelConfig = (modelId: string): GoogleModelConfig => ({
    providerId: "google-vertex",
    modelId,
    http,
    includeThoughts: options.includeThoughts,
    thinkingBudget: options.thinkingBudget,
    safetySettings: options.safetySettings,
    pathBuilder,
  })

  const languageModel = (modelId: string) => new GoogleLanguageModel(modelConfig(modelId))
  const embeddingModel = (modelId: string) => new GoogleEmbeddingModel(modelConfig(modelId))
  const listModels = async () => options.models ?? VERTEX_MODELS

  const provider = createProvider({ providerId: "google-vertex", languageModel, embeddingModel, models: listModels })

  return Object.assign(provider, {
    client: http,
    project,
    location,
    languageModel,
    embeddingModel,
    textEmbeddingModel: embeddingModel,
    models: listModels,
  }) as VertexProvider
}

export const googleVertex = createGoogleVertex
