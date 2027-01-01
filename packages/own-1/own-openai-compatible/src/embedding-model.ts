// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { EmbeddingCallOptions, EmbeddingModel, EmbeddingResult, JSONValue } from "@zyraxon-ai/own-provider"
import { APICallError } from "@zyraxon-ai/own-provider"
import type { HttpClient } from "@zyraxon-ai/own-provider-utils"
import type { OpenAICompatibleConfig } from "./config.ts"
import { OPENAI_COMPATIBLE_DEFAULTS } from "./config.ts"
import type { OpenAIEmbeddingResponse } from "./types.ts"

export class OpenAICompatibleEmbeddingModel implements EmbeddingModel {
  readonly specificationVersion = "own-v1" as const
  readonly provider: string
  readonly modelId: string
  readonly maxEmbeddingsPerCall = 2048
  readonly supportsParallelCalls = true
  private readonly config: OpenAICompatibleConfig
  private readonly http: HttpClient

  constructor(options: { providerId: string; modelId: string; config: OpenAICompatibleConfig; http: HttpClient }) {
    this.provider = options.providerId
    this.modelId = options.modelId
    this.config = options.config
    this.http = options.http
  }

  async doEmbed(options: EmbeddingCallOptions): Promise<EmbeddingResult> {
    if (options.values.length === 0) {
      return { embeddings: [], usage: { tokens: 0 }, response: {}, warnings: [] }
    }
    const providerOptions = options.providerOptions?.[this.provider] ?? {}
    const body: Record<string, JSONValue> = {
      model: this.modelId,
      input: options.values.length === 1 ? options.values[0] : options.values,
      encoding_format: "float",
      ...(providerOptions as Record<string, JSONValue>),
    }
    const configuredPath = this.config.embeddingsPath
    const path = typeof configuredPath === "function" ? configuredPath(this.modelId) : (configuredPath ?? OPENAI_COMPATIBLE_DEFAULTS.embeddingsPath)
    const { data, response } = await this.http.postJson<OpenAIEmbeddingResponse>(path, body, {
      signal: options.abortSignal,
      headers: options.headers,
      modelId: this.modelId,
    })
    if (!data.data || data.data.length === 0) {
      throw new APICallError("Embedding response contained no data", {
        url: response.url,
        provider: this.provider,
        modelId: this.modelId,
        responseBody: JSON.stringify(data),
        isRetryable: false,
      })
    }
    const sorted = [...data.data].sort((a, b) => a.index - b.index)
    return {
      embeddings: sorted.map((entry) => entry.embedding),
      usage: { tokens: data.usage?.prompt_tokens ?? data.usage?.total_tokens ?? 0 },
      response: { modelId: data.model ?? this.modelId, headers: response.headers, body: data as unknown as JSONValue },
      warnings: [],
    }
  }
}
