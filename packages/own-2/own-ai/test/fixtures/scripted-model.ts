// Copyright (c) 2026 onelpawarai. All rights reserved.

import type {
  EmbeddingModelV3,
  LanguageModelCallOptions,
  LanguageModelGenerateResult,
  LanguageModelStreamPart,
  LanguageModelV3,
} from "@zyraxon-ai/own-ai"

export type GenerateScript = LanguageModelGenerateResult | ((options: LanguageModelCallOptions) => LanguageModelGenerateResult)

export interface ScriptedModelOptions {
  provider?: string
  modelId?: string
  generate?: GenerateScript[]
  stream?: LanguageModelStreamPart[][]
  onGenerate?: (options: LanguageModelCallOptions, call: number) => Promise<LanguageModelGenerateResult> | LanguageModelGenerateResult
}

/** Deterministic model double that replays scripted responses with real streaming semantics. */
export function scriptedModel(options: ScriptedModelOptions = {}): LanguageModelV3 & {
  calls: LanguageModelCallOptions[]
  readonly streamCalls: number
} {
  const generateScript = [...(options.generate ?? [])]
  const streamScript = [...(options.stream ?? [])]
  const calls: LanguageModelCallOptions[] = []
  let streamCalls = 0

  return {
    specificationVersion: "v3",
    provider: options.provider ?? "scripted",
    modelId: options.modelId ?? "scripted-1",
    calls,
    get streamCalls() {
      return streamCalls
    },
    async doGenerate(callOptions) {
      calls.push(callOptions)
      if (options.onGenerate) return options.onGenerate(callOptions, calls.length)
      const next = generateScript.shift()
      if (!next) throw new Error("scripted model: no generate response left")
      return typeof next === "function" ? next(callOptions) : next
    },
    async doStream(callOptions) {
      calls.push(callOptions)
      streamCalls++
      const parts = streamScript.shift()
      if (!parts) throw new Error("scripted model: no stream response left")
      return {
        stream: new ReadableStream<LanguageModelStreamPart>({
          start(controller) {
            for (const part of parts) controller.enqueue(part)
            controller.close()
          },
        }),
      }
    },
  }
}

export function textResult(text: string, extra: Partial<LanguageModelGenerateResult> = {}): LanguageModelGenerateResult {
  return {
    content: [{ type: "text", text }],
    finishReason: "stop",
    usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    ...extra,
  }
}

export function toolCallResult(
  toolName: string,
  input: unknown,
  extra: Partial<LanguageModelGenerateResult> = {},
): LanguageModelGenerateResult {
  return {
    content: [{ type: "tool-call", toolCallId: `call-${toolName}`, toolName, input }],
    finishReason: "tool-calls",
    usage: { inputTokens: 12, outputTokens: 4, totalTokens: 16 },
    ...extra,
  }
}

export function textStreamParts(text: string, id = "t1"): LanguageModelStreamPart[] {
  return [
    { type: "stream-start" },
    { type: "text-start", id },
    ...text.split("").map((char) => ({ type: "text-delta" as const, id, delta: char })),
    { type: "text-end", id },
    { type: "finish", finishReason: "stop", usage: { inputTokens: 7, outputTokens: text.length, totalTokens: 7 + text.length } },
  ]
}

export function scriptedEmbeddingModel(dimensions = 4): EmbeddingModelV3 & { calls: number } {
  const model = {
    specificationVersion: "v3" as const,
    provider: "scripted",
    modelId: "embed-1",
    maxEmbeddingsPerCall: 2,
    calls: 0,
    async doEmbed(options: { values: string[] }) {
      model.calls++
      return {
        embeddings: options.values.map((value) => {
          const vector = new Array(dimensions).fill(0)
          for (let i = 0; i < value.length; i++) vector[i % dimensions] += value.charCodeAt(i) / 1000
          return vector
        }),
        usage: { tokens: options.values.join("").length },
      }
    },
  }
  return model
}
