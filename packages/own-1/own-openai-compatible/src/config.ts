// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { JSONValue, ModelInfo, ProviderOptions } from "@zyraxon-ai/own-provider"
import type { FetchLike } from "@zyraxon-ai/own-provider-utils"
import type { HeaderInput, Logger, MetricsSink, RateLimiter, ResponseCache, RetryOptions } from "@zyraxon-ai/own-provider-utils"
import type { OpenAIRequestBody } from "./types.ts"

export interface OpenAICompatibleConfig {
  /** Provider id used in registry strings, metrics and provider metadata. */
  providerId: string
  name?: string
  baseURL: string
  apiKey?: string | string[] | (() => string | Promise<string>)
  headers?: HeaderInput | (() => HeaderInput | Promise<HeaderInput>)
  queryParams?: Record<string, string | number | boolean | undefined>
  chatPath?: string | ((modelId: string) => string)
  completionsPath?: string
  modelsPath?: string
  embeddingsPath?: string | ((modelId: string) => string)
  authHeader?: (apiKey: string) => Record<string, string>
  /** Send `stream_options: { include_usage: true }` on streaming calls. */
  includeUsage?: boolean
  supportsSystemMessages?: boolean
  supportsDeveloperRole?: boolean
  supportsStructuredOutputs?: boolean
  supportsToolChoice?: boolean
  supportsParallelToolCalls?: boolean
  supportsImages?: boolean
  supportsAudio?: boolean
  supportsReasoning?: boolean
  /** Where reasoning text appears in responses. */
  reasoningField?: "reasoning_content" | "reasoning" | "none"
  maxTokensField?: "max_tokens" | "max_completion_tokens"
  /** Provider requires `temperature: 1` for reasoning models. */
  fixedTemperatureForReasoning?: boolean
  /** Extra body fields merged into every request. */
  extraBody?: Record<string, JSONValue>
  /** Hook to mutate the final request body per call. */
  transformRequestBody?: (body: OpenAIRequestBody, options: { modelId: string; providerOptions?: ProviderOptions }) => OpenAIRequestBody
  /** Hook to mutate parsed responses. */
  transformResponse?: (response: Record<string, unknown>, options: { modelId: string }) => Record<string, unknown>
  fetch?: FetchLike
  timeoutMs?: number
  retries?: RetryOptions
  rateLimiter?: RateLimiter
  cache?: ResponseCache
  metrics?: MetricsSink
  logger?: Logger
  userAgent?: string
  /** Static model catalogue; merged with live `/models` results. */
  models?: ModelInfo[]
  defaultEmbeddingModel?: string
  metadata?: Record<string, string>
}

export const OPENAI_COMPATIBLE_DEFAULTS = {
  chatPath: "/chat/completions",
  completionsPath: "/completions",
  modelsPath: "/models",
  embeddingsPath: "/embeddings",
  includeUsage: true,
  supportsSystemMessages: true,
  supportsDeveloperRole: false,
  supportsStructuredOutputs: true,
  supportsToolChoice: true,
  supportsParallelToolCalls: true,
  supportsImages: true,
  supportsReasoning: false,
  reasoningField: "reasoning_content",
  maxTokensField: "max_tokens",
} as const
