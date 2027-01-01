// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, test } from "bun:test"
import { expect } from "../../testkit/src/index.ts"
import {
  AIRuntimeMetrics,
  APICallError,
  InvalidToolInputError,
  NoObjectGeneratedError,
  NoSuchToolError,
  ResponseCache,
  RetryError,
  StreamingJsonParser,
  ToolLoopAgent,
  cacheKeyFor,
  cosineSimilarity,
  createProviderRegistry,
  customProvider,
  decodeDataStream,
  defaultSettingsMiddleware,
  embed,
  embedMany,
  estimateCost,
  extractJson,
  extractReasoningMiddleware,
  formatSSE,
  generateObject,
  generateText,
  hasToolCall,
  parsePartialJson,
  parseSSEStream,
  retryWithExponentialBackoff,
  simulateStreamingMiddleware,
  stepCountIs,
  streamObject,
  streamText,
  tool,
  validateSchema,
  wrapLanguageModel,
} from "@zyraxon-ai/own-ai"
import { scriptedEmbeddingModel, scriptedModel, textResult, textStreamParts, toolCallResult } from "./fixtures/scripted-model.ts"

describe("generateText", () => {
  test("returns text, usage and response metadata", async () => {
    const model = scriptedModel({ generate: [textResult("hello world", { response: { id: "resp_1", modelId: "scripted-1" } })] })
    const result = await generateText({ model, system: "be nice", prompt: "hi", temperature: 0.2 })
    expect(result.text).toBe("hello world")
    expect(result.finishReason).toBe("stop")
    expect(result.totalUsage).toEqual({ inputTokens: 10, outputTokens: 5, totalTokens: 15 })
    expect(result.response.id).toBe("resp_1")
    expect(model.calls[0]!.prompt[0]).toEqual({ role: "system", content: "be nice" })
    expect(model.calls[0]!.temperature).toBe(0.2)
  })

  test("rejects ambiguous prompt+messages", async () => {
    const model = scriptedModel({ generate: [textResult("x")] })
    await expect(
      generateText({ model, prompt: "hi", messages: [{ role: "user", content: "other" }] }),
    ).rejects.toThrow()
  })

  test("executes tool calls across steps and feeds results back", async () => {
    const executed: unknown[] = []
    const model = scriptedModel({
      generate: [toolCallResult("add", { a: 2, b: 3 }), textResult("the answer is 5")],
    })
    const result = await generateText({
      model,
      prompt: "add 2 and 3",
      maxSteps: 3,
      tools: {
        add: tool<{ a: number; b: number }, number>({
          description: "adds two numbers",
          inputSchema: {
            type: "object",
            properties: { a: { type: "number" }, b: { type: "number" } },
            required: ["a", "b"],
            additionalProperties: false,
          },
          execute: (input) => {
            executed.push(input)
            return input.a + input.b
          },
        }),
      },
    })
    expect(executed).toEqual([{ a: 2, b: 3 }])
    expect(result.toolResults[0]).toMatchObject({ toolName: "add", output: 5 })
    expect(result.steps).toHaveLength(2)
    expect(result.text).toBe("the answer is 5")
    const secondPrompt = model.calls[1]!.prompt
    expect(secondPrompt.at(-1)!.role).toBe("tool")
    expect(secondPrompt.at(-2)!.role).toBe("assistant")
  })

  test("reports unknown tools and invalid inputs as tool errors without throwing", async () => {
    const model = scriptedModel({
      generate: [toolCallResult("nope", {}), toolCallResult("add", { a: "x" }), textResult("done")],
    })
    const result = await generateText({
      model,
      prompt: "go",
      maxSteps: 4,
      tools: {
        add: tool({
          inputSchema: { type: "object", properties: { a: { type: "number" } }, required: ["a"] },
          execute: () => 1,
        }),
      },
    })
    expect(result.steps[0]!.toolResults[0]!.isError).toBe(true)
    expect(result.steps[1]!.toolResults[0]!.isError).toBe(true)
    expect(result.text).toBe("done")
  })

  test("honours stopWhen and stepCountIs", async () => {
    const model = scriptedModel({ generate: [toolCallResult("ping", {}), toolCallResult("ping", {}), textResult("end")] })
    const result = await generateText({
      model,
      prompt: "go",
      maxSteps: 10,
      stopWhen: hasToolCall("ping"),
      tools: { ping: tool({ inputSchema: { type: "object" }, execute: () => "pong" }) },
    })
    expect(result.steps).toHaveLength(1)
    expect(stepCountIs(1)({ steps: result.steps })).toBe(true)
  })

  test("retries retryable API errors and surfaces RetryError", async () => {
    let attempts = 0
    const flaky = scriptedModel({
      onGenerate: () => {
        attempts++
        if (attempts < 3)
          throw new APICallError({ message: "rate limited", url: "https://example.test/v1", statusCode: 429 })
        return textResult("recovered")
      },
    })
    const result = await generateText({ model: flaky, prompt: "hi", maxRetries: 3, retryDelayMs: 1 })
    expect(result.text).toBe("recovered")
    expect(attempts).toBe(3)

    const alwaysFails = scriptedModel({
      onGenerate: () => {
        throw new APICallError({ message: "boom", url: "https://example.test/v1", statusCode: 500 })
      },
    })
    await expect(generateText({ model: alwaysFails, prompt: "hi", maxRetries: 1, retryDelayMs: 1 })).rejects.toThrow(RetryError)
  })

  test("caches identical requests", async () => {
    const model = scriptedModel({ generate: [textResult("cached")] })
    const cache = new ResponseCache<import("@zyraxon-ai/own-ai").LanguageModelGenerateResult>()
    const first = await generateText({ model, prompt: "same", cache })
    const second = await generateText({ model, prompt: "same", cache })
    expect(first.text).toBe("cached")
    expect(second.text).toBe("cached")
    expect(model.calls).toHaveLength(1)
    expect(cache.stats().hits).toBe(1)
  })

  test("records metrics and estimates cost", async () => {
    const metrics = new AIRuntimeMetrics()
    const model = scriptedModel({ generate: [textResult("priced")] })
    await generateText({ model, prompt: "hi", metrics, pricing: { inputPerMillion: 1000, outputPerMillion: 2000 } })
    const summary = metrics.summary()
    expect(summary.requests).toBe(1)
    expect(summary.inputTokens).toBe(10)
    expect(summary.costUsd).toBeCloseTo(0.02, 6)
    expect(metrics.byModel()["scripted:scripted-1"]!.requests).toBe(1)
    expect(estimateCost({ inputTokens: 1_000_000, outputTokens: 0 }, { inputPerMillion: 1, outputPerMillion: 2 })).toBe(1)
  })
})

