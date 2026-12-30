// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { createDeepInfra, DEEPINFRA_BASE_URL } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = JSON.parse(await request.text()) as Record<string, unknown>
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    if (url.pathname.endsWith("/embeddings")) return Response.json({ data: [{ index: 0, embedding: [1, 2] }], usage: { prompt_tokens: 4 } })
    return Response.json({ model: body.model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "deepinfra ok" } }], usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 } })
  },
})
afterAll(() => server.stop(true))

describe("deepinfra", () => {
  test("uses the /v1/openai base path and default embedding model", async () => {
    expect(DEEPINFRA_BASE_URL).toBe("https://api.deepinfra.com/v1/openai")
    const deepinfra = createDeepInfra({ apiKey: "di-key", baseURL: `http://localhost:${server.port}/v1/openai` })
    const result = await deepinfra.languageModel("meta-llama/Meta-Llama-3.1-70B-Instruct").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    expect(result.content[0]).toMatchObject({ type: "text", text: "deepinfra ok" })
    expect(seen[seen.length - 1].path).toBe("/v1/openai/chat/completions")
    expect(seen[seen.length - 1].headers["authorization"]).toBe("Bearer di-key")
    const embeddings = await deepinfra.embeddingModel("").doEmbed({ values: ["a"] })
    expect(embeddings.embeddings).toEqual([[1, 2]])
    expect(seen[seen.length - 1].body.model).toBe("BAAI/bge-m3")
  })
})
