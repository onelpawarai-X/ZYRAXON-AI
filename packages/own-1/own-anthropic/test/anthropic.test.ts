// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { collectStream, type LanguageModelStreamPart } from "@zyraxon-ai/own-provider"
import { formatSSE, s } from "@zyraxon-ai/own-provider-utils"
import { createAnthropic } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
let mode: "json" | "stream" | "error" = "json"

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = request.method === "POST" ? JSON.parse(await request.text()) : {}
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    if (url.pathname.endsWith("/messages/count_tokens")) return Response.json({ input_tokens: 123 })
    if (url.pathname.endsWith("/messages")) {
      if (mode === "error") return new Response('{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}', { status: 529 })
      if (mode === "stream") {
        const events = [
          { event: "message_start", data: { type: "message_start", message: { id: "msg_1", model: body.model, usage: { input_tokens: 10, cache_read_input_tokens: 4 } } } },
          { event: "content_block_start", data: { index: 0, content_block: { type: "thinking", thinking: "" } } },
          { event: "content_block_delta", data: { index: 0, delta: { type: "thinking_delta", thinking: "pondering" } } },
          { event: "content_block_delta", data: { index: 0, delta: { type: "signature_delta", signature: "sig-abc" } } },
          { event: "content_block_stop", data: { index: 0 } },
          { event: "content_block_start", data: { index: 1, content_block: { type: "text", text: "" } } },
          { event: "content_block_delta", data: { index: 1, delta: { type: "text_delta", text: "Hello" } } },
          { event: "content_block_delta", data: { index: 1, delta: { type: "text_delta", text: " there" } } },
          { event: "content_block_stop", data: { index: 1 } },
          { event: "content_block_start", data: { index: 2, content_block: { type: "tool_use", id: "toolu_1", name: "get_weather", input: {} } } },
          { event: "content_block_delta", data: { index: 2, delta: { type: "input_json_delta", partial_json: '{"city":' } } },
          { event: "content_block_delta", data: { index: 2, delta: { type: "input_json_delta", partial_json: '"Paris"}' } } },
          { event: "content_block_stop", data: { index: 2 } },
          { event: "message_delta", data: { delta: { stop_reason: "tool_use" }, usage: { output_tokens: 21 } } },
          { event: "message_stop", data: { type: "message_stop" } },
        ]
        return new Response(events.map((event) => formatSSE(event)).join(""), { headers: { "content-type": "text/event-stream" } })
      }
      return Response.json({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: body.model,
        content: [
          { type: "thinking", thinking: "Let me think", signature: "sig-1" },
          { type: "text", text: "Sunny in Paris." },
          { type: "tool_use", id: "toolu_1", name: "get_weather", input: { city: "Paris" } },
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 20, cache_creation_input_tokens: 10 },
      })
    }
    return new Response("nope", { status: 404 })
  },
})

const anthropic = createAnthropic({
  apiKey: "sk-ant-test",
  baseURL: `http://localhost:${server.port}`,
  defaultMaxTokens: 2048,
  cacheControl: true,
})

afterAll(() => server.stop(true))

const prompt = [
  { role: "system" as const, content: "You are terse." },
  { role: "user" as const, content: [{ type: "text" as const, text: "Weather in Paris?" }] },
]

describe("anthropic", () => {
  test("generates text, thinking and tool calls with cache-aware usage", async () => {
    mode = "json"
    const result = await anthropic.languageModel("claude-sonnet-4-5").doGenerate({
      prompt,
      maxOutputTokens: 512,
      temperature: 0.3,
      tools: [{ type: "function", name: "get_weather", description: "weather", inputSchema: s.object({ city: s.string() }) }],
      toolChoice: { type: "auto" },
    })
    expect(result.content.find((part) => part.type === "text")).toMatchObject({ text: "Sunny in Paris." })
    expect(result.content.find((part) => part.type === "reasoning")).toMatchObject({ text: "Let me think", signature: "sig-1" })
    expect(result.content.find((part) => part.type === "tool-call")).toMatchObject({ toolName: "get_weather", input: { city: "Paris" } })
    expect(result.finishReason.unified).toBe("tool-calls")
    expect(result.usage).toMatchObject({ inputTokens: 130, outputTokens: 50, cachedInputTokens: 20, cacheWriteInputTokens: 10, totalTokens: 180 })

    const last = seen[seen.length - 1]
    expect(last.path).toBe("/messages")
    expect(last.headers["x-api-key"]).toBe("sk-ant-test")
    expect(last.headers["anthropic-version"]).toBe("2023-06-01")
    expect(last.body.max_tokens).toBe(512)
    expect(Array.isArray(last.body.system)).toBe(true)
    expect((last.body.system as Array<{ cache_control?: unknown }>)[0].cache_control).toEqual({ type: "ephemeral" })
    expect((last.body.tools as Array<{ name: string; cache_control?: unknown }>)[0]).toMatchObject({ name: "get_weather", cache_control: { type: "ephemeral" } })
    expect(last.body.messages).toEqual([{ role: "user", content: [{ type: "text", text: "Weather in Paris?" }] }])
  })

  test("streams thinking, text and tool input deltas", async () => {
    mode = "stream"
    const { stream } = await anthropic.languageModel("claude-sonnet-4-5").doStream({ prompt })
    const parts: LanguageModelStreamPart[] = []
    for await (const part of stream as unknown as AsyncIterable<LanguageModelStreamPart>) parts.push(part)
    expect(parts.filter((part) => part.type === "reasoning-delta").map((part) => (part.type === "reasoning-delta" ? part.delta : "")).join("")).toBe("pondering")
    const reasoningEnd = parts.find((part) => part.type === "reasoning-end")
    expect(reasoningEnd).toMatchObject({ providerMetadata: { anthropic: { signature: "sig-abc" } } })
    expect(parts.filter((part) => part.type === "text-delta").map((part) => (part.type === "text-delta" ? part.delta : "")).join("")).toBe("Hello there")
    expect(parts.find((part) => part.type === "tool-call")).toMatchObject({ toolName: "get_weather", input: { city: "Paris" } })
    expect(parts.find((part) => part.type === "finish")).toMatchObject({ finishReason: { unified: "tool-calls" }, usage: { inputTokens: 14, outputTokens: 21 } })
    expect(seen[seen.length - 1].body.stream).toBe(true)
  })

  test("counts tokens with the count_tokens endpoint", async () => {
    const model = anthropic.languageModel("claude-sonnet-4-5")
    expect(await model.countTokens({ prompt })).toBe(123)
  })

  test("maps overloaded errors as retryable", async () => {
    mode = "error"
    const model = createAnthropic({ apiKey: "k", baseURL: `http://localhost:${server.port}`, retries: { maxRetries: 0 } })
    const error = await model.languageModel("claude-sonnet-4-5").doGenerate({ prompt }).catch((e) => e)
    expect(error.name).toBe("APICallError")
    expect(error.statusCode).toBe(529)
    expect(error.isRetryable).toBe(true)
  })

  test("collectStream reconstructs assistant content", async () => {
    mode = "stream"
    const { stream } = await anthropic.languageModel("claude-sonnet-4-5").doStream({ prompt })
    const collected = await collectStream(stream)
    expect(collected.content.some((part) => part.type === "text" && part.text === "Hello there")).toBe(true)
  })
})
