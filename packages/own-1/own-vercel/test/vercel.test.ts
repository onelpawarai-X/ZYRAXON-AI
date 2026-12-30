// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { createVercel, VERCEL_BASE_URL } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = JSON.parse(await request.text()) as Record<string, unknown>
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    return Response.json({ model: body.model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "v0 ok" } }], usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 } })
  },
})
afterAll(() => server.stop(true))

describe("vercel v0", () => {
  test("talks to the v0 API with a bearer key", async () => {
    expect(VERCEL_BASE_URL).toBe("https://api.v0.dev/v1")
    const vercel = createVercel({ apiKey: "v0-key", baseURL: `http://localhost:${server.port}/v1` })
    const result = await vercel.languageModel("v0-1.5-md").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "build a card" }] }] })
    expect(result.content[0]).toMatchObject({ type: "text", text: "v0 ok" })
    expect(seen[seen.length - 1].path).toBe("/v1/chat/completions")
    expect(seen[seen.length - 1].headers["authorization"]).toBe("Bearer v0-key")
  })
})
