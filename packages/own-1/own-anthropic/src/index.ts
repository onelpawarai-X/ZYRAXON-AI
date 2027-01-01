// Copyright (c) 2027 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo, type Provider } from "@zyraxon-ai/own-provider"
import { createProvider } from "@zyraxon-ai/own-provider"
import { HttpClient, type FetchLike, type Logger, type MetricsSink, type RateLimiter, type ResponseCache, type RetryOptions } from "@zyraxon-ai/own-provider-utils"
import { AnthropicLanguageModel } from "./model.ts"

export * from "./convert.ts"
export * from "./model.ts"

export const ANTHROPIC_BASE_URL = "https://api.anthropic.com/v1"

export const ANTHROPIC_MODELS: ModelInfo[] = [
  {
    id: "claude-opus-4-1",
    name: "Claude Opus 4.1",
    contextWindow: 200000,
    maxOutputTokens: 32000,
    pricing: { input: 15, output: 75, cachedInput: 1.5, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true, pdf: true },
  },
  {
    id: "claude-sonnet-4-5",
    name: "Claude Sonnet 4.5",
    contextWindow: 200000,
    maxOutputTokens: 64000,
    pricing: { input: 3, output: 15, cachedInput: 0.3, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true, pdf: true },
  },
  {
    id: "claude-haiku-4-5",
    name: "Claude Haiku 4.5",
    contextWindow: 200000,
    maxOutputTokens: 64000,
    pricing: { input: 1, output: 5, cachedInput: 0.1, per: "1M-tokens" },
    capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true },
  },
  { id: "claude-3-7-sonnet-latest", name: "Claude 3.7 Sonnet", contextWindow: 200000, capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true } },
  { id: "claude-3-5-haiku-latest", name: "Claude 3.5 Haiku", contextWindow: 200000, capabilities: { streaming: true, toolCalls: true, vision: true } },
]

export interface AnthropicOptions {
  apiKey?: string
  /** Bearer token (e.g. from a proxy) instead of the `x-api-key` header. */
  authToken?: string
  baseURL?: string
  headers?: Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>)
  /** Max tokens when the caller does not set maxOutputTokens. */
  defaultMaxTokens?: number
  /** Send reasoning blocks back on assistant turns (required for tool loops with thinking). */
  sendReasoning?: boolean
  /** Mark system prompt and tool definitions with ephemeral cache control. */
  cacheControl?: boolean
  /** Enable extended thinking with this token budget. */
  thinkingBudgetTokens?: number
  betaFeatures?: string[]
  fetch?: FetchLike
  timeoutMs?: number
  retries?: RetryOptions
  rateLimiter?: RateLimiter
  cache?: ResponseCache
  metrics?: MetricsSink
  logger?: Logger
  models?: ModelInfo[]
}

export interface AnthropicProvider extends Provider {
  readonly client: HttpClient
  languageModel(modelId: string): AnthropicLanguageModel
  chatModel(modelId: string): AnthropicLanguageModel
  models(): Promise<ModelInfo[]>
}

function envKey(): () => string {
  return () => {
    const value = process.env.ANTHROPIC_API_KEY
    if (!value) throw new LoadSettingError("Set ANTHROPIC_API_KEY or pass apiKey to createAnthropic()")
    return value
  }
}

export function createAnthropic(options: AnthropicOptions = {}): AnthropicProvider {
  const baseURL = options.baseURL ?? process.env.ANTHROPIC_BASE_URL ?? ANTHROPIC_BASE_URL
  const authToken = options.authToken ?? process.env.ANTHROPIC_AUTH_TOKEN
  const http = new HttpClient({
    provider: "anthropic",
    baseURL,
    apiKey: authToken ? () => authToken : (options.apiKey ?? envKey()),
    authHeader: authToken ? (token) => ({ authorization: `Bearer ${token}` }) : (key) => ({ "x-api-key": key }),
    headers: { "anthropic-version": "2023-06-01", ...(typeof options.headers === "object" ? options.headers : {}) },
    fetch: options.fetch,
    timeoutMs: options.timeoutMs,
    retries: options.retries,
    rateLimiter: options.rateLimiter,
    cache: options.cache,
    metrics: options.metrics,
    logger: options.logger,
    userAgent: "zyraxon-anthropic",
  })

  const languageModel = (modelId: string) =>
    new AnthropicLanguageModel({
      providerId: "anthropic",
      modelId,
      http,
      defaultMaxTokens: options.defaultMaxTokens ?? 4096,
      sendReasoning: options.sendReasoning ?? true,
      cacheControl: options.cacheControl,
      thinkingBudgetTokens: options.thinkingBudgetTokens,
      betaFeatures: options.betaFeatures,
    })

  const provider = createProvider({
    providerId: "anthropic",
    languageModel,
    models: async () => options.models ?? ANTHROPIC_MODELS,
  })

  return Object.assign(provider, {
    client: http,
    languageModel,
    chatModel: languageModel,
    models: async () => options.models ?? ANTHROPIC_MODELS,
  }) as AnthropicProvider
}

export const anthropic = createAnthropic()
