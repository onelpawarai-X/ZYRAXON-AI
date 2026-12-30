// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { EmbeddingModel, LanguageModelUsage } from "@zyraxon-ai/own-provider"
import { Semaphore } from "./rate-limit.ts"

export interface EmbedManyResult {
  embeddings: number[][]
  usage: LanguageModelUsage
  warnings: Array<{ type: string; message?: string }>
}

/**
 * Batches embedding calls to the model's per-call limit with bounded
 * parallelism while preserving input order.
 */
export async function embedMany(options: {
  model: EmbeddingModel
  values: string[]
  maxPerCall?: number
  maxParallel?: number
  abortSignal?: AbortSignal
  headers?: Record<string, string>
}): Promise<EmbedManyResult> {
  const { model, values } = options
  const maxPerCall = Math.max(1, options.maxPerCall ?? model.maxEmbeddingsPerCall ?? 96)
  const batches: string[][] = []
  for (let i = 0; i < values.length; i += maxPerCall) batches.push(values.slice(i, i + maxPerCall))
  const semaphore = new Semaphore(options.maxParallel ?? (model.supportsParallelCalls === false ? 1 : 4))

  const results = await Promise.all(
    batches.map((batch, index) =>
      semaphore.run(async () => {
        const result = await model.doEmbed({ values: batch, abortSignal: options.abortSignal, headers: options.headers })
        return { index, result }
      }),
    ),
  )
  results.sort((a, b) => a.index - b.index)

  const embeddings: number[][] = []
  let inputTokens = 0
  const warnings: Array<{ type: string; message?: string }> = []
  for (const { result } of results) {
    embeddings.push(...result.embeddings)
    inputTokens += result.usage?.tokens ?? 0
    warnings.push(...result.warnings.map((warning) => ({ type: warning.type, message: warning.message ?? warning.details })))
  }
  return { embeddings, usage: { inputTokens, totalTokens: inputTokens }, warnings }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0
  let normA = 0
  let normB = 0
  const length = Math.min(a.length, b.length)
  for (let i = 0; i < length; i++) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  if (normA === 0 || normB === 0) return 0
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}
