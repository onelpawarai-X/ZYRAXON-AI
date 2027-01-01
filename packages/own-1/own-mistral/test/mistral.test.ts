// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { createMistral, MISTRAL_BASE_URL } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const raw = request.method === "POST" ? await request.text() : ""
    const body = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    if (url.pathname.endsWith("/fim/completions")) {
      return Response.json({ choices: [{ message: { content: "def add(a, b):\n    return a + b" } }], usage: { prompt_tokens: 3, completion_tokens: 6 } })
    }
    if (url.pathname.endsWith("/embeddings")) return Response.json({ data: [{ index: 0, embedding: [0.25] }], usage: { prompt_tokens: 2 } })
    return Response.json({ model: body.model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "mistral ok" } }], usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 } })
  },
})
afterAll(() => server.stop(true))

describe("mistral", () => {
  test("chat, FIM and embeddings", async () => {
    expect(MISTRAL_BASE_URL).toBe("https://api.mistral.ai/v1")
    const mistral = createMistral({ apiKey: "ms-key", baseURL: `http://localhost:${server.port}` })
    const chat = await mistral.languageModel("mistral-large-latest").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    expect(chat.content[0]).toMatchObject({ type: "text", text: "mistral ok" })
    const fim = await mistral.fimComplete("codestral-latest", { prompt: "def add(a, b):", suffix: "\nprint(add(1,2))" })
    expect(fim.text).toContain("return a + b")
    expect(fim.usage).toEqual({ inputTokens: 3, outputTokens: 6 })
    expect(seen[seen.length - 1].body).toMatchObject({ model: "codestral-latest", prompt: "def add(a, b):" })
    const embeddings = await mistral.embeddingModel("mistral-embed").doEmbed({ values: ["a"] })
    expect(embeddings.embeddings).toEqual([[0.25]])
    expect(seen[seen.length - 1].headers["authorization"]).toBe("Bearer ms-key")
  })
})