describe("streamText", () => {
  test("streams typed parts and resolves aggregates", async () => {
    const model = scriptedModel({ stream: [textStreamParts("hello")] })
    const result = streamText({ model, prompt: "hi" })
    const parts = []
    for await (const part of result.fullStream) parts.push(part)
    expect(parts[0]!.type).toBe("start")
    expect(parts.filter((part) => part.type === "text-delta")).toHaveLength(5)
    expect(parts.at(-1)!.type).toBe("finish")
    expect(await result.text).toBe("hello")
    expect((await result.totalUsage).outputTokens).toBe(5)
    expect(await result.finishReason).toBe("stop")
  })

  test("runs the tool loop while streaming", async () => {
    const model = scriptedModel({
      stream: [
        [
          { type: "stream-start" },
          { type: "tool-input-start", id: "c1", toolName: "lookup" },
          { type: "tool-input-delta", id: "c1", delta: '{"q":' },
          { type: "tool-input-delta", id: "c1", delta: '"cats"}' },
          { type: "tool-call", toolCallId: "c1", toolName: "lookup", input: '{"q":"cats"}' },
          { type: "finish", finishReason: "tool-calls", usage: { inputTokens: 5, outputTokens: 2 } },
        ],
        textStreamParts("cats are great"),
      ],
    })
    const result = streamText({
      model,
      prompt: "look up cats",
      maxSteps: 3,
      tools: {
        lookup: tool<{ q: string }, string>({
          inputSchema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] },
          execute: (input) => `result:${input.q}`,
        }),
      },
    })
    const parts = []
    for await (const part of result.fullStream) parts.push(part)
    expect(parts.some((part) => part.type === "tool-call")).toBe(true)
    expect(parts.some((part) => part.type === "tool-result")).toBe(true)
    expect(await result.text).toBe("cats are great")
    expect((await result.toolResults)[0]!.output).toBe("result:cats")
    expect((await result.steps)).toHaveLength(2)
    expect(model.streamCalls).toBe(2)
  })

  test("encodes a data stream and reads it back", async () => {
    const model = scriptedModel({ stream: [textStreamParts("ok")] })
    const result = streamText({ model, prompt: "hi" })
    const response = result.toDataStreamResponse()
    expect(response.headers.get("x-vercel-ai-data-stream")).toBe("v1")
    const body = await response.text()
    const parts = decodeDataStream(body)
    expect(parts.filter((part) => part.type === "text").map((part) => (part as { textDelta: string }).textDelta).join("")).toBe("ok")
    expect(parts.at(-1)!.type).toBe("finish")
  })

  test("textStream yields raw text chunks", async () => {
    const model = scriptedModel({ stream: [textStreamParts("abc")] })
    const result = streamText({ model, prompt: "hi" })
    const chunks: string[] = []
    for await (const chunk of result.textStream) chunks.push(chunk)
    expect(chunks.join("")).toBe("abc")
  })

  test("propagates model stream errors through the stream", async () => {
    const failing = scriptedModel({})
    const result = streamText({ model: failing, prompt: "hi", maxRetries: 0 })
    const parts = []
    for await (const part of result.fullStream) parts.push(part)
    expect(parts.some((part) => part.type === "error")).toBe(true)
    await expect(result.text).rejects.toThrow("no stream response left")
    await expect(result.steps).rejects.toThrow()
  })
})

