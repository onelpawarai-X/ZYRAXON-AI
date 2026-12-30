// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { collectStream, type LanguageModelStreamPart } from "@zyraxon-ai/own-provider"
import { formatSSE, InMemoryMetrics, s } from "@zyraxon-ai/own-provider-utils"
import { createOpenAICompatible } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
let mode: "json" | "stream" | "error" = "json"

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = request.method === "POST" ? JSON.parse(await request.text()) : {}
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })

    if (url.pathname === "/v1/models") {
      return Response.json({ object: "list", data: [{ id: "live-model", object: "model", created: 1700000000, owned_by: "acme" }] })
    }
    if (url.pathname === "/v1/embeddings") {
      return Response.json({
        object: "list",
        model: body.model,
        data: body.input.map((text: string, index: number) => ({ object: "embedding", index, embedding: [text.length, index] })),
        usage: { prompt_tokens: 7, total_tokens: 7 },
      })
    }
    if (url.pathname === "/v1/chat/completions") {
      if (mode === "error") return new Response('{"error":{"message":"bad things","code":"boom"}}', { status: 400 })
      if (mode === "stream") {
        const chunks = [
          { id: "chatcmpl-1", model: body.model, created: 1700000000, choices: [{ index: 0, delta: { role: "assistant", reasoning_content: "thinking " } }] },
          { choices: [{ index: 0, delta: { reasoning_content: "hard" } }] },
          { choices: [{ index: 0, delta: { content: "Hel" } }] },
          { choices: [{ index: 0, delta: { content: "lo" } }] },
          { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call_a", type: "function", function: { name: "lookup", arguments: '{"q":' } }] } }] },
          { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '"bun"}' } }] } }] },
          { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
          { choices: [], usage: { prompt_tokens: 11, completion_tokens: 5, total_tokens: 16, completion_tokens_details: { reasoning_tokens: 2 } } },
        ]
        const payload = chunks.map((chunk) => formatSSE({ data: chunk })).join("") + "data: [DONE]\n\n"
        return new Response(payload, { headers: { "content-type": "text/event-stream" } })
      }
      return Response.json({
        id: "chatcmpl-1",
        object: "chat.completion",
        created: 1700000000,
        model: body.model,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: "The answer is 42.",
              annotations: [{ type: "url_citation", url: "https://example.com", title: "Example" }],
              tool_calls: [{ id: "call_1", type: "function", function: { name: "calc", arguments: '{"expr":"6*7"}' } }],
            },
          },
        ],
        usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30, prompt_tokens_details: { cached_tokens: 4 }, completion_tokens_details: { reasoning_tokens: 1 } },
      })
    }
    return new Response("nope", { status: 404 })
  },
})

const provider = createOpenAICompatible({
  providerId: "acme",
  baseURL: `http://localhost:${server.port}/v1`,
  apiKey: "sk-test",
  models: [{ id: "static-model", contextWindow: 128000 }],
})

afterAll(() => server.stop(true))

