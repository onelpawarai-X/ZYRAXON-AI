// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  APICallError,
  AuthenticationError,
  NoSuchModelError,
  ProviderRegistry,
  RateLimitError,
  ZyraxonAIError,
  addUsage,
  collectStream,
  createIdGenerator,
  createProvider,
  defaultRetryable,
  extractErrorCode,
  extractErrorMessage,
  generateId,
  mapFinishReason,
  normalizeUsage,
  type LanguageModelStreamPart,
} from "../src/index.ts"

const fakeModel = (provider: string, modelId: string) => ({
  specificationVersion: "own-v1" as const,
  provider,
  modelId,
  async doGenerate() {
    return {
      content: [{ type: "text" as const, text: "hi" }],
      finishReason: { unified: "stop" as const },
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
      response: {},
      warnings: [],
    }
  },
  async doStream() {
    const parts: LanguageModelStreamPart[] = [
      { type: "stream-start", warnings: [] },
      { type: "text-start", id: "t1" },
      { type: "text-delta", id: "t1", delta: "Hello " },
      { type: "text-delta", id: "t1", delta: "world" },
      { type: "text-end", id: "t1" },
      { type: "reasoning-start", id: "r1" },
      { type: "reasoning-delta", id: "r1", delta: "thinking" },
      { type: "reasoning-end", id: "r1" },
      { type: "tool-input-start", id: "call_1", toolName: "search" },
      { type: "tool-input-delta", id: "call_1", delta: '{"q":"x"}' },
      { type: "tool-input-end", id: "call_1" },
      { type: "finish", finishReason: { unified: "tool-calls" }, usage: { inputTokens: 3, outputTokens: 4 } },
    ]
    return {
      stream: new ReadableStream<LanguageModelStreamPart>({
        start(controller) {
          for (const part of parts) controller.enqueue(part)
          controller.close()
        },
      }),
    }
  },
})

describe("errors", () => {
  test("classifies retryable statuses", () => {
    expect(defaultRetryable(429)).toBe(true)
    expect(defaultRetryable(503)).toBe(true)
    expect(defaultRetryable(400)).toBe(false)
    expect(defaultRetryable(401)).toBe(false)
    expect(defaultRetryable(undefined, "socket hang up")).toBe(true)
  })

  test("APICallError carries context and json form", () => {
    const error = new APICallError("boom", { url: "https://x/y", statusCode: 429, responseBody: '{"error":{"message":"slow down","code":"rate"}}' })
    expect(error.isRetryable).toBe(true)
    expect(error.toJSON().statusCode).toBe(429)
    expect(ZyraxonAIError.isInstance(error)).toBe(true)
    expect(APICallError.isInstance(error)).toBe(true)
  })

  test("rate limit and auth errors", () => {
    const rate = new RateLimitError("limited", { url: "u", limit: 10, remaining: 0 })
    expect(rate.statusCode).toBe(429)
    expect(rate.isRetryable).toBe(true)
    const auth = new AuthenticationError("bad key", { url: "u", statusCode: 401 })
    expect(auth.isRetryable).toBe(false)
  })

  test("extracts provider error message and code", () => {
    const body = JSON.stringify({ error: { message: "quota exceeded", code: "insufficient_quota" } })
    expect(extractErrorMessage(body)).toBe("quota exceeded")
    expect(extractErrorCode(body)).toBe("insufficient_quota")
    expect(extractErrorMessage("plain text failure")).toBe("plain text failure")
    expect(extractErrorMessage("<html>oops</html>")).toBeUndefined()
  })
})

describe("registry", () => {
  test("resolves provider:model and aliases", () => {
    const registry = new ProviderRegistry()
    const provider = createProvider({ providerId: "anthropic", languageModel: (id) => fakeModel("anthropic", id) })
    registry.register("anthropic", provider).alias("claude", "anthropic")
    expect(registry.languageModel("anthropic:claude-sonnet-4-5").modelId).toBe("claude-sonnet-4-5")
    expect(registry.resolve("claude:opus").providerId).toBe("anthropic")
    expect(registry.has("claude")).toBe(true)
    expect(registry.list().length).toBe(1)
  })

  test("falls back to the default provider for bare ids", () => {
    const registry = new ProviderRegistry({ providers: { openai: createProvider({ providerId: "openai", languageModel: (id) => fakeModel("openai", id) }) } })
    expect(registry.languageModel("gpt-5").provider).toBe("openai")
  })

  test("raises structured errors for unknown providers and models", () => {
    const registry = new ProviderRegistry()
    expect(() => registry.languageModel("nope:model")).toThrow(NoSuchModelError)
    expect(() => registry.languageModel("bare-model")).toThrow(NoSuchModelError)
    expect(() => registry.setDefault("ghost")).toThrow(NoSuchModelError)
  })

  test("lists models from providers", async () => {
    const registry = new ProviderRegistry({
      providers: {
        x: createProvider({
          providerId: "x",
          languageModel: (id) => fakeModel("x", id),
          models: async () => [{ id: "m1" }, { id: "m2", capabilities: { toolCalls: true } }],
        }),
      },
    })
    expect((await registry.listAllModels()).map((m) => m.id)).toEqual(["m1", "m2"])
  })
})

describe("stream collection and usage", () => {
  test("collects unified stream parts into content", async () => {
    const model = fakeModel("p", "m")
    const { stream } = await model.doStream()
    const result = await collectStream(stream)
    expect(result.content.some((part) => part.type === "text" && part.text === "Hello world")).toBe(true)
    expect(result.content.some((part) => part.type === "reasoning" && part.text === "thinking")).toBe(true)
    const tool = result.content.find((part) => part.type === "tool-call")
    expect(tool?.toolName).toBe("search")
    expect(tool?.input).toEqual({ q: "x" })
    expect(result.finishReason.unified).toBe("tool-calls")
  })

  test("normalizes and adds usage", () => {
    expect(normalizeUsage({ inputTokens: 2, outputTokens: 3 }).totalTokens).toBe(5)
    const total = addUsage({ inputTokens: 1, outputTokens: 2 }, { inputTokens: 3, reasoningTokens: 4 })
    expect(total).toEqual({ inputTokens: 4, outputTokens: 2, reasoningTokens: 4, totalTokens: 6, cachedInputTokens: undefined, cacheWriteInputTokens: undefined })
  })

  test("maps finish reasons", () => {
    expect(mapFinishReason("end_turn").unified).toBe("stop")
    expect(mapFinishReason("max_tokens").unified).toBe("length")
    expect(mapFinishReason("tool_use").unified).toBe("tool-calls")
    expect(mapFinishReason("SAFETY").unified).toBe("content-filter")
    expect(mapFinishReason("weird").unified).toBe("other")
    expect(mapFinishReason(null).unified).toBe("unknown")
  })
})

describe("ids", () => {
  test("generates prefixed ids of the requested size", () => {
    const id = generateId({ prefix: "call", size: 24 })
    expect(id.startsWith("call_")).toBe(true)
    expect(id.length).toBe(29)
    expect(new Set([generateId(), generateId()]).size).toBe(2)
    const gen = createIdGenerator({ prefix: "msg", size: 8 })
    expect(gen()).toMatch(/^msg_[0-9a-zA-Z]{8}$/)
  })
})
