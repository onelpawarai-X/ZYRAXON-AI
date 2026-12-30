// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { LanguageModelUsage, JSONSchema, Prompt } from "@zyraxon-ai/own-provider"

/**
 * Provider-independent token estimator. Deliberately conservative: callers that
 * need exact counts should use the provider's own tokenizer/count endpoint.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0
  let tokens = 0
  const parts = text.match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? []
  for (const part of parts) tokens += Math.max(1, Math.ceil(part.length / 4))
  return tokens
}

export function estimateMessageTokens(message: { role: string; content: unknown }): number {
  const overhead = 4
  const content = message.content
  if (typeof content === "string") return overhead + estimateTokens(content)
  if (Array.isArray(content)) {
    let total = overhead
    for (const part of content) {
      if (typeof part === "string") total += estimateTokens(part)
      else if (part && typeof part === "object") {
        const record = part as Record<string, unknown>
        if (typeof record.text === "string") total += estimateTokens(record.text)
        else total += estimateTokens(JSON.stringify(record))
      }
    }
    return total
  }
  return overhead + estimateTokens(JSON.stringify(content ?? ""))
}

export function estimatePromptTokens(prompt: Prompt): number {
  return prompt.reduce((total, message) => total + estimateMessageTokens(message), 3)
}

export function estimateToolTokens(tools: Array<{ name: string; description?: string; inputSchema: JSONSchema }> | undefined): number {
  if (!tools || tools.length === 0) return 0
  return tools.reduce(
    (total, tool) => total + estimateTokens(tool.name) + estimateTokens(tool.description ?? "") + estimateTokens(JSON.stringify(tool.inputSchema)) + 8,
    0,
  )
}

export interface ModelPricing {
  inputPerMillion: number
  outputPerMillion: number
  cachedInputPerMillion?: number
  cacheWritePerMillion?: number
}

/** Price table in USD per million tokens; used for cost accounting and guardrails. */
export const DEFAULT_PRICING: Record<string, ModelPricing> = {
  "claude-opus-4-1": { inputPerMillion: 15, outputPerMillion: 75, cachedInputPerMillion: 1.5, cacheWritePerMillion: 18.75 },
  "claude-sonnet-4-5": { inputPerMillion: 3, outputPerMillion: 15, cachedInputPerMillion: 0.3, cacheWritePerMillion: 3.75 },
  "claude-haiku-4-5": { inputPerMillion: 1, outputPerMillion: 5, cachedInputPerMillion: 0.1, cacheWritePerMillion: 1.25 },
  "gpt-5": { inputPerMillion: 1.25, outputPerMillion: 10, cachedInputPerMillion: 0.125 },
  "gpt-5-mini": { inputPerMillion: 0.25, outputPerMillion: 2, cachedInputPerMillion: 0.025 },
  "gpt-4.1": { inputPerMillion: 2, outputPerMillion: 8, cachedInputPerMillion: 0.5 },
  "gpt-4o": { inputPerMillion: 2.5, outputPerMillion: 10, cachedInputPerMillion: 1.25 },
  "gemini-2.5-pro": { inputPerMillion: 1.25, outputPerMillion: 10, cachedInputPerMillion: 0.31 },
  "gemini-2.5-flash": { inputPerMillion: 0.3, outputPerMillion: 2.5, cachedInputPerMillion: 0.075 },
  "llama-3.3-70b-versatile": { inputPerMillion: 0.59, outputPerMillion: 0.79 },
  "mistral-large-latest": { inputPerMillion: 2, outputPerMillion: 6 },
  "sonar-pro": { inputPerMillion: 3, outputPerMillion: 15 },
}

export function pricingFor(modelId: string, table: Record<string, ModelPricing> = DEFAULT_PRICING): ModelPricing | undefined {
  if (table[modelId]) return table[modelId]
  const prefix = Object.keys(table)
    .filter((key) => modelId.startsWith(key))
    .sort((a, b) => b.length - a.length)[0]
  return prefix ? table[prefix] : undefined
}