describe("generateObject / streamObject", () => {
  const schema = {
    type: "object",
    properties: { name: { type: "string" }, age: { type: "integer" } },
    required: ["name", "age"],
    additionalProperties: false,
  }

  test("parses fenced JSON", async () => {
    const model = scriptedModel({ generate: [textResult('```json\n{"name":"Ada","age":36}\n```')] })
    const result = await generateObject<{ name: string; age: number }>({ model, prompt: "who", schema })
    expect(result.object).toEqual({ name: "Ada", age: 36 })
  })

  test("retries when the object does not match the schema", async () => {
    const model = scriptedModel({ generate: [textResult('{"name":"Ada"}'), textResult('{"name":"Ada","age":36}')] })
    const result = await generateObject<{ name: string; age: number }>({ model, prompt: "who", schema, maxOutputRetries: 1 })
    expect(result.object.age).toBe(36)
    expect(model.calls).toHaveLength(2)
  })

  test("throws NoObjectGeneratedError after exhausting retries", async () => {
    const model = scriptedModel({ generate: [textResult("not json"), textResult("still not json")] })
    await expect(generateObject({ model, prompt: "who", schema, maxOutputRetries: 1 })).rejects.toThrow(NoObjectGeneratedError)
  })

  test("tool mode uses a forced tool call", async () => {
    const model = scriptedModel({ generate: [toolCallResult("json", { name: "Ada", age: 36 })] })
    const result = await generateObject<{ name: string; age: number }>({ model, prompt: "who", schema, mode: "tool" })
    expect(result.object.name).toBe("Ada")
    expect(model.calls[0]!.toolChoice).toEqual({ type: "tool", toolName: "json" })
  })

  test("streamObject emits growing partial objects", async () => {
    const model = scriptedModel({ stream: [textStreamParts('{"name":"Ada","age":36}')] })
    const result = streamObject<{ name?: string; age?: number }>({ model, prompt: "who", schema })
    const snapshots: Array<{ name?: string; age?: number }> = []
    for await (const snapshot of result.partialObjectStream) snapshots.push(snapshot)
    expect(snapshots.at(-1)).toEqual({ name: "Ada", age: 36 })
    expect(await result.object).toEqual({ name: "Ada", age: 36 })
  })
})