describe("openai-compatible chat", () => {
  test("generates text, sources and tool calls with usage", async () => {
    mode = "json"
    const model = provider.languageModel("acme-large")
    const result = await model.doGenerate({
      prompt: [
        { role: "system", content: "be brief" },
        { role: "user", content: [{ type: "text", text: "what is 6*7?" }] },
      ],
      maxOutputTokens: 64,
      temperature: 0.2,
      tools: [{ type: "function", name: "calc", inputSchema: s.object({ expr: s.string() }), strict: true }],
      toolChoice: { type: "auto" },
      responseFormat: { type: "json", schema: s.object({ answer: s.number() }), name: "answer" },
    })
    expect(result.content.find((part) => part.type === "text")).toMatchObject({ text: "The answer is 42." })
    expect(result.content.some((part) => part.type === "source")).toBe(true)
    const tool = result.content.find((part) => part.type === "tool-call")
    expect(tool).toMatchObject({ toolName: "calc", input: { expr: "6*7" } })
    expect(result.finishReason.unified).toBe("tool-calls")
    expect(result.usage).toMatchObject({ inputTokens: 20, outputTokens: 10, totalTokens: 30, cachedInputTokens: 4, reasoningTokens: 1 })

    const last = seen[seen.length - 1]
    expect(last.path).toBe("/v1/chat/completions")
    expect(last.headers["authorization"]).toBe("Bearer sk-test")
    expect(last.body.model).toBe("acme-large")
    expect(last.body.messages).toEqual([
      { role: "system", content: "be brief" },
      { role: "user", content: "what is 6*7?" },
    ])
    expect(last.body.tools).toEqual([
      { type: "function", function: { name: "calc", description: undefined, parameters: { type: "object", properties: { expr: { type: "string" } }, required: ["expr"], additionalProperties: false }, strict: true } },
    ])
    expect(last.body.response_format).toMatchObject({ type: "json_schema", json_schema: { name: "answer", strict: true } })
    expect(last.body.max_tokens).toBe(64)
  })

  test("streams text, reasoning, tool calls and usage", async () => {
    mode = "stream"
    const model = provider.languageModel("acme-large")
    const { stream } = await model.doStream({
      prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }],
      tools: [{ type: "function", name: "lookup", inputSchema: s.object({ q: s.string() }) }],
      includeRawChunks: true,
    })
    const parts: LanguageModelStreamPart[] = []
    const reader = stream.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
    }
    expect(parts.some((part) => part.type === "reasoning-delta" && part.delta === "thinking ")).toBe(true)
    expect(parts.filter((part) => part.type === "text-delta").map((part) => (part.type === "text-delta" ? part.delta : "")).join("")).toBe("Hello")
    const toolCall = parts.find((part) => part.type === "tool-call")
    expect(toolCall).toMatchObject({ toolName: "lookup", input: { q: "bun" } })
    const finish = parts.find((part) => part.type === "finish")
    expect(finish).toMatchObject({ finishReason: { unified: "tool-calls" }, usage: { inputTokens: 11, outputTokens: 5, reasoningTokens: 2 } })
    expect(parts.some((part) => part.type === "raw")).toBe(true)

    const last = seen[seen.length - 1]
    expect(last.body.stream).toBe(true)
    expect(last.body.stream_options).toEqual({ include_usage: true })
  })

  test("maps provider errors to structured APICallError", async () => {
    mode = "error"
    const model = provider.languageModel("acme-large")
    const error = await model.doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "x" }] }] }).catch((e) => e)
    expect(error.name).toBe("APICallError")
    expect(error.statusCode).toBe(400)
    expect(error.code).toBe("boom")
    expect(error.isRetryable).toBe(false)
  })

  test("embeds values in order", async () => {
    const embedding = provider.embeddingModel("acme-embed")
    const result = await embedding.doEmbed({ values: ["a", "bb", "ccc"] })
    expect(result.embeddings).toEqual([[1, 0], [2, 1], [3, 2]])
    expect(result.usage?.tokens).toBe(7)
    expect(seen[seen.length - 1].body.encoding_format).toBe("float")
  })

  test("lists live models merged with the static catalogue", async () => {
    const models = await provider.models()
    expect(models.map((model) => model.id)).toContain("live-model")
    expect(models.map((model) => model.id)).toContain("static-model")
  })

  test("warns when images are disabled and drops the part", async () => {
    const textOnly = createOpenAICompatible({ providerId: "text-only", baseURL: `http://localhost:${server.port}/v1`, apiKey: "k", supportsImages: false })
    mode = "json"
    const result = await textOnly.languageModel("m").doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "describe" }, { type: "file", data: new Uint8Array([1]), mediaType: "image/png" }] }],
    })
    expect(result.warnings.some((warning) => warning.setting === "image-input")).toBe(true)
    const sent = seen[seen.length - 1]
    expect(sent.body.messages).toEqual([{ role: "user", content: "describe" }])
  })

  test("records metrics through the shared client", async () => {
    const metrics = new InMemoryMetrics()
    const instrumented = createOpenAICompatible({ providerId: "metered", baseURL: `http://localhost:${server.port}/v1`, apiKey: "k", metrics })
    mode = "json"
    await instrumented.languageModel("m").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    expect(metrics.counter("request.end|metered|m")).toBe(1)
  })

  test("collectStream helper reconstructs content", async () => {
    mode = "stream"
    const { stream } = await provider.languageModel("m").doStream({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    const collected = await collectStream(stream)
    expect(collected.content.some((part) => part.type === "text" && part.text === "Hello")).toBe(true)
  })
})
