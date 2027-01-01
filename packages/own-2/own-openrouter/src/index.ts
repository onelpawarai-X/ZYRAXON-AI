// Copyright (c) 2027 onelpawarai. All rights reserved.

/** OpenRouter provider: routing preferences, cost accounting and model discovery. */

import type { LanguageModelV3, ProviderV3, Usage } from "@zyraxon-ai/own-ai"
import {
  OpenAIClient,
  OpenAILanguageModel,
  mapUsage,
  type OpenAIChatRequest,
  type OpenAIProviderSettings,
} from "@zyraxon-ai/own-runtime-openai"

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

export interface OpenRouterRouting {
  /** Ordered provider slugs to try first. */
  order?: string[]
  allowFallbacks?: boolean
  sort?: "price" | "throughput" | "latency"
  only?: string[]
  ignore?: string[]
  requireParameters?: boolean
  dataCollection?: "allow" | "deny"
  maxPrice?: { prompt?: number; completion?: number; request?: number }
}

export interface OpenRouterSettings extends OpenAIProviderSettings {
  appName?: string
  appUrl?: string
  routing?: OpenRouterRouting
  /** Extra body fields merged into every request (e.g. `transforms`). */
  extraBody?: Record<string, unknown>
}

export interface OpenRouterModel {
  id: string
  name: string
  description?: string
  context_length: number
  pricing: { prompt: string; completion: string; request?: string; image?: string }
  architecture?: { modality?: string; input_modalities?: string[]; output_modalities?: string[] }
  top_provider?: { context_length?: number; max_completion_tokens?: number; is_moderated?: boolean }
  supported_parameters?: string[]
}

export interface OpenRouterCredits {
  total_credits: number
  total_usage: number
}

export interface OpenRouterGeneration {
  id: string
  model: string
  total_cost: number
  tokens_prompt: number
  tokens_completion: number
  native_tokens_prompt?: number
  native_tokens_completion?: number
  origin?: string
  created_at?: string
}

/** Translates routing preferences into the OpenRouter `provider` body field. */
export function toProviderPreferences(routing: OpenRouterRouting | undefined): Record<string, unknown> | undefined {
  if (!routing) return undefined
  const provider: Record<string, unknown> = {}
  if (routing.order) provider.order = routing.order
  if (routing.allowFallbacks !== undefined) provider.allow_fallbacks = routing.allowFallbacks
  if (routing.sort) provider.sort = routing.sort
  if (routing.only) provider.only = routing.only
  if (routing.ignore) provider.ignore = routing.ignore
  if (routing.requireParameters !== undefined) provider.require_parameters = routing.requireParameters
  if (routing.dataCollection) provider.data_collection = routing.dataCollection
  if (routing.maxPrice) {
    provider.max_price = {
      ...(routing.maxPrice.prompt === undefined ? {} : { prompt: routing.maxPrice.prompt }),
      ...(routing.maxPrice.completion === undefined ? {} : { completion: routing.maxPrice.completion }),
      ...(routing.maxPrice.request === undefined ? {} : { request: routing.maxPrice.request }),
    }
  }
  return Object.keys(provider).length > 0 ? provider : undefined
}

/** Usage mapping that folds OpenRouter's reported cost into `costUsd`. */
export function mapOpenRouterUsage(usage: Record<string, unknown> | null | undefined): Usage {
  const base = mapUsage(usage as never) as Usage
  const cost = usage?.cost
  if (typeof cost === "number") return { ...base, costUsd: cost }
  return base
}

/** OpenRouter returns chain-of-thought in `reasoning` (falling back to `reasoning_content`). */
export function extractOpenRouterReasoning(message: { reasoning?: string | null; reasoning_content?: string | null }): string | undefined {
  return message.reasoning ?? message.reasoning_content ?? undefined
}

