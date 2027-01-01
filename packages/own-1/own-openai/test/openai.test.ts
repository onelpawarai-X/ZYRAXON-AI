// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { formatSSE, s } from "@zyraxon-ai/own-provider-utils"
import { createOpenAI } from "../src/index.ts"

const seen: Array<{ path: string; body: string; json: Record<string, unknown>; headers: Record<string, string> }> = []

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const raw = request.method === "POST" ? await request.text() : ""
    let json: Record<string, unknown> = {}
    try {
      json = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
    } catch {
      json = {}
    }
    seen.push({ path: url.pathname, body: raw, json, headers: Object.fromEntries(request.headers) })

    if (url.pathname === "/v1/chat/completions") {
      return Response.json({
        id: "chatcmpl-1",
        model: json.model,
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "ok" } }],
        usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 },
      })
    }
    if (url.pathname === "/v1/responses") {
      if (json.stream) {
        const events = [
          { type: "response.created", response: { id: "resp_1", model: json.model } },
          { type: "response.output_item.added", item: { type: "function_call", name: "lookup", call_id: "call_1", output_index: 0 } },
          { type: "response.function_call_arguments.delta", item_id: "call_1", delta: '{"q":' },
          { type: "response.function_call_arguments.delta", item_id: "call_1", delta: '"bun"}' },
          { type: "response.output_text.delta", delta: "Hel" },
          { type: "response.output_text.delta", delta: "lo" },
          { type: "response.completed", response: { id: "resp_1", status: "completed", usage: { input_tokens: 5, output_tokens: 3, total_tokens: 8 } } },
        ]
        return new Response(events.map((event) => formatSSE({ data: event })).join(""), { headers: { "content-type": "text/event-stream" } })
      }
      return Response.json({
        id: "resp_1",
        model: json.model,
        status: "completed",
        output: [
          { type: "reasoning", summary: [{ type: "summary_text", text: "thinking" }] },
          { type: "message", content: [{ type: "output_text", text: "Hello there", annotations: [{ type: "url_citation", url: "https://example.com", title: "Example" }] }] },
          { type: "function_call", call_id: "call_1", name: "lookup", arguments: '{"q":"bun"}' },
        ],
        usage: { input_tokens: 11, output_tokens: 7, total_tokens: 18, input_tokens_details: { cached_tokens: 3 } },
      })
    }
    if (url.pathname === "/v1/images/generations") {
      return Response.json({ data: [{ b64_json: "aW1hZ2U=" }] })
    }
    if (url.pathname === "/v1/audio/transcriptions") {
      return Response.json({ text: "hello world", language: "en", duration: 1.5, segments: [{ text: "hello", start: 0, end: 1 }] })
    }
    if (url.pathname === "/v1/audio/speech") {
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } })
    }
    if (url.pathname === "/v1/models") return Response.json({ data: [{ id: "gpt-live", created: 1700000000, owned_by: "openai" }] })
    return new Response("nope", { status: 404 })
  },
})

const openai = createOpenAI({ apiKey: "sk-test", baseURL: `http://localhost:${server.port}/v1`, organization: "org-1", project: "proj-1" })
afterAll(() => server.stop(true))

const prompt = [{ role: "user" as const, content: [{ type: "text" as const, text: "hi" }] }]