describe("structured helpers", () => {
  test("validates JSON schema subsets", () => {
    const schema = {
      type: "object",
      properties: {
        tags: { type: "array", items: { type: "string" }, minItems: 1 },
        mode: { enum: ["a", "b"] },
        nested: { anyOf: [{ type: "number" }, { type: "boolean" }] },
      },
      required: ["tags", "mode"],
      additionalProperties: false,
    }
    expect(validateSchema(schema, { tags: ["x"], mode: "a", nested: true })).toEqual([])
    const issues = validateSchema(schema, { tags: [], mode: "z", extra: 1 })
    expect(issues.map((issue) => issue.code)).toEqual(["min_items", "invalid_enum", "additional_property"])
  })

  test("repairs truncated JSON", () => {
    expect(parsePartialJson('{"a":1,"b":[1,2').value).toEqual({ a: 1, b: [1, 2] })
    expect(parsePartialJson('{"a":"unfinished').value).toEqual({ a: "unfinished" })
    expect(parsePartialJson("").isComplete).toBe(false)
    const parser = new StreamingJsonParser()
    const first = parser.push('{"list":[1,')
    expect(first.changed).toBe(true)
    const second = parser.push("2]}")
    expect(second.isComplete).toBe(true)
    expect(second.value).toEqual({ list: [1, 2] })
    expect(extractJson("Here you go: {\"ok\":true} thanks")).toEqual({ ok: true })
  })

  test("SSE parsing survives chunk boundaries", async () => {
    const encoder = new TextEncoder()
    const payload = 'event: message\ndata: {"a":1}\n\ndata: line1\ndata: line2\n\n: comment\n\ndata: done\n\n'
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of payload.split("")) controller.enqueue(encoder.encode(chunk))
        controller.close()
      },
    })
    const events = []
    for await (const event of parseSSEStream(stream)) events.push(event)
    expect(events).toHaveLength(3)
    expect(events[0]).toEqual({ event: "message", data: '{"a":1}' })
    expect(events[1]!.data).toBe("line1\nline2")
    expect(events[2]!.data).toBe("done")
    expect(formatSSE({ event: "x", data: "y" })).toBe("event: x\ndata: y\n\n")
  })

  test("cache keys are stable across key order", () => {
    expect(cacheKeyFor({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe(cacheKeyFor({ a: [1, { c: 3, d: 2 }], b: 1 }))
  })

  test("retry honours abort and retry-after", async () => {
    const controller = new AbortController()
    let attempts = 0
    const promise = retryWithExponentialBackoff(
      async () => {
        attempts++
        throw new APICallError({
          message: "slow down",
          url: "https://example.test",
          statusCode: 429,
          responseHeaders: { "retry-after": "0" },
        })
      },
      { maxRetries: 5, abortSignal: controller.signal },
    )
    setTimeout(() => controller.abort(), 5)
    await expect(promise).rejects.toThrow()
    expect(attempts).toBeGreaterThan(0)
  })
})

describe("embeddings", () => {
  test("embeds single and batched values", async () => {
    const model = scriptedEmbeddingModel(3)
    const single = await embed({ model, value: "hello" })
    expect(single.embedding).toHaveLength(3)
    const many = await embedMany({ model, values: ["a", "b", "c", "d", "e"] })
    expect(many.embeddings).toHaveLength(5)
    expect(model.calls).toBe(1 + 3)
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1)
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0)
    expect(() => cosineSimilarity([1], [1, 2])).toThrow()
  })
})

