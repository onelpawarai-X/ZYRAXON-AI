// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { formatSSE, s } from "@zyraxon-ai/own-provider-utils"
import { createGoogle } from "../src/index.ts"

const seen: Array<{ path: string; query: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
let mode: "json" | "stream" = "json"

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = request.method === "POST" ? JSON.parse(await request.text()) : {}
    seen.push({ path: url.pathname, query: url.search, body, headers: Object.fromEntries(request.headers) })
    if (url.pathname.endsWith(":generateContent")) {
      return Response.json({
        responseId: "resp-1",
        modelVersion: body.model ?? "gemini-2.5-pro",
        candidates: [
          {
            content: {
              role: "model",
              parts: [
                { text: "Let me check", thought: true, thoughtSignature: "sig-1" },
                { text: "It is sunny." },
                { functionCall: { name: "get_weather", args: { city: "Paris" } } },
              ],
            },
            finishReason: "STOP",
            groundingMetadata: { groundingChunks: [{ web: { uri: "https://weather.example", title: "Weather" } }] },
          },
        ],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 7, thoughtsTokenCount: 3, totalTokenCount: 22, cachedContentTokenCount: 2 },
      })
    }
    if (url.pathname.endsWith(":streamGenerateContent")) {
      const chunks = [
        { responseId: "resp-1", candidates: [{ content: { role: "model", parts: [{ text: "Hel" }] } }] },
        { candidates: [{ content: { role: "model", parts: [{ text: "lo" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2, totalTokenCount: 7 } },
      ]
      return new Response(chunks.map((chunk) => formatSSE({ data: chunk })).join(""), { headers: { "content-type": "text/event-stream" } })
    }
    if (url.pathname.endsWith(":batchEmbedContents")) {
      return Response.json({ embeddings: (body.requests as unknown[]).map((_, index) => ({ values: [index, 0.5] })), usageMetadata: { promptTokenCount: 9 } })
    }
    if (url.pathname.endsWith(":countTokens")) return Response.json({ totalTokens: 77 })
    if (url.pathname === "/v1beta/models") {
      return Response.json({ models: [{ name: "models/gemini-live", displayName: "Live", inputTokenLimit: 1000, supportedGenerationMethods: ["generateContent"] }] })
    }
    return new Response("nope", { status: 404 })
  },
})

const google = createGoogle({ apiKey: "goog-key", baseURL: `http://localhost:${server.port}/v1beta`, includeThoughts: true })
afterAll(() => server.stop(true))

const prompt = [
  { role: "system" as const, content: "be terse" },
  { role: "user" as const, content: [{ type: "text" as const, text: "weather?" }] },
]

describe("google", () => {
  test("generates text, thoughts, tool calls and grounding sources", async () => {
    mode = "json"
    const result = await google.languageModel("gemini-2.5-pro").doGenerate({
      prompt,
      maxOutputTokens: 256,
      temperature: 0.4,
      tools: [{ type: "function", name: "get_weather", description: "w", inputSchema: s.object({ city: s.string() }) }],
      toolChoice: { type: "tool", toolName: "get_weather" },
      responseFormat: { type: "json", schema: s.object({ answer: s.string() }) },
    })
    expect(result.content.find((part) => part.type === "reasoning")).toMatchObject({ text: "Let me check", signature: "sig-1" })
    expect(result.content.find((part) => part.type === "text")).toMatchObject({ text: "It is sunny." })
    expect(result.content.find((part) => part.type === "tool-call")).toMatchObject({ toolName: "get_weather", input: { city: "Paris" } })
    expect(result.content.find((part) => part.type === "source")).toMatchObject({ url: "https://weather.example" })
    expect(result.finishReason.unified).toBe("tool-calls")
    expect(result.usage).toMatchObject({ inputTokens: 12, outputTokens: 10, totalTokens: 22, reasoningTokens: 3, cachedInputTokens: 2 })

    const last = seen[seen.length - 1]
    expect(last.path).toBe("/v1beta/models/gemini-2.5-pro:generateContent")
    expect(last.headers["x-goog-api-key"]).toBe("goog-key")
    expect(last.body.systemInstruction).toEqual({ parts: [{ text: "be terse" }] })
    const config = last.body.generationConfig as Record<string, unknown>
    expect(config).toMatchObject({ maxOutputTokens: 256, temperature: 0.4, responseMimeType: "application/json", thinkingConfig: { includeThoughts: true } })
    expect((last.body.tools as Array<{ functionDeclarations: Array<{ name: string }> }>)[0].functionDeclarations[0].name).toBe("get_weather")
    expect(last.body.toolConfig).toEqual({ functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["get_weather"] } })
  })

  test("streams text deltas with alt=sse", async () => {
    mode = "stream"
    const { stream } = await google.languageModel("gemini-2.5-flash").doStream({ prompt })
    const parts: Array<{ type: string; delta?: string; usage?: unknown }> = []
    for await (const part of stream as unknown as AsyncIterable<{ type: string; delta?: string; usage?: unknown }>) parts.push(part)
    expect(parts.filter((part) => part.type === "text-delta").map((part) => part.delta).join("")).toBe("Hello")
    expect(parts.find((part) => part.type === "finish")).toMatchObject({ finishReason: { unified: "stop" }, usage: { inputTokens: 5, outputTokens: 2 } })
    expect(seen[seen.length - 1].query).toContain("alt=sse")
  })

  test("embeds via batchEmbedContents", async () => {
    const embedding = google.embeddingModel("gemini-embedding-001")
    const result = await embedding.doEmbed({ values: ["a", "b"] })
    expect(result.embeddings).toEqual([[0, 0.5], [1, 0.5]])
    expect(result.usage?.tokens).toBe(9)
  })

  test("counts tokens", async () => {
    expect(await google.languageModel("gemini-2.5-pro").countTokens({ prompt })).toBe(77)
  })

  test("lists live models merged with the catalogue", async () => {
    const models = await google.models()
    expect(models.map((model) => model.id)).toContain("gemini-live")
    expect(models.map((model) => model.id)).toContain("gemini-2.5-pro")
  })
})
