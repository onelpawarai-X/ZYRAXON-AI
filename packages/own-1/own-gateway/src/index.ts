// Copyright (c) 2027 onelpawarai. All rights reserved.

import { APICallError, LoadSettingError, type JSONValue, type ModelInfo } from "@zyraxon-ai/own-provider"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"

export const GATEWAY_BASE_URL = "https://ai-gateway.vercel.sh/v1/ai"

export const GATEWAY_MODELS: ModelInfo[] = [
  { id: "anthropic/claude-sonnet-4-5", name: "Claude Sonnet 4.5", contextWindow: 200000, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "openai/gpt-5", name: "GPT-5", contextWindow: 400000, capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true } },
  { id: "openai/gpt-4.1-mini", name: "GPT-4.1 mini", contextWindow: 1047576, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "google/gemini-2.5-pro", name: "Gemini 2.5 Pro", contextWindow: 1048576, capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true } },
  { id: "xai/grok-4", name: "Grok 4", contextWindow: 256000, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "meta/llama-3.3-70b", name: "Llama 3.3 70B", contextWindow: 131072, capabilities: { streaming: true, toolCalls: true } },
]

export interface GatewayRouting {
  /** Try providers in this order, e.g. ["anthropic", "openai"]. */
  order?: string[]
  /** Only use these providers. */
  only?: string[]
  /** Routing strategy: price, speed or ttft. */
  sort?: "price" | "speed" | "ttft"
  /** Zero-data-retention providers only. */
  zeroDataRetention?: boolean
}

export interface GatewayOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL">> {
  apiKey?: string
  baseURL?: string
  routing?: GatewayRouting
  /** Vercel OIDC token, used by deployments without an API key. */
  oidcToken?: string
  teamId?: string
}

export interface GatewayCredits {
  balance: number
  totalUsed: number
  currency: string
  raw: JSONValue
}

function envKey(): () => string {
  return () => {
    const value = process.env.AI_GATEWAY_API_KEY ?? process.env.VERCEL_OIDC_TOKEN ?? process.env.ZYRAXON_AI_GATEWAY_API_KEY
    if (!value) throw new LoadSettingError("Set AI_GATEWAY_API_KEY (or VERCEL_OIDC_TOKEN) or pass apiKey to createGateway()")
    return value
  }
}

export interface GatewayProvider extends OpenAICompatibleProvider {
  /** Current credit balance for the gateway account. */
  getCredits(): Promise<GatewayCredits>
}

export function createGateway(options: GatewayOptions = {}): GatewayProvider {
  const { apiKey, baseURL, routing, oidcToken, teamId, ...rest } = options
  const base = createOpenAICompatible({
    providerId: "gateway",
    name: "ZYRAXON AI Gateway",
    baseURL: baseURL ?? GATEWAY_BASE_URL,
    apiKey: apiKey ?? (oidcToken ? () => oidcToken : envKey()),
    supportsReasoning: true,
    supportsImages: true,
    supportsStructuredOutputs: true,
    models: GATEWAY_MODELS,
    headers: {
      ...(teamId ? { "x-zyraxon-team": teamId } : {}),
      ...(oidcToken ? { "x-zyraxon-oidc": "1" } : {}),
    },
    transformRequestBody: (body) => {
      if (!routing) return body
      const gateway: Record<string, JSONValue> = {}
      if (routing.order) gateway.order = routing.order
      if (routing.only) gateway.only = routing.only
      if (routing.sort) gateway.sort = routing.sort
      if (routing.zeroDataRetention !== undefined) gateway.zeroDataRetention = routing.zeroDataRetention
      return { ...body, providerOptions: { ...(body.providerOptions as object | undefined), gateway } } as typeof body
    },
    userAgent: "zyraxon-gateway",
    ...rest,
  })

  return Object.assign(base, {
    async getCredits(): Promise<GatewayCredits> {
      const { data, response } = await base.client.requestJson<Record<string, JSONValue>>("/credits")
      if (typeof data !== "object" || data === null) {
        throw new APICallError("Gateway credits response was malformed", { url: response.url, provider: "gateway", isRetryable: false })
      }
      const balance = Number(data.balance ?? data.remaining ?? 0)
      const totalUsed = Number(data.total_used ?? data.used ?? 0)
      return { balance, totalUsed, currency: String(data.currency ?? "USD"), raw: data as JSONValue }
    },
  }) as GatewayProvider
}

export const gateway = createGateway()
