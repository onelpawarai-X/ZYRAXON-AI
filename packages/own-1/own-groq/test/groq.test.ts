// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { createGroq, GROQ_BASE_URL, GROQ_MODELS } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = JSON.parse(await request.text()) as Record<string, unknown>
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    return Response.json({
      id: "chatcmpl-groq",
      model: body.model,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "groq ok", reasoning: "fast" } }],
      usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
    })
  },
})
afterAll(() => server.stop(true))

describe("groq", () => {
  test("targets the Groq OpenAI-compatible API with reasoning_format", async () => {
    expect(GROQ_BASE_URL).toBe("https://api.groq.com/openai/v1")
    expect(GROQ_MODELS.some((model) => model.id === "llama-3.3-70b-versatile")).toBe(true)
    const groq = createGroq({ apiKey: "gsk-test", baseURL: `http://localhost:${server.port}/openai/v1`, reasoningFormat: "raw" })
    const result = await groq.languageModel("llama-3.3-70b-versatile").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    expect(result.content.find((part) => part.type === "text")).toMatchObject({ text: "groq ok" })
    expect(result.content.find((part) => part.type === "reasoning")).toMatchObject({ text: "fast" })
    const last = seen[seen.length - 1]
    expect(last.path).toBe("/openai/v1/chat/completions")
    expect(last.headers["authorization"]).toBe("Bearer gsk-test")
    expect(last.body.reasoning_format).toBe("raw")
  })

  test("reads GROQ_API_KEY lazily from the environment", async () => {
    const previous = process.env.GROQ_API_KEY
    process.env.GROQ_API_KEY = "env-key"
    try {
      const groq = createGroq({ baseURL: `http://localhost:${server.port}/openai/v1` })
      await groq.languageModel("llama-3.1-8b-instant").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
      expect(seen[seen.length - 1].headers["authorization"]).toBe("Bearer env-key")
    } finally {
      if (previous === undefined) delete process.env.GROQ_API_KEY
      else process.env.GROQ_API_KEY = previous
    }
  })
})
