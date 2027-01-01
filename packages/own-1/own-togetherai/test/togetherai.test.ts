// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { createTogetherAI, TOGETHER_BASE_URL } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const raw = request.method === "POST" ? await request.text() : ""
    const body = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    if (url.pathname.endsWith("/models")) return Response.json({ data: [{ id: "live-together", created: 1700000000, owned_by: "together" }] })
    return Response.json({ model: body.model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "together ok" } }], usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 } })
  },
})
afterAll(() => server.stop(true))

describe("together ai", () => {
  test("generates and lists models", async () => {
    expect(TOGETHER_BASE_URL).toBe("https://api.together.xyz/v1")
    const togetherai = createTogetherAI({ apiKey: "t-key", baseURL: `http://localhost:${server.port}` })
    const result = await togetherai.languageModel("meta-llama/Llama-3.3-70B-Instruct-Turbo").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    expect(result.content[0]).toMatchObject({ type: "text", text: "together ok" })
    expect(seen[seen.length - 1].headers["authorization"]).toBe("Bearer t-key")
    const models = await togetherai.models()
    expect(models.map((model) => model.id)).toContain("live-together")
  })
})
