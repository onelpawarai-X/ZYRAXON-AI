// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { EmbeddingModel, LanguageModel, ModelInfo, Provider } from "./types.ts"
import { NoSuchModelError } from "./errors.ts"
import { DEFAULT_PROVIDER_SEPARATOR } from "./version.ts"

export interface ProviderRegistryOptions {
  separator?: string
  providers?: Record<string, Provider>
}

export interface ResolvedModel {
  provider: Provider
  modelId: string
  providerId: string
  /** The exact string that was resolved, e.g. `anthropic:claude-sonnet-4-5`. */
  modelString: string
}

/**
 * Registry that resolves `provider:model` strings, with aliases and a default
 * provider so callers can pass bare model ids.
 */
export class ProviderRegistry {
  readonly separator: string
  private readonly providers = new Map<string, Provider>()
  private readonly aliases = new Map<string, string>()
  private defaultProviderId: string | undefined

  constructor(options: ProviderRegistryOptions = {}) {
    this.separator = options.separator ?? DEFAULT_PROVIDER_SEPARATOR
    for (const [id, provider] of Object.entries(options.providers ?? {})) this.register(id, provider)
    this.defaultProviderId = Object.keys(options.providers ?? {})[0]
  }

  register(id: string, provider: Provider): this {
    if (!id) throw new Error("Provider id must not be empty")
    if (this.providers.has(id)) throw new Error(`Provider already registered: ${id}`)
    this.providers.set(id, provider)
    return this
  }

  /** Replace an existing provider (useful for tests and hot-swapping). */
  override(id: string, provider: Provider): this {
    this.providers.set(id, provider)
    return this
  }

  unregister(id: string): boolean {
    if (this.defaultProviderId === id) this.defaultProviderId = undefined
    for (const [alias, target] of this.aliases) if (target === id) this.aliases.delete(alias)
    return this.providers.delete(id)
  }

  alias(alias: string, providerId: string): this {
    this.aliases.set(alias, providerId)
    return this
  }

  setDefault(providerId: string): this {
    if (!this.providers.has(providerId)) throw new NoSuchModelError(providerId, "provider")
    this.defaultProviderId = providerId
    return this
  }

  has(id: string): boolean {
    return this.providers.has(this.aliases.get(id) ?? id)
  }

  get(id: string): Provider | undefined {
    return this.providers.get(this.aliases.get(id) ?? id)
  }

  getOrThrow(id: string): Provider {
    const provider = this.get(id)
    if (!provider) throw new NoSuchModelError(id, "provider", `Unknown provider: ${id}`)
    return provider
  }

  list(): Array<{ id: string; provider: Provider }> {
    return [...this.providers.entries()].map(([id, provider]) => ({ id, provider }))
  }

  listAliases(): Array<{ alias: string; providerId: string }> {
    return [...this.aliases.entries()].map(([alias, providerId]) => ({ alias, providerId }))
  }

  /** Split `provider:model`; bare ids fall back to the default provider. */
  parse(modelString: string): { providerId: string; modelId: string } {
    const index = modelString.indexOf(this.separator)
    if (index === -1) {
      if (!this.defaultProviderId) {
        throw new NoSuchModelError(modelString, "provider", `No provider prefix and no default provider set for: ${modelString}`)
      }
      return { providerId: this.defaultProviderId, modelId: modelString }
    }
    const rawProviderId = modelString.slice(0, index)
    const modelId = modelString.slice(index + this.separator.length)
    if (!rawProviderId || !modelId) throw new NoSuchModelError(modelString, "language", `Malformed model string: ${modelString}`)
    return { providerId: this.aliases.get(rawProviderId) ?? rawProviderId, modelId }
  }

  resolve(modelString: string): ResolvedModel {
    const { providerId, modelId } = this.parse(modelString)
    return { provider: this.getOrThrow(providerId), modelId, providerId, modelString }
  }

  languageModel(modelString: string): LanguageModel {
    const resolved = this.resolve(modelString)
    return resolved.provider.languageModel(resolved.modelId)
  }

  embeddingModel(modelString: string): EmbeddingModel {
    const resolved = this.resolve(modelString)
    if (!resolved.provider.embeddingModel) {
      throw new NoSuchModelError(resolved.modelId, "embedding", `Provider ${resolved.providerId} has no embedding models`)
    }
    return resolved.provider.embeddingModel(resolved.modelId)
  }

  async listModels(): Promise<Array<{ providerId: string; models: ModelInfo[] }>> {
    const out: Array<{ providerId: string; models: ModelInfo[] }> = []
    for (const { id, provider } of this.list()) {
      if (!provider.models) continue
      out.push({ providerId: id, models: await provider.models() })
    }
    return out
  }

  async listAllModels(): Promise<ModelInfo[]> {
    const groups = await this.listModels()
    return groups.flatMap((group) => group.models)
  }
}

export function createProviderRegistry(
  providers: Record<string, Provider> = {},
  options: Omit<ProviderRegistryOptions, "providers"> = {},
): ProviderRegistry {
  return new ProviderRegistry({ ...options, providers })
}
