// Copyright (c) 2026 onelpawarai. All rights reserved.

/** Cloudflare AI Gateway provider: URL building, BYOK headers and universal endpoint. */

import type { LanguageModelV3, ProviderV3 } from "@zyraxon-ai/own-ai"
import { OpenAIClient, OpenAILanguageModel, type OpenAIChatRequest, type OpenAIProviderSettings } from "@zyraxon-ai/own-runtime-openai"

export const GATEWAY_BASE_URL = "https://gateway.ai.cloudflare.com/v1"

export type GatewayProvider = "openai" | "anthropic" | "google-ai-studio" | "workers-ai" | "compat" | "azure-openai" | "groq" | "mistral" | (string & {})

export interface GatewayUrlOptions {
  accountId: string
  gatewayId: string
  provider: GatewayProvider
  /** Provider-specific path such as `/v1/chat/completions`. */
  path?: string
  baseUrl?: string
}

export function buildGatewayUrl(options: GatewayUrlOptions): string {
  const base = (options.baseUrl ?? GATEWAY_BASE_URL).replace(/\/$/, "")
  const root = `${base}/${encodeURIComponent(options.accountId)}/${encodeURIComponent(options.gatewayId)}/${options.provider}`
  if (!options.path) return root
  return `${root}${options.path.startsWith("/") ? options.path : `/${options.path}`}`
}

export interface GatewayCacheOptions {
  /** Cache TTL in seconds; 0 disables caching. */
  cacheTtl?: number
  skipCache?: boolean
  /** Log the request/response payload in the gateway dashboard. */
  collectLog?: boolean
}

export interface AiGatewaySettings extends OpenAIProviderSettings {
  accountId: string
  gatewayId: string
  provider?: GatewayProvider
  /** Gateway-authenticated token (`cf-aig-authorization`). */
  gatewayToken?: string
  /** Named BYOK key configured in the gateway. */
  byokAlias?: string
  cache?: GatewayCacheOptions
  /** Overrides the gateway host (useful for self-hosted gateways and tests). */
  gatewayBaseUrl?: string
  /** Metadata forwarded to the gateway for analytics. */
  metadata?: Record<string, string>
}

/** Gateway control headers shared by every request. */
export function gatewayHeaders(settings: AiGatewaySettings): Record<string, string> {
  const headers: Record<string, string> = {}
  if (settings.gatewayToken) headers["cf-aig-authorization"] = `Bearer ${settings.gatewayToken}`
  if (settings.byokAlias) headers["cf-aig-byok-alias"] = settings.byokAlias
  if (settings.cache?.cacheTtl !== undefined) headers["cf-aig-cache-ttl"] = String(settings.cache.cacheTtl)
  if (settings.cache?.skipCache) headers["cf-aig-skip-cache"] = "true"
  if (settings.cache?.collectLog !== undefined) headers["cf-aig-collect-log"] = settings.cache.collectLog ? "true" : "false"
  for (const [key, value] of Object.entries(settings.metadata ?? {})) headers[`cf-aig-metadata-${key}`] = value
  return headers
}

/** OpenAI-compatible universal endpoint path. */
export const UNIVERSAL_PATH = "/compat/chat/completions"

export class AiGatewayLanguageModel implements LanguageModelV3 {
  private readonly inner: OpenAILanguageModel
  readonly specificationVersion = "v3" as const
  readonly provider = "ai-gateway"
  readonly supportedUrls = { "image/*": [/^https?:\/\//, /^data:/] }

  constructor(
    readonly modelId: string,
    client: OpenAIClient,
    settings: AiGatewaySettings,
  ) {
    this.inner = new OpenAILanguageModel(modelId, client, { ...settings, name: "ai-gateway" })
  }

  doGenerate(options: Parameters<LanguageModelV3["doGenerate"]>[0]) {
    return this.inner.doGenerate(options)
  }

  doStream(options: Parameters<LanguageModelV3["doStream"]>[0]) {
    return this.inner.doStream(options)
  }
}

export interface UniversalRequest extends Omit<OpenAIChatRequest, "model"> {
  model: string
  /** Route to a different upstream provider for this request. */
  provider?: GatewayProvider
}

export interface AiGatewayProvider extends ProviderV3 {
  readonly name: "ai-gateway"
  readonly client: OpenAIClient
  readonly url: string
  chat(modelId: string): AiGatewayLanguageModel
  languageModel(modelId: string): AiGatewayLanguageModel
  /** Sends a request through the gateway universal endpoint. */
  universal(request: UniversalRequest, options?: { signal?: AbortSignal; headers?: Record<string, string> }): Promise<unknown>
  /** Streams a universal-endpoint request as SSE chunks. */
  universalStream(request: UniversalRequest, options?: { signal?: AbortSignal }): AsyncGenerator<string, void>
  headers(): Record<string, string>
}

export function createAiGateway(settings: AiGatewaySettings): AiGatewayProvider {
  const provider = settings.provider ?? "compat"
  // A full `baseURL` replaces the gateway root entirely (self-hosted proxies).
  const url = settings.baseURL
    ? settings.baseURL.replace(/\/$/, "")
    : buildGatewayUrl({ accountId: settings.accountId, gatewayId: settings.gatewayId, provider, baseUrl: settings.gatewayBaseUrl })
  const headers = gatewayHeaders(settings)
  const client = new OpenAIClient({
    ...settings,
    apiKey: settings.apiKey,
    baseURL: url,
    headers: { ...headers, ...settings.headers },
  })

  const universalFetch = settings.fetch ?? fetch
  const requestBody = (request: UniversalRequest) => {
    const { provider: override, ...rest } = request
    return { ...rest, ...(override ? { provider: override } : {}) }
  }

  const gatewayProvider: AiGatewayProvider = {
    name: "ai-gateway",
    client,
    url,
    chat: (modelId) => new AiGatewayLanguageModel(modelId, client, settings),
    languageModel: (modelId) => new AiGatewayLanguageModel(modelId, client, settings),
    headers: () => ({ ...headers }),
    async universal(request, options = {}) {
      const response = await universalFetch(`${url}${UNIVERSAL_PATH}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(settings.apiKey ? { authorization: `Bearer ${settings.apiKey}` } : {}),
          ...headers,
          ...settings.headers,
          ...options.headers,
        },
        body: JSON.stringify(requestBody(request)),
        signal: options.signal,
      })
      if (!response.ok) throw new Error(`AI Gateway universal request failed with status ${response.status}: ${await response.text()}`)
      return response.json()
    },
    async *universalStream(request, options = {}) {
      const response = await universalFetch(`${url}${UNIVERSAL_PATH}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "text/event-stream",
          ...(settings.apiKey ? { authorization: `Bearer ${settings.apiKey}` } : {}),
          ...headers,
          ...settings.headers,
        },
        body: JSON.stringify({ ...requestBody(request), stream: true }),
        signal: options.signal,
      })
      if (!response.ok) throw new Error(`AI Gateway stream failed with status ${response.status}`)
      if (!response.body) return
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let index = buffer.indexOf("\n")
        while (index !== -1) {
          const line = buffer.slice(0, index).trim()
          buffer = buffer.slice(index + 1)
          if (line.startsWith("data:")) {
            const data = line.slice(5).trim()
            if (data && data !== "[DONE]") yield data
          }
          index = buffer.indexOf("\n")
        }
      }
    },
  }
  return gatewayProvider
}
