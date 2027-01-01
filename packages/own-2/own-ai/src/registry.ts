// Copyright (c) 2027 onelpawarai. All rights reserved.

import { InvalidArgumentError, LoadAPIKeyError } from "./errors.ts"
import type { EmbeddingModelV3, LanguageModelV3, ProviderV3 } from "./types.ts"

export interface ProviderRegistry {
  languageModel(id: string): LanguageModelV3
  embeddingModel(id: string): EmbeddingModelV3
  textEmbeddingModel(id: string): EmbeddingModelV3
  readonly providers: Record<string, ProviderV3>
}

/** Resolves `provider:model` identifiers against registered providers. */
export function createProviderRegistry(
  providers: Record<string, ProviderV3>,
  options: { separator?: string } = {},
): ProviderRegistry {
  const separator = options.separator ?? ":"
  const resolve = (id: string) => {
    const index = id.indexOf(separator)
    if (index === -1) throw new InvalidArgumentError(`model id must be "provider${separator}modelId"`, { id })
    const providerName = id.slice(0, index)
    const modelId = id.slice(index + separator.length)
    const provider = providers[providerName]
    if (!provider)
      throw new InvalidArgumentError(`unknown provider "${providerName}"`, { available: Object.keys(providers) })
    return { provider, modelId }
  }
  const embeddingFor = (id: string): EmbeddingModelV3 => {
    const { provider, modelId } = resolve(id)
    const model = provider.embeddingModel?.(modelId) ?? provider.textEmbeddingModel?.(modelId)
    if (!model) throw new InvalidArgumentError(`provider "${id}" has no embedding model`)
    return model
  }
  return {
    providers,
    languageModel(id) {
      const { provider, modelId } = resolve(id)
      return provider.languageModel(modelId)
    },
    embeddingModel: embeddingFor,
    textEmbeddingModel: embeddingFor,
  }
}

export interface CustomProviderOptions {
  languageModels?: Record<string, LanguageModelV3>
  embeddingModels?: Record<string, EmbeddingModelV3>
  fallbackProvider?: ProviderV3
}

/** Provider backed by an explicit model map (tests, local models, aliases). */
export function customProvider(options: CustomProviderOptions): ProviderV3 {
  const missing = (modelId: string): never => {
    throw new InvalidArgumentError(`model "${modelId}" is not available in this custom provider`, {
      available: Object.keys(options.languageModels ?? {}),
    })
  }
  return {
    languageModel(modelId) {
      return options.languageModels?.[modelId] ?? options.fallbackProvider?.languageModel(modelId) ?? missing(modelId)
    },
    embeddingModel(modelId) {
      const model = options.embeddingModels?.[modelId] ?? options.fallbackProvider?.embeddingModel?.(modelId)
      if (!model) throw new InvalidArgumentError(`embedding model "${modelId}" is not available`)
      return model
    },
    textEmbeddingModel(modelId) {
      const model = options.embeddingModels?.[modelId] ?? options.fallbackProvider?.textEmbeddingModel?.(modelId)
      if (!model) throw new InvalidArgumentError(`embedding model "${modelId}" is not available`)
      return model
    },
  }
}

/** Reads an API key from options or the environment, failing loudly. */
export function loadApiKey(options: {
  apiKey?: string
  environmentVariableName: string
  providerName: string
  description?: string
}): string {
  const key = options.apiKey ?? process.env[options.environmentVariableName]
  if (!key)
    throw new LoadAPIKeyError(
      `${options.providerName} API key is missing. Pass apiKey or set ${options.environmentVariableName}${
        options.description ? ` (${options.description})` : ""
      }.`,
    )
  return key
}

export function withoutTrailingSlash(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url
}

export function withLeadingSlash(path: string): string {
  return path.startsWith("/") ? path : `/${path}`
}

export function joinUrl(base: string, path: string): string {
  return `${withoutTrailingSlash(base)}${withLeadingSlash(path)}`
}
