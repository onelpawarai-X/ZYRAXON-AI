// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { createXai, XAI_BASE_URL } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = JSON.parse(await request.text()) as Record<string, unknown>
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    return Response.json({
      model: body.model,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "grok ok" } }],
      citations: ["https://news.example/a"],
      usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
    })
  },
})
afterAll(() => server.stop(true))

describe("xai", () => {
  test("maps live search and reasoning options into the body", async () => {
    expect(XAI_BASE_URL).toBe("https://api.x.ai/v1")
    const xai = createXai({
      apiKey: "xai-key",
      baseURL: `http://localhost:${server.port}`,
      liveSearch: { mode: "on", returnCitations: true, maxSearchResults: 5 },
      reasoningEffort: "high",
    })
    const result = await xai.languageModel("grok-4").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "news?" }] }] })
    expect(result.content.find((part) => part.type === "text")).toMatchObject({ text: "grok ok" })
    expect(result.content.find((part) => part.type === "source")).toMatchObject({ url: "https://news.example/a" })
    const last = seen[seen.length - 1]
    expect(last.body.search_parameters).toMatchObject({ mode: "on", return_citations: true, max_search_results: 5 })
    expect(last.body.reasoning_effort).toBe("high")
    expect(last.headers["authorization"]).toBe("Bearer xai-key")
  })
})
