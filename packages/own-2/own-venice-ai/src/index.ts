// Copyright (c) 2027 onelpawarai. All rights reserved.

/** Venice AI provider: venice_parameters, model specs, private models and web search. */

import type { LanguageModelV3, ProviderV3, Usage } from "@zyraxon-ai/own-ai"
import {
  OpenAIClient,
  OpenAILanguageModel,
  mapUsage,
  type OpenAIChatRequest,
  type OpenAIProviderSettings,
} from "@zyraxon-ai/own-runtime-openai"

export const VENICE_BASE_URL = "https://api.venice.ai/api/v1"

export interface VeniceParameters {
  /** Prepends Venice's system prompt with model capabilities and guidelines. */
  includeVeniceSystemPrompt?: boolean
  enableWebSearch?: "auto" | "on" | "off"
  enableWebCitations?: boolean
  enableWebScraping?: boolean
  stripThinkingResponse?: boolean
  disableThinking?: boolean
  /** Persona slug applied server-side. */
  characterSlug?: string
}

export interface VeniceSettings extends OpenAIProviderSettings {
  venice?: VeniceParameters
  /** Use a private (non-logged) model variant. */
  privateModel?: boolean
}

export interface VeniceModelSpec {
  id: string
  object?: string
  type?: string
  owned_by?: string
  model_spec?: {
    name?: string
    availableContextTokens?: number
    maxCompletionTokens?: number
    capabilities?: Record<string, boolean>
    pricing?: Record<string, { usd?: number; diem?: number }>
    privacy?: string
    offline?: boolean
    traits?: string[]
  }
}

/** Maps camelCase options to Venice's snake_case `venice_parameters`. */
export function toVeniceParameters(parameters: VeniceParameters | undefined): Record<string, unknown> | undefined {
  if (!parameters) return undefined
  const output: Record<string, unknown> = {}
  if (parameters.includeVeniceSystemPrompt !== undefined)
    output.include_venice_system_prompt = parameters.includeVeniceSystemPrompt
  if (parameters.enableWebSearch !== undefined) output.enable_web_search = parameters.enableWebSearch
  if (parameters.enableWebCitations !== undefined) output.enable_web_citations = parameters.enableWebCitations
  if (parameters.enableWebScraping !== undefined) output.enable_web_scraping = parameters.enableWebScraping
  if (parameters.stripThinkingResponse !== undefined) output.strip_thinking_response = parameters.stripThinkingResponse
  if (parameters.disableThinking !== undefined) output.disable_thinking = parameters.disableThinking
  if (parameters.characterSlug !== undefined) output.character_slug = parameters.characterSlug
  return Object.keys(output).length > 0 ? output : undefined
}

/** Venice reports request cost in `usage.cost` (USD). */
export function mapVeniceUsage(usage: Record<string, unknown> | null | undefined): Usage {
  const base = mapUsage(usage as never) as Usage
  const cost = usage?.cost
  if (typeof cost === "number") return { ...base, costUsd: cost }
  return base
}

export class VeniceLanguageModel implements LanguageModelV3 {
  private readonly inner: OpenAILanguageModel
  readonly specificationVersion = "v3" as const
  readonly provider = "venice"
  readonly supportedUrls = { "image/*": [/^https?:\/\//, /^data:/] }

  constructor(
    readonly modelId: string,
    private readonly settings: VeniceSettings,
    client: OpenAIClient,
  ) {
    this.inner = new OpenAILanguageModel(modelId, client, {
      ...settings,
      name: "venice",
      mapUsage: mapVeniceUsage,
    })
  }

  /** Effective model id, honouring the private-model variant suffix. */
  get effectiveModelId(): string {
    if (!this.settings.privateModel) return this.modelId
    return this.modelId.endsWith("-private") ? this.modelId : `${this.modelId}-private`
  }

  doGenerate(options: Parameters<LanguageModelV3["doGenerate"]>[0]) {
    return this.inner.doGenerate(this.withVenice(options))
  }

  doStream(options: Parameters<LanguageModelV3["doStream"]>[0]) {
    return this.inner.doStream(this.withVenice(options))
  }

  private withVenice(options: Parameters<LanguageModelV3["doGenerate"]>[0]) {
    const perCall = (options.providerOptions?.venice ?? {}) as Record<string, unknown>
    const { venice_parameters: overrides, ...rest } = perCall as {
      venice_parameters?: VeniceParameters
      [key: string]: unknown
    }
    const merged = toVeniceParameters({ ...this.settings.venice, ...overrides })
    return {
      ...options,
      providerOptions: {
        ...options.providerOptions,
        venice: {
          ...rest,
          model: this.effectiveModelId,
          ...(merged ? { venice_parameters: merged } : {}),
        },
      },
    }
  }
}

export interface VeniceProvider extends ProviderV3 {
  readonly name: "venice"
  readonly client: OpenAIClient
  chat(modelId: string): VeniceLanguageModel
  languageModel(modelId: string): VeniceLanguageModel
  models: {
    list(options?: { signal?: AbortSignal }): Promise<VeniceModelSpec[]>
    get(modelId: string, options?: { signal?: AbortSignal }): Promise<VeniceModelSpec | undefined>
  }
  /** Venice-specific image generation endpoint. */
  image(request: { prompt: string; model?: string; width?: number; height?: number; steps?: number; [key: string]: unknown }, options?: { signal?: AbortSignal }): Promise<{ images: string[]; request?: unknown }>
}

export function createVenice(settings: VeniceSettings = {}): VeniceProvider {
  const client = new OpenAIClient({
    ...settings,
    baseURL: settings.baseURL ?? process.env.VENICE_BASE_URL ?? VENICE_BASE_URL,
  })

  const getJson = async <T>(path: string, options: { signal?: AbortSignal } = {}): Promise<T> => {
    const response = await (settings.fetch ?? fetch)(`${client.baseURL}${path}`, {
      headers: {
        ...(client.apiKey ? { authorization: `Bearer ${client.apiKey}` } : {}),
        ...settings.headers,
      },
      signal: options.signal,
    })
    if (!response.ok) throw new Error(`Venice ${path} failed with status ${response.status}: ${await response.text()}`)
    return response.json() as Promise<T>
  }

  return {
    name: "venice",
    client,
    chat: (modelId) => new VeniceLanguageModel(modelId, settings, client),
    languageModel: (modelId) => new VeniceLanguageModel(modelId, settings, client),
    models: {
      list: async (options = {}) => (await getJson<{ data: VeniceModelSpec[] }>("/models", options)).data,
      get: async (modelId, options = {}) =>
        (await getJson<{ data: VeniceModelSpec[] }>("/models", options)).data.find((model) => model.id === modelId),
    },
    image: async (request, options = {}) => {
      const response = await (settings.fetch ?? fetch)(`${client.baseURL}/image/generate`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(client.apiKey ? { authorization: `Bearer ${client.apiKey}` } : {}),
          ...settings.headers,
        },
        body: JSON.stringify(request),
        signal: options.signal,
      })
      if (!response.ok) throw new Error(`Venice image generation failed with status ${response.status}`)
      return response.json() as Promise<{ images: string[]; request?: unknown }>
    },
  }
}

/** Adds venice_parameters to a raw OpenAI-compatible body (for custom transports). */
export function withVeniceParameters(body: OpenAIChatRequest, parameters: VeniceParameters | undefined): OpenAIChatRequest {
  const mapped = toVeniceParameters(parameters)
  return mapped ? { ...body, venice_parameters: mapped } : body
}
