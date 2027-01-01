// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { createPerplexity, extractCitations, PERPLEXITY_BASE_URL } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = JSON.parse(await request.text()) as Record<string, unknown>
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    return Response.json({
      model: body.model,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "sonar says hi" } }],
      citations: ["https://a.example", "https://b.example"],
      usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 },
    })
  },
})
afterAll(() => server.stop(true))

describe("perplexity", () => {
  test("returns citations as sources and sends search controls", async () => {
    expect(PERPLEXITY_BASE_URL).toBe("https://api.perplexity.ai")
    const perplexity = createPerplexity({ apiKey: "pplx-key", baseURL: `http://localhost:${server.port}`, searchRecencyFilter: "week", returnImages: false })
    const result = await perplexity.languageModel("sonar-pro").doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "latest news?" }] }],
      responseFormat: { type: "json", schema: { type: "object" } },
    })
    expect(result.content.find((part) => part.type === "text")).toMatchObject({ text: "sonar says hi" })
    expect(extractCitations(result)).toEqual(["https://a.example", "https://b.example"])
    expect(result.warnings.some((warning) => warning.setting === "responseFormat")).toBe(true)
    const last = seen[seen.length - 1]
    expect(last.path).toBe("/chat/completions")
    expect(last.body.search_recency_filter).toBe("week")
    expect(last.body.return_images).toBe(false)
    expect(last.headers["authorization"]).toBe("Bearer pplx-key")
  })
})
