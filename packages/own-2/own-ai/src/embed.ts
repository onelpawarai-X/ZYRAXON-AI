// Copyright (c) 2027 onelpawarai. All rights reserved.

import { InvalidArgumentError } from "./errors.ts"
import type { EmbeddingModelV3, Usage } from "./types.ts"

export interface EmbedResult {
  embedding: number[]
  usage?: { tokens: number }
  warnings: Array<{ type: string; message: string }>
}

export interface EmbedManyResult {
  embeddings: number[][]
  usage?: { tokens: number }
  warnings: Array<{ type: string; message: string }>
}

export async function embed(options: {
  model: EmbeddingModelV3
  value: string
  abortSignal?: AbortSignal
  headers?: Record<string, string>
}): Promise<EmbedResult> {
  const result = await options.model.doEmbed({
    values: [options.value],
    abortSignal: options.abortSignal,
    headers: options.headers,
  })
  const embedding = result.embeddings[0]
  if (!embedding) throw new InvalidArgumentError("embedding model returned no vectors")
  return { embedding, usage: result.usage, warnings: result.warnings ?? [] }
}

/** Embeds many values, batching to the model's per-call limit. */
export async function embedMany(options: {
  model: EmbeddingModelV3
  values: string[]
  maxRetries?: number
  abortSignal?: AbortSignal
  headers?: Record<string, string>
}): Promise<EmbedManyResult> {
  if (options.values.length === 0) throw new InvalidArgumentError("embedMany requires at least one value")
  const batchSize = options.model.maxEmbeddingsPerCall ?? 512
  const embeddings: number[][] = []
  let tokens = 0
  const warnings: Array<{ type: string; message: string }> = []

  for (let start = 0; start < options.values.length; start += batchSize) {
    const batch = options.values.slice(start, start + batchSize)
    const result = await options.model.doEmbed({ values: batch, abortSignal: options.abortSignal, headers: options.headers })
    embeddings.push(...result.embeddings)
    tokens += result.usage?.tokens ?? 0
    warnings.push(...(result.warnings ?? []))
  }

  return { embeddings, usage: tokens ? { tokens } : undefined, warnings }
}

export function cosineSimilarity(left: number[], right: number[]): number {
  if (left.length !== right.length) throw new InvalidArgumentError("vectors must have the same length", { left: left.length, right: right.length })
  let dot = 0
  let leftNorm = 0
  let rightNorm = 0
  for (let i = 0; i < left.length; i++) {
    dot += left[i]! * right[i]!
    leftNorm += left[i]! ** 2
    rightNorm += right[i]! ** 2
  }
  if (leftNorm === 0 || rightNorm === 0) return 0
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm))
}

export type { Usage }
