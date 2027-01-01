// Copyright (c) 2027 onelpawarai. All rights reserved.

import { LoadSettingError, type ModelInfo } from "@zyraxon-ai/own-provider"
import { createOpenAICompatible, type OpenAICompatibleConfig, type OpenAICompatibleProvider } from "@zyraxon-ai/own-openai-compatible"

export const VERCEL_BASE_URL = "https://api.v0.dev/v1"

export const VERCEL_MODELS: ModelInfo[] = [
  { id: "v0-1.5-lg", name: "v0 1.5 Large", contextWindow: 512000, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "v0-1.5-md", name: "v0 1.5 Medium", contextWindow: 128000, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "v0-1.5-sm", name: "v0 1.5 Small", contextWindow: 128000, capabilities: { streaming: true, toolCalls: true, vision: true } },
  { id: "v0-1.0-md", name: "v0 1.0 Medium", contextWindow: 128000, capabilities: { streaming: true, toolCalls: true, vision: true } },
]

export interface VercelOptions extends Partial<Omit<OpenAICompatibleConfig, "providerId" | "baseURL">> {
  apiKey?: string
  baseURL?: string
}

function envKey(): () => string {
  return () => {
    const value = process.env.VERCEL_API_KEY ?? process.env.V0_API_KEY
    if (!value) throw new LoadSettingError("Set VERCEL_API_KEY (or V0_API_KEY) or pass apiKey to createVercel()")
    return value
  }
}

export function createVercel(options: VercelOptions = {}): OpenAICompatibleProvider {
  const { apiKey, baseURL, ...rest } = options
  return createOpenAICompatible({
    providerId: "vercel",
    name: "Vercel v0",
    baseURL: baseURL ?? VERCEL_BASE_URL,
    apiKey: apiKey ?? envKey(),
    supportsImages: true,
    supportsStructuredOutputs: true,
    models: VERCEL_MODELS,
    userAgent: "zyraxon-vercel",
    ...rest,
  })
}

export const vercel = createVercel()
export type { OpenAICompatibleProvider as VercelProvider }
