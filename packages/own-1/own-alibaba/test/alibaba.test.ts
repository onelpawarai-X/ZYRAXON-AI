// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { ALIBABA_BASE_URL, ALIBABA_MODELS, createAlibaba } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const raw = request.method === "POST" ? await request.text() : ""
    const body = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    if (url.pathname.endsWith("/embeddings")) return Response.json({ data: [{ index: 0, embedding: [0.5] }], usage: { prompt_tokens: 2 } })
    return Response.json({
      model: body.model,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "qwen ok", reasoning_content: "thought" } }],
      usage: { prompt_tokens: 4, completion_tokens: 3, total_tokens: 7 },
    })
  },
})
afterAll(() => server.stop(true))

describe("alibaba dashscope", () => {
  test("sends thinking flags and parses reasoning_content", async () => {
    expect(ALIBABA_BASE_URL).toBe("https://dashscope-intl.aliyuncs.com/compatible-mode/v1")
    expect(ALIBABA_MODELS.some((model) => model.id === "qwen3-max")).toBe(true)
    const alibaba = createAlibaba({ apiKey: "ds-key", baseURL: `http://localhost:${server.port}`, enableThinking: true, thinkingBudget: 2048 })
    const result = await alibaba.languageModel("qwen3-max").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    expect(result.content.find((part) => part.type === "text")).toMatchObject({ text: "qwen ok" })
    expect(result.content.find((part) => part.type === "reasoning")).toMatchObject({ text: "thought" })
    const last = seen[seen.length - 1]
    expect(last.body.enable_thinking).toBe(true)
    expect(last.body.thinking_budget).toBe(2048)
    expect(last.headers["authorization"]).toBe("Bearer ds-key")
  })

  test("defaults embeddings to text-embedding-v4", async () => {
    const alibaba = createAlibaba({ apiKey: "k", baseURL: `http://localhost:${server.port}` })
    await alibaba.embeddingModel("").doEmbed({ values: ["a"] })
    expect(seen[seen.length - 1].body.model).toBe("text-embedding-v4")
  })
})