export function estimateCost(usage: LanguageModelUsage, pricing: ModelPricing): number {
  const input = usage.inputTokens ?? 0
  const cached = usage.cachedInputTokens ?? 0
  const cacheWrite = usage.cacheWriteInputTokens ?? 0
  const billableInput = Math.max(0, input - cached - cacheWrite)
  const inputCost = (billableInput / 1_000_000) * pricing.inputPerMillion
  const cachedCost = (cached / 1_000_000) * (pricing.cachedInputPerMillion ?? pricing.inputPerMillion)
  const cacheWriteCost = (cacheWrite / 1_000_000) * (pricing.cacheWritePerMillion ?? pricing.inputPerMillion)
  const outputCost = ((usage.outputTokens ?? 0) / 1_000_000) * pricing.outputPerMillion
  return inputCost + cachedCost + cacheWriteCost + outputCost
}

export interface UsageRecord {
  provider: string
  modelId: string
  usage: LanguageModelUsage
  latencyMs?: number
  costUsd?: number
  timestamp: number
  requestId?: string
}

/** Accumulates token usage per model for budgets, UI and billing reports. */
export class TokenAccountant {
  private readonly records: UsageRecord[] = []
  private readonly pricing: Record<string, ModelPricing>
  private readonly maxRecords: number

  constructor(options: { pricing?: Record<string, ModelPricing>; maxRecords?: number } = {}) {
    this.pricing = options.pricing ?? DEFAULT_PRICING
    this.maxRecords = options.maxRecords ?? 10_000
  }

  record(entry: Omit<UsageRecord, "timestamp" | "costUsd"> & { timestamp?: number }): UsageRecord {
    const pricing = pricingFor(entry.modelId, this.pricing)
    const record: UsageRecord = {
      ...entry,
      timestamp: entry.timestamp ?? Date.now(),
      costUsd: pricing ? estimateCost(entry.usage, pricing) : undefined,
    }
    this.records.push(record)
    if (this.records.length > this.maxRecords) this.records.shift()
    return record
  }

  totals(): {
    inputTokens: number
    outputTokens: number
    totalTokens: number
    reasoningTokens: number
    cachedInputTokens: number
    costUsd: number
    requests: number
  } {
    const total = {
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      reasoningTokens: 0,
      cachedInputTokens: 0,
      costUsd: 0,
      requests: this.records.length,
    }
    for (const record of this.records) {
      total.inputTokens += record.usage.inputTokens ?? 0
      total.outputTokens += record.usage.outputTokens ?? 0
      total.totalTokens += record.usage.totalTokens ?? (record.usage.inputTokens ?? 0) + (record.usage.outputTokens ?? 0)
      total.reasoningTokens += record.usage.reasoningTokens ?? 0
      total.cachedInputTokens += record.usage.cachedInputTokens ?? 0
      total.costUsd += record.costUsd ?? 0
    }
    return total
  }

  byModel(): Record<string, { requests: number; inputTokens: number; outputTokens: number; costUsd: number }> {
    const out: Record<string, { requests: number; inputTokens: number; outputTokens: number; costUsd: number }> = {}
    for (const record of this.records) {
      const key = `${record.provider}:${record.modelId}`
      const bucket = (out[key] ??= { requests: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 })
      bucket.requests++
      bucket.inputTokens += record.usage.inputTokens ?? 0
      bucket.outputTokens += record.usage.outputTokens ?? 0
      bucket.costUsd += record.costUsd ?? 0
    }
    return out
  }

  history(): UsageRecord[] {
    return [...this.records]
  }

  reset(): void {
    this.records.length = 0
  }
}

/** Merges streamed usage fragments (many providers send usage in several chunks). */
export class UsageAccumulator {
  private usage: LanguageModelUsage = {}

  add(fragment: LanguageModelUsage): void {
    const pick = (a?: number, b?: number) => (b === undefined ? a : (a ?? 0) + b)
    this.usage = {
      inputTokens: pick(this.usage.inputTokens, fragment.inputTokens),
      outputTokens: pick(this.usage.outputTokens, fragment.outputTokens),
      reasoningTokens: pick(this.usage.reasoningTokens, fragment.reasoningTokens),
      cachedInputTokens: pick(this.usage.cachedInputTokens, fragment.cachedInputTokens),
      cacheWriteInputTokens: pick(this.usage.cacheWriteInputTokens, fragment.cacheWriteInputTokens),
    }
  }

  set(usage: LanguageModelUsage): void {
    this.usage = { ...this.usage, ...usage }
  }

  snapshot(): LanguageModelUsage {
    return {
      ...this.usage,
      totalTokens: this.usage.totalTokens ?? (this.usage.inputTokens ?? 0) + (this.usage.outputTokens ?? 0),
    }
  }
}
