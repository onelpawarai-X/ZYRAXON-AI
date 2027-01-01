// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { createGateway, GATEWAY_BASE_URL } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const raw = request.method === "POST" ? await request.text() : ""
    const body = (raw ? JSON.parse(raw) : {}) as Record<string, unknown>
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    if (url.pathname === "/credits") return Response.json({ balance: 12.5, total_used: 7.5, currency: "USD" })
    return Response.json({ model: body.model, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "gateway ok" } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })
  },
})
afterAll(() => server.stop(true))

describe("ai gateway", () => {
  test("applies routing provider options and reads credits", async () => {
    expect(GATEWAY_BASE_URL).toBe("https://ai-gateway.vercel.sh/v1/ai")
    const gateway = createGateway({
      apiKey: "gw-key",
      baseURL: `http://localhost:${server.port}`,
      routing: { order: ["anthropic", "openai"], sort: "price", zeroDataRetention: true },
      teamId: "team-1",
    })
    const result = await gateway.languageModel("anthropic/claude-sonnet-4-5").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    expect(result.content[0]).toMatchObject({ type: "text", text: "gateway ok" })
    const last = seen[seen.length - 1]
    expect(last.body.providerOptions).toEqual({ gateway: { order: ["anthropic", "openai"], sort: "price", zeroDataRetention: true } })
    expect(last.headers["x-zyraxon-team"]).toBe("team-1")
    const credits = await gateway.getCredits()
    expect(credits).toMatchObject({ balance: 12.5, totalUsed: 7.5, currency: "USD" })
  })
})