export class OpenRouterLanguageModel implements LanguageModelV3 {
  private readonly inner: OpenAILanguageModel
  readonly specificationVersion = "v3" as const
  readonly provider = "openrouter"
  readonly supportedUrls = { "image/*": [/^https?:\/\//, /^data:/] }

  constructor(
    readonly modelId: string,
    private readonly settings: OpenRouterSettings,
    private readonly client: OpenAIClient,
  ) {
    this.inner = new OpenAILanguageModel(modelId, client, {
      ...settings,
      name: "openrouter",
      extractReasoning: extractOpenRouterReasoning,
      mapUsage: mapOpenRouterUsage,
    })
  }

  /** Body fields OpenRouter needs on every request (routing, app attribution). */
  extraBody(): Record<string, unknown> {
    const provider = toProviderPreferences(this.settings.routing)
    return { ...(provider ? { provider } : {}), ...this.settings.extraBody }
  }

  doGenerate(options: Parameters<LanguageModelV3["doGenerate"]>[0]) {
    return this.inner.doGenerate(this.withExtras(options))
  }

  doStream(options: Parameters<LanguageModelV3["doStream"]>[0]) {
    return this.inner.doStream(this.withExtras(options))
  }

  private withExtras(options: Parameters<LanguageModelV3["doGenerate"]>[0]) {
    const perCall = (options.providerOptions?.openrouter ?? {}) as { routing?: OpenRouterRouting; [key: string]: unknown }
    const provider = toProviderPreferences(perCall.routing ?? this.settings.routing)
    return {
      ...options,
      providerOptions: {
        ...options.providerOptions,
        openrouter: {
          ...this.extraBody(),
          ...(provider ? { provider } : {}),
          ...perCall,
        },
      },
    }
  }
}

export interface OpenRouterProvider extends ProviderV3 {
  readonly name: "openrouter"
  readonly client: OpenAIClient
  chat(modelId: string): OpenRouterLanguageModel
  languageModel(modelId: string): OpenRouterLanguageModel
  models: {
    list(options?: { signal?: AbortSignal }): Promise<OpenRouterModel[]>
    get(modelId: string, options?: { signal?: AbortSignal }): Promise<OpenRouterModel | undefined>
  }
  credits(options?: { signal?: AbortSignal }): Promise<OpenRouterCredits>
  generation(id: string, options?: { signal?: AbortSignal }): Promise<OpenRouterGeneration>
}

export function createOpenRouter(settings: OpenRouterSettings = {}): OpenRouterProvider {
  const client = new OpenAIClient({
    ...settings,
    baseURL: settings.baseURL ?? process.env.OPENROUTER_BASE_URL ?? OPENROUTER_BASE_URL,
    headers: {
      ...(settings.appUrl ? { "http-referer": settings.appUrl } : {}),
      ...(settings.appName ? { "x-title": settings.appName } : {}),
      ...settings.headers,
    },
  })

  const getJson = async <T>(path: string, options: { signal?: AbortSignal } = {}): Promise<T> => {
    const url = `${client.baseURL}${path}`
    const response = await (settings.fetch ?? fetch)(url, {
      headers: {
        ...(client.apiKey ? { authorization: `Bearer ${client.apiKey}` } : {}),
        ...(settings.appUrl ? { "http-referer": settings.appUrl } : {}),
        ...(settings.appName ? { "x-title": settings.appName } : {}),
        ...settings.headers,
      },
      signal: options.signal,
    })
    if (!response.ok) throw new Error(`OpenRouter ${path} failed with status ${response.status}: ${await response.text()}`)
    return response.json() as Promise<T>
  }

  const provider: OpenRouterProvider = {
    name: "openrouter",
    client,
    chat: (modelId: string) => new OpenRouterLanguageModel(modelId, settings, client),
    languageModel: (modelId: string) => new OpenRouterLanguageModel(modelId, settings, client),
    models: {
      list: async (options = {}) => (await getJson<{ data: OpenRouterModel[] }>("/models", options)).data,
      get: async (modelId, options = {}) =>
        (await getJson<{ data: OpenRouterModel[] }>("/models", options)).data.find((model) => model.id === modelId),
    },
    credits: (options = {}) => getJson<{ data: OpenRouterCredits }>("/credits", options).then((result) => result.data),
    generation: (id, options = {}) =>
      getJson<{ data: OpenRouterGeneration }>(`/generation?id=${encodeURIComponent(id)}`, options).then((result) => result.data),
  }
  return provider
}

/** Applies routing preferences to a raw OpenAI-compatible request body. */
export function withRouting(body: OpenAIChatRequest, routing: OpenRouterRouting | undefined): OpenAIChatRequest {
  const provider = toProviderPreferences(routing)
  return provider ? { ...body, provider } : body
}
