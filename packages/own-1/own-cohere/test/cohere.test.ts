// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { formatSSE, s } from "@zyraxon-ai/own-provider-utils"
import { createCohere } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
let mode: "json" | "stream" = "json"

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = request.method === "POST" ? JSON.parse(await request.text()) : {}
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    if (url.pathname === "/v2/chat") {
      if (mode === "stream") {
        const events = [
          { type: "message-start", id: "msg_1", delta: { message: { role: "assistant" } } },
          { type: "content-start", index: 0, delta: { message: { content: { type: "text", text: "" } } } },
          { type: "content-delta", index: 0, delta: { message: { content: { text: "Hel" } } } },
          { type: "content-delta", index: 0, delta: { message: { content: { text: "lo" } } } },
          { type: "content-end", index: 0 },
          { type: "tool-call-start", index: 1, delta: { message: { tool_calls: { id: "tc_1", type: "function", function: { name: "lookup", arguments: '{"q":' } } } } },
          { type: "tool-call-delta", index: 1, delta: { message: { tool_calls: { function: { arguments: '"bun"}' } } } } },
          { type: "tool-call-end", index: 1 },
          { type: "message-end", delta: { finish_reason: "TOOL_CALL", usage: { tokens: { input_tokens: 8, output_tokens: 3 } } } },
        ]
        return new Response(events.map((event) => formatSSE({ data: event })).join(""), { headers: { "content-type": "text/event-stream" } })
      }
      return Response.json({
        id: "msg_1",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "Paris is sunny." }],
          tool_calls: [{ id: "tc_1", type: "function", function: { name: "lookup", arguments: '{"q":"bun"}' } }],
          citations: [{ start: 0, end: 5, text: "Paris", sources: [{ type: "url", id: "s1", url: "https://weather.example", title: "Weather" }] }],
        },
        finish_reason: "TOOL_CALL",
        usage: { tokens: { input_tokens: 21, output_tokens: 9 }, billed_units: { input_tokens: 21, output_tokens: 9 } },
      })
    }
    if (url.pathname === "/v2/embed") {
      return Response.json({
        embeddings: { float: (body.texts as string[]).map((_, index) => [index, 0.1]) },
        meta: { billed_units: { input_tokens: 6 } },
      })
    }
    if (url.pathname === "/v2/rerank") {
      return Response.json({ results: [{ index: 1, relevance_score: 0.9 }, { index: 0, relevance_score: 0.1 }], meta: { billed_units: { search_units: 2 } } })
    }
    if (url.pathname === "/v1/models") {
      return Response.json({ models: [{ name: "command-live", context_length: 1000, endpoints: ["chat"] }] })
    }
    return new Response("nope", { status: 404 })
  },
})

const cohere = createCohere({ apiKey: "co-key", baseURL: `http://localhost:${server.port}` })
afterAll(() => server.stop(true))

const prompt = [
  { role: "system" as const, content: "be terse" },
  { role: "user" as const, content: [{ type: "text" as const, text: "weather?" }] },
]

describe("cohere", () => {
  test("generates text, tool calls and citations", async () => {
    mode = "json"
    const result = await cohere.languageModel("command-a-03-2025").doGenerate({
      prompt,
      maxOutputTokens: 128,
      topP: 0.9,
      topK: 40,
      tools: [{ type: "function", name: "lookup", inputSchema: s.object({ q: s.string() }) }],
      responseFormat: { type: "json", schema: s.object({ answer: s.string() }) },
    })
    expect(result.content.find((part) => part.type === "text")).toMatchObject({ text: "Paris is sunny." })
    expect(result.content.find((part) => part.type === "tool-call")).toMatchObject({ toolName: "lookup", input: { q: "bun" } })
    expect(result.content.find((part) => part.type === "source")).toMatchObject({ url: "https://weather.example" })
    expect(result.finishReason.unified).toBe("tool-calls")
    expect(result.usage).toMatchObject({ inputTokens: 21, outputTokens: 9, totalTokens: 30 })

    const last = seen[seen.length - 1]
    expect(last.path).toBe("/v2/chat")
    expect(last.headers["authorization"]).toBe("Bearer co-key")
    expect(last.body).toMatchObject({ model: "command-a-03-2025", p: 0.9, k: 40, max_tokens: 128 })
    expect(last.body.response_format).toMatchObject({ type: "json_object" })
    expect((last.body.tools as Array<{ function: { name: string } }>)[0].function.name).toBe("lookup")
  })

  test("streams content and tool call deltas", async () => {
    mode = "stream"
    const { stream } = await cohere.languageModel("command-a-03-2025").doStream({ prompt })
    const parts: Array<{ type: string; delta?: string; usage?: unknown }> = []
    for await (const part of stream as unknown as AsyncIterable<{ type: string; delta?: string; usage?: unknown }>) parts.push(part)
    expect(parts.filter((part) => part.type === "text-delta").map((part) => part.delta).join("")).toBe("Hello")
    expect(parts.find((part) => part.type === "tool-call")).toMatchObject({ toolName: "lookup", input: { q: "bun" } })
    expect(parts.find((part) => part.type === "finish")).toMatchObject({ finishReason: { unified: "tool-calls" }, usage: { inputTokens: 8, outputTokens: 3 } })
  })

  test("embeds and reranks", async () => {
    const embeddings = await cohere.embeddingModel("embed-v4.0").doEmbed({ values: ["a", "b"] })
    expect(embeddings.embeddings).toEqual([[0, 0.1], [1, 0.1]])
    expect(embeddings.usage?.tokens).toBe(6)
    const reranked = await cohere.rerank({ query: "bun", documents: ["deno", "bun runtime"] })
    expect(reranked.results).toEqual([{ index: 1, relevanceScore: 0.9 }, { index: 0, relevanceScore: 0.1 }])
    expect(reranked.usage?.tokens).toBe(2)
    expect(seen[seen.length - 1].body.model).toBe("rerank-v3.5")
  })

  test("lists models", async () => {
    const models = await cohere.models()
    expect(models.map((model) => model.id)).toContain("command-live")
    expect(models.map((model) => model.id)).toContain("command-a-03-2025")
  })
})
