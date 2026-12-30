// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { CEREBRAS_BASE_URL, CEREBRAS_MODELS, createCerebras } from "../src/index.ts"

const seen: Array<{ path: string; body: Record<string, unknown>; headers: Record<string, string> }> = []
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = JSON.parse(await request.text()) as Record<string, unknown>
    seen.push({ path: url.pathname, body, headers: Object.fromEntries(request.headers) })
    return Response.json({
      model: body.model,
      choices: [{ index: 0, finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "lookup", arguments: '{"q":"x"}' } }] } }],
      usage: { prompt_tokens: 6, completion_tokens: 4, total_tokens: 10 },
    })
  },
})
afterAll(() => server.stop(true))

describe("cerebras", () => {
  test("parses tool calls and reports usage", async () => {
    expect(CEREBRAS_BASE_URL).toBe("https://api.cerebras.ai/v1")
    expect(CEREBRAS_MODELS.length).toBeGreaterThan(3)
    const cerebras = createCerebras({ apiKey: "csk-test", baseURL: `http://localhost:${server.port}` })
    const result = await cerebras.languageModel("qwen-3-32b").doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "find" }] }],
      tools: [{ type: "function", name: "lookup", inputSchema: { type: "object", properties: { q: { type: "string" } } } }],
    })
    expect(result.content.find((part) => part.type === "tool-call")).toMatchObject({ toolName: "lookup", input: { q: "x" } })
    expect(result.finishReason.unified).toBe("tool-calls")
    expect(result.usage.totalTokens).toBe(10)
    expect(seen[seen.length - 1].headers["authorization"]).toBe("Bearer csk-test")
  })
})
