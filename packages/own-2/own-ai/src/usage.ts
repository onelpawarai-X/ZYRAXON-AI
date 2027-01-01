// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { ModelMessage, Usage } from "./types.ts"

export const emptyUsage = (): Usage => ({ inputTokens: 0, outputTokens: 0, totalTokens: 0 })

export function addUsage(left: Usage, right: Usage): Usage {
  const inputTokens = (left.inputTokens ?? 0) + (right.inputTokens ?? 0)
  const outputTokens = (left.outputTokens ?? 0) + (right.outputTokens ?? 0)
  const cost = (left.costUsd ?? 0) + (right.costUsd ?? 0)
  return {
    inputTokens,
    outputTokens,
    totalTokens: left.totalTokens !== undefined || right.totalTokens !== undefined ? (left.totalTokens ?? 0) + (right.totalTokens ?? 0) : inputTokens + outputTokens,
    reasoningTokens: (left.reasoningTokens ?? 0) + (right.reasoningTokens ?? 0) || undefined,
    cachedInputTokens: (left.cachedInputTokens ?? 0) + (right.cachedInputTokens ?? 0) || undefined,
    costUsd: cost || undefined,
  }
}

export function normalizeUsage(usage: Usage): Usage {
  const inputTokens = usage.inputTokens ?? 0
  const outputTokens = usage.outputTokens ?? 0
  return { ...usage, inputTokens, outputTokens, totalTokens: usage.totalTokens ?? inputTokens + outputTokens }
}

export interface ModelPricing {
  inputPerMillion: number
  outputPerMillion: number
  cachedInputPerMillion?: number
}

/** Cost estimation for models without provider-reported pricing. */
export function estimateCost(usage: Usage, pricing: ModelPricing): number {
  const input = usage.inputTokens ?? 0
  const output = usage.outputTokens ?? 0
  const cachedCost = (usage.cachedInputTokens ?? 0) * ((pricing.cachedInputPerMillion ?? pricing.inputPerMillion) / 1_000_000)
  const inputCost = Math.max(input - (usage.cachedInputTokens ?? 0), 0) * (pricing.inputPerMillion / 1_000_000)
  const outputCost = output * (pricing.outputPerMillion / 1_000_000)
  return inputCost + outputCost + cachedCost
}

export function withCost(usage: Usage, pricing: ModelPricing | undefined): Usage {
  if (!pricing || usage.costUsd !== undefined) return usage
  return { ...usage, costUsd: estimateCost(usage, pricing) }
}

/** Strips provider-only parts so messages can be replayed to another model. */
export function sanitizeMessages(messages: ModelMessage[]): ModelMessage[] {
  return messages.map((message) => {
    if (message.role === "assistant" && Array.isArray(message.content)) {
      const content = message.content.filter((part) => part.type !== "reasoning")
      return { ...message, content: content.length === 0 ? "" : content }
    }
    return message
  })
}

export function textFromMessages(messages: ModelMessage[]): string {
  return messages
    .map((message) => {
      if (typeof message.content === "string") return `${message.role}: ${message.content}`
      const text = message.content
        .map((part) => (part.type === "text" ? part.text : `[${part.type}]`))
        .join(" ")
      return `${message.role}: ${text}`
    })
    .join("\n")
}
