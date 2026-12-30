// Copyright (c) 2026 onelpawarai. All rights reserved.

/** Lightweight metrics for model calls, tokens and tool execution. */

export interface AIRequestMetric {
  provider: string
  modelId: string
  operation: "generate" | "stream" | "embed" | "object"
  durationMs: number
  inputTokens?: number
  outputTokens?: number
  costUsd?: number
  status: "ok" | "error" | "cached"
  toolCalls?: number
  errorName?: string
}

export class AIRuntimeMetrics {
  readonly requests: AIRequestMetric[] = []
  private readonly maxEntries: number

  constructor(options: { maxEntries?: number } = {}) {
    this.maxEntries = options.maxEntries ?? 1000
  }

  record(metric: AIRequestMetric): void {
    this.requests.push(metric)
    if (this.requests.length > this.maxEntries) this.requests.splice(0, this.requests.length - this.maxEntries)
  }

  summary() {
    const totals = {
      requests: this.requests.length,
      errors: 0,
      cached: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      totalDurationMs: 0,
      toolCalls: 0,
    }
    for (const request of this.requests) {
      if (request.status === "error") totals.errors++
      if (request.status === "cached") totals.cached++
      totals.inputTokens += request.inputTokens ?? 0
      totals.outputTokens += request.outputTokens ?? 0
      totals.costUsd += request.costUsd ?? 0
      totals.totalDurationMs += request.durationMs
      totals.toolCalls += request.toolCalls ?? 0
    }
    return {
      ...totals,
      averageDurationMs: totals.requests === 0 ? 0 : totals.totalDurationMs / totals.requests,
    }
  }

  byModel(): Record<string, { requests: number; inputTokens: number; outputTokens: number; costUsd: number }> {
    const out: Record<string, { requests: number; inputTokens: number; outputTokens: number; costUsd: number }> = {}
    for (const request of this.requests) {
      const key = `${request.provider}:${request.modelId}`
      const entry = (out[key] ??= { requests: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 })
      entry.requests++
      entry.inputTokens += request.inputTokens ?? 0
      entry.outputTokens += request.outputTokens ?? 0
      entry.costUsd += request.costUsd ?? 0
    }
    return out
  }

  reset(): void {
    this.requests.length = 0
  }
}

export const globalAIRuntimeMetrics = new AIRuntimeMetrics()