describe("registry and providers", () => {
  test("resolves provider:model ids", async () => {
    const model = scriptedModel({ generate: [textResult("via registry")] })
    const embedding = scriptedEmbeddingModel()
    const registry = createProviderRegistry({
      scripted: customProvider({ languageModels: { "scripted-1": model }, embeddingModels: { "embed-1": embedding } }),
    })
    const result = await generateText({ model: registry.languageModel("scripted:scripted-1"), prompt: "hi" })
    expect(result.text).toBe("via registry")
    expect(registry.embeddingModel("scripted:embed-1").modelId).toBe("embed-1")
    expect(() => registry.languageModel("scripted:missing")).toThrow()
    expect(() => registry.languageModel("nocolon")).toThrow()
    expect(() => registry.languageModel("other:model")).toThrow()
  })
})

describe("middleware", () => {
  test("extracts reasoning tags from text", async () => {
    const model = scriptedModel({
      generate: [textResult("<thinking>step 1</thinking>final answer")],
      stream: [
        [
          { type: "text-delta", id: "t", delta: "<thin" },
          { type: "text-delta", id: "t", delta: "king>plan" },
          { type: "text-delta", id: "t", delta: "</thinking>answer" },
          { type: "finish", finishReason: "stop", usage: { inputTokens: 1, outputTokens: 1 } },
        ],
      ],
    })
    const wrapped = wrapLanguageModel({ model, middleware: extractReasoningMiddleware({ tagName: "thinking" }) })
    const generated = await generateText({ model: wrapped, prompt: "hi" })
    expect(generated.text).toBe("final answer")
    expect(generated.reasoning).toBe("step 1")

    const streamed = streamText({ model: wrapped, prompt: "hi" })
    const parts = []
    for await (const part of streamed.fullStream) parts.push(part)
    expect(parts.some((part) => part.type === "reasoning-delta")).toBe(true)
    expect(await streamed.text).toBe("answer")
    expect(await streamed.reasoning).toBe("plan")
  })

  test("default settings only fill missing options", async () => {
    const model = scriptedModel({ generate: [textResult("x")] })
    const wrapped = wrapLanguageModel({ model, middleware: defaultSettingsMiddleware({ temperature: 0.7, maxOutputTokens: 100 }) })
    await generateText({ model: wrapped, prompt: "hi", temperature: 0.1 })
    expect(model.calls[0]!.temperature).toBe(0.1)
    expect(model.calls[0]!.maxOutputTokens).toBe(100)
  })

  test("simulates streaming from a non-streaming model", async () => {
    const model = scriptedModel({ generate: [textResult("simulated text")] })
    const wrapped = wrapLanguageModel({ model, middleware: simulateStreamingMiddleware() })
    const result = streamText({ model: wrapped, prompt: "hi" })
    const text = []
    for await (const part of result.fullStream) if (part.type === "text-delta") text.push(part.text)
    expect(text.join("")).toBe("simulated text")
  })
})

describe("agent", () => {
  test("runs a tool loop and continues a transcript", async () => {
    const model = scriptedModel({
      generate: [toolCallResult("ping", {}), textResult("first"), textResult("second")],
    })
    const agent = new ToolLoopAgent({
      model,
      system: "agent",
      tools: { ping: tool({ inputSchema: { type: "object" }, execute: () => "pong" }) },
      maxSteps: 3,
    })
    const first = await agent.generate({ prompt: "start" })
    expect(first.text).toBe("first")
    const second = await agent.continue(first.response.messages, "again")
    expect(second.text).toBe("second")
    expect(second.steps[0]!.stepType).toBe("initial")
  })
})

describe("tool helpers", () => {
  test("tool() normalises schema input", () => {
    const defined = tool({ description: "d", inputSchema: { jsonSchema: { type: "object" } }, execute: () => 1 })
    expect(defined.inputSchema).toEqual({ type: "object" })
    expect(typeof defined.execute).toBe("function")
  })

  test("unknown tool errors carry available names", () => {
    const error = new NoSuchToolError("x", ["a", "b"])
    expect(error.availableTools).toEqual(["a", "b"])
    const invalid = new InvalidToolInputError("t", "{}", [{ path: "a", message: "required" }])
    expect(invalid.message).toContain("invalid input for tool")
  })
})