describe("openai", () => {
  test("chat completions carries org/project headers", async () => {
    const result = await openai.languageModel("gpt-4.1").doGenerate({ prompt })
    expect(result.content[0]).toMatchObject({ type: "text", text: "ok" })
    const last = seen[seen.length - 1]
    expect(last.headers["openai-organization"]).toBe("org-1")
    expect(last.headers["openai-project"]).toBe("proj-1")
    expect(last.headers["authorization"]).toBe("Bearer sk-test")
  })

  test("reasoning models use max_completion_tokens and drop temperature", async () => {
    await openai.languageModel("o3").doGenerate({ prompt, maxOutputTokens: 64, temperature: 0.5 })
    const body = seen[seen.length - 1].json
    expect(body.max_completion_tokens).toBe(64)
    expect(body.max_tokens).toBeUndefined()
    expect(body.temperature).toBeUndefined()
  })

  test("responses API parses reasoning, text, annotations and function calls", async () => {
    const result = await openai.responses("gpt-5").doGenerate({
      prompt: [{ role: "system", content: "be nice" }, ...prompt],
      maxOutputTokens: 128,
      tools: [{ type: "function", name: "lookup", inputSchema: s.object({ q: s.string() }), strict: true }],
      toolChoice: { type: "auto" },
      responseFormat: { type: "json", schema: s.object({ a: s.string() }), name: "out" },
    })
    expect(result.content.find((part) => part.type === "reasoning")).toMatchObject({ text: "thinking" })
    expect(result.content.find((part) => part.type === "text")).toMatchObject({ text: "Hello there" })
    expect(result.content.find((part) => part.type === "source")).toMatchObject({ url: "https://example.com" })
    expect(result.content.find((part) => part.type === "tool-call")).toMatchObject({ toolName: "lookup", input: { q: "bun" } })
    expect(result.usage).toMatchObject({ inputTokens: 11, outputTokens: 7, totalTokens: 18, cachedInputTokens: 3 })
    const body = seen[seen.length - 1].json
    expect(body.instructions).toBe("be nice")
    expect(body.max_output_tokens).toBe(128)
    expect((body.tools as Array<{ name: string; strict?: boolean }>)[0]).toMatchObject({ name: "lookup", strict: true })
    expect(body.text).toMatchObject({ format: { type: "json_schema", name: "out", strict: true } })
  })

  test("responses API streams text and function arguments", async () => {
    const { stream } = await openai.responses("gpt-5").doStream({ prompt })
    const parts: Array<{ type: string; delta?: string; usage?: unknown }> = []
    for await (const part of stream as unknown as AsyncIterable<{ type: string; delta?: string; usage?: unknown }>) parts.push(part)
    expect(parts.filter((part) => part.type === "text-delta").map((part) => part.delta).join("")).toBe("Hello")
    expect(parts.find((part) => part.type === "tool-call")).toMatchObject({ toolName: "lookup", input: { q: "bun" } })
    expect(parts.find((part) => part.type === "finish")).toMatchObject({ usage: { inputTokens: 5, outputTokens: 3 } })
  })

  test("image generation, transcription and speech", async () => {
    const image = await openai.imageModel("gpt-image-1").doGenerate({ prompt: "a cat", size: "512x512" })
    expect(image.images).toEqual(["aW1hZ2U="])
    expect(seen[seen.length - 1].json).toMatchObject({ model: "gpt-image-1", prompt: "a cat", response_format: "b64_json" })

    const transcription = await openai.transcriptionModel("whisper-1").doTranscribe({ audio: new Uint8Array([1, 2]), mediaType: "audio/wav" })
    expect(transcription.text).toBe("hello world")
    expect(transcription.segments?.[0]).toEqual({ text: "hello", startSecond: 0, endSecond: 1 })
    expect(seen[seen.length - 1].headers["content-type"]).toContain("multipart/form-data")
    expect(seen[seen.length - 1].body).toContain('name="model"')

    const speech = await openai.speechModel("tts-1").doGenerateSpeech({ text: "hi", voice: "alloy" })
    expect(Array.from(speech.audio)).toEqual([1, 2, 3])
  })

  test("useResponsesApi routes languageModel to the responses endpoint", async () => {
    const responsesOnly = createOpenAI({ apiKey: "k", baseURL: `http://localhost:${server.port}/v1`, useResponsesApi: true })
    const result = await responsesOnly.languageModel("gpt-5").doGenerate({ prompt })
    expect(result.content.find((part) => part.type === "text")).toMatchObject({ text: "Hello there" })
    expect(seen[seen.length - 1].path).toBe("/v1/responses")
  })
})
