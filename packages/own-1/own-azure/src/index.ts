// Copyright (c) 2026 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo } from "@zyraxon-ai/own-provider"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"

export const AZURE_DEFAULT_API_VERSION = "2024-10-21"
export const AZURE_MODELS: ModelInfo[] = [
  { id: "gpt-5", name: "GPT-5 (Azure deployment)", contextWindow: 400000, capabilities: { streaming: true, toolCalls: true, reasoning: true, vision: true } },
  { id: "gpt-4.1", name: "GPT-4.1 (Azure deployment)", contextWindow: 1047576, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "gpt-4o", name: "GPT-4o (Azure deployment)", contextWindow: 128000, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "o4-mini", name: "o4-mini (Azure deployment)", contextWindow: 200000, capabilities: { streaming: true, toolCalls: true, reasoning: true } },
  { id: "text-embedding-3-large", name: "Text Embedding 3 Large", type: "embedding" },
]

export interface AzureOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL" | "chatPath" | "embeddingsPath" | "authHeader">> {
  /** Azure resource name; ignored when baseURL is given. */
  resourceName?: string
  baseURL?: string
  apiKey?: string
  /** Azure OpenAI REST api-version (default 2024-10-21). */
  apiVersion?: string
  /** Entra ID (AAD) token provider; switches auth from api-key to bearer. */
  tokenProvider?: () => string | Promise<string>
  /** Path prefix for the deployment routes. */
  pathPrefix?: string
}

function envKey(): () => string {
  return () => {
    const value = process.env.AZURE_OPENAI_API_KEY ?? process.env.AZURE_API_KEY
    if (!value) throw new LoadSettingError("Set AZURE_OPENAI_API_KEY or pass apiKey to createAzure()")
    return value
  }
}

function resolveBaseURL(options: AzureOptions): string {
  if (options.baseURL) return options.baseURL
  const resource = options.resourceName ?? process.env.AZURE_RESOURCE_NAME
  if (!resource) throw new LoadSettingError("Pass resourceName, baseURL or set AZURE_RESOURCE_NAME for Azure OpenAI")
  return `https://${resource}.openai.azure.com`
}

export function createAzure(options: AzureOptions = {}): OpenAICompatibleProvider {
  const { resourceName: _resourceName, baseURL, apiKey, apiVersion, tokenProvider, pathPrefix, ...rest } = options
  const prefix = pathPrefix ?? "/openai/deployments"
  const version = apiVersion ?? process.env.AZURE_OPENAI_API_VERSION ?? AZURE_DEFAULT_API_VERSION
  const useBearer = typeof tokenProvider === "function"
  return createOpenAICompatible({
    providerId: "azure",
    name: "Azure OpenAI",
    baseURL: resolveBaseURL({ ...options, resourceName: _resourceName }),
    apiKey: useBearer ? (tokenProvider as () => string | Promise<string>) : (apiKey ?? envKey()),
    authHeader: useBearer ? (token: string) => ({ authorization: `Bearer ${token}` }) : (key: string) => ({ "api-key": key }),
    chatPath: (deployment) => `${prefix}/${encodeURIComponent(deployment)}/chat/completions`,
    embeddingsPath: (deployment) => `${prefix}/${encodeURIComponent(deployment)}/embeddings`,
    modelsPath: "/openai/models",
    queryParams: { "api-version": version },
    supportsReasoning: true,
    supportsImages: true,
    supportsStructuredOutputs: true,
    defaultEmbeddingModel: "text-embedding-3-large",
    models: AZURE_MODELS,
    userAgent: "zyraxon-azure",
    ...rest,
  })
}

/** Azure provider bound to a single resource; call languageModel(deploymentName). */
export const azure = createAzure
export type { OpenAICompatibleProvider as AzureProvider }
