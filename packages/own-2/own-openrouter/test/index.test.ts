import { describe, expect, test } from "bun:test"
import {
  OPENROUTER_BASE_URL,
  createOpenRouter,
  extractOpenRouterReasoning,
  mapOpenRouterUsage,
  toProviderPreferences,
  withRouting,
} from "@zyraxon-ai/own-openrouter"
import type { LanguageModelStreamPart } from "@zyraxon-ai/own-ai"

function mockServer(handler: (request: Request, body: any) => Response | Promise<Response>) {
  const requests: Array<{ url: string; body: any; headers: Headers }> = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const body = await request.json().catch(() => undefined)
      requests.push({ url: request.url, body, headers: request.headers })
      return handler(request, body)
    },
  })
  return { server, requests, baseURL: `http://localhost:${server.port}/api/v1` }
}

async function collect(stream: ReadableStream<LanguageModelStreamPart>) {
  const parts: LanguageModelStreamPart[] = []
  const reader = stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
  }
  return parts
}

describe("routing preferences", () => {
  test("maps camelCase routing to OpenRouter provider fields", () => {
    expect(
      toProviderPreferences({
        order: ["anthropic", "openai"],
        allowFallbacks: false,
        sort: "throughput",
        only: ["anthropic"],
        ignore: ["deepinfra"],
        requireParameters: true,
        dataCollection: "deny",
        maxPrice: { prompt: 1, completion: 2 },
      }),
    ).toEqual({
      order: ["anthropic", "openai"],
      allow_fallbacks: false,
      sort: "throughput",
      only: ["anthropic"],
      ignore: ["deepinfra"],
      require_parameters: true,
      data_collection: "deny",
      max_price: { prompt: 1, completion: 2 },
    })
  })

  test("returns undefined for empty routing and injects into bodies", () => {
    expect(toProviderPreferences(undefined)).toBeUndefined()
    expect(toProviderPreferences({})).toBeUndefined()
    expect(withRouting({ model: "m", messages: [] }, { order: ["openai"] })).toEqual({
      model: "m",
      messages: [],
      provider: { order: ["openai"] },
    })
  })
})

describe("usage and reasoning", () => {
  test("maps cost into usage", () => {
    expect(mapOpenRouterUsage({ prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0.002 })).toEqual({
      inputTokens: 10,
      outputTokens: 5,
      totalTokens: 15,
      costUsd: 0.002,
    })
    expect(mapOpenRouterUsage(undefined)).toEqual({})
  })

  test("extracts reasoning from both fields", () => {
    expect(extractOpenRouterReasoning({ reasoning: "steps" })).toBe("steps")
    expect(extractOpenRouterReasoning({ reasoning_content: "legacy" })).toBe("legacy")
    expect(extractOpenRouterReasoning({})).toBeUndefined()
  })
})

describe("provider", () => {
  test("uses the OpenRouter base URL and attribution headers", async () => {
    const { server, requests, baseURL } = mockServer(() =>
      Response.json({
        id: "gen-1",
        object: "chat.completion",
        created: 1,
        model: "anthropic/claude",
        choices: [{ index: 0, message: { role: "assistant", content: "ok", reasoning: "thought" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6, cost: 0.0007 },
      }),
    )
    const provider = createOpenRouter({
      apiKey: "sk-or",
      baseURL,
      appName: "zyraxon",
      appUrl: "https://zyraxon.ai",
      routing: { order: ["anthropic"], allowFallbacks: false },
    })
    try {
      const result = await provider.chat("anthropic/claude").doGenerate({
        prompt: [{ role: "user", content: "hi" }],
        providerOptions: { openrouter: { transforms: ["middle-out"] } },
      })
      expect(provider.name).toBe("openrouter")
      expect(requests[0]!.headers.get("authorization")).toBe("Bearer sk-or")
      expect(requests[0]!.headers.get("x-title")).toBe("zyraxon")
      expect(requests[0]!.headers.get("http-referer")).toBe("https://zyraxon.ai")
      expect(requests[0]!.body.provider).toEqual({ order: ["anthropic"], allow_fallbacks: false })
      expect(requests[0]!.body.transforms).toEqual(["middle-out"])
      expect(result.content).toEqual([
        { type: "reasoning", text: "thought" },
        { type: "text", text: "ok" },
      ])
      expect(result.usage).toEqual({ inputTokens: 4, outputTokens: 2, totalTokens: 6, costUsd: 0.0007 })
    } finally {
      server.stop(true)
    }
  })

  test("per-call routing overrides the default", async () => {
    const { server, requests, baseURL } = mockServer(() =>
      Response.json({ id: "1", object: "chat.completion", created: 1, model: "m", choices: [{ index: 0, message: { role: "assistant", content: "x" } }] }),
    )
    const provider = createOpenRouter({ apiKey: "k", baseURL, routing: { order: ["a"] } })
    try {
      await provider.chat("m").doGenerate({
        prompt: [{ role: "user", content: "hi" }],
        providerOptions: { openrouter: { routing: { order: ["b"], sort: "price" } } },
      })
      expect(requests[0]!.body.provider).toEqual({ order: ["b"], sort: "price" })
    } finally {
      server.stop(true)
    }
  })

  test("streams reasoning and cost", async () => {
    const encoder = new TextEncoder()
    const { server, baseURL } = mockServer(() => {
      const lines = [
        'data: {"id":"c","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"reasoning":"why"}}]}',
        'data: {"id":"c","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"answer"}}]}',
        'data: {"id":"c","object":"chat.completion.chunk","created":1,"model":"m","choices":[],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2,"cost":0.01}}',
        "data: [DONE]",
      ]
      return new Response(
        new ReadableStream({
          start(controller) {
            for (const line of lines) controller.enqueue(encoder.encode(`${line}\n`))
            controller.close()
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      )
    })
    const provider = createOpenRouter({ apiKey: "k", baseURL })
    try {
      const { stream } = await provider.chat("m").doStream({ prompt: [{ role: "user", content: "q" }] })
      const parts = await collect(stream)
      expect(parts.find((part) => part.type === "reasoning-delta")).toMatchObject({ delta: "why" })
      expect(parts.find((part) => part.type === "finish")).toMatchObject({ usage: { costUsd: 0.01, totalTokens: 2 } })
    } finally {
      server.stop(true)
    }
  })

  test("discovers models, credits and generation stats", async () => {
    const { server, baseURL, requests } = mockServer((request) => {
      const url = new URL(request.url)
      if (url.pathname.endsWith("/models"))
        return Response.json({
          data: [
            { id: "openai/gpt", name: "GPT", context_length: 128000, pricing: { prompt: "0.000001", completion: "0.000002" } },
            { id: "anthropic/claude", name: "Claude", context_length: 200000, pricing: { prompt: "0.000003", completion: "0.000015" } },
          ],
        })
      if (url.pathname.endsWith("/credits")) return Response.json({ data: { total_credits: 10, total_usage: 2.5 } })
      if (url.pathname.endsWith("/generation"))
        return Response.json({
          data: { id: url.searchParams.get("id"), model: "openai/gpt", total_cost: 0.02, tokens_prompt: 10, tokens_completion: 20 },
        })
      return new Response("nope", { status: 404 })
    })
    const provider = createOpenRouter({ apiKey: "k", baseURL })
    try {
      const models = await provider.models.list()
      expect(models).toHaveLength(2)
      expect((await provider.models.get("anthropic/claude"))?.context_length).toBe(200000)
      expect(await provider.models.get("missing")).toBeUndefined()
      expect(await provider.credits()).toEqual({ total_credits: 10, total_usage: 2.5 })
      expect(await provider.generation("gen-1")).toMatchObject({ id: "gen-1", total_cost: 0.02 })
      expect(requests.some((request) => request.url.includes("id=gen-1"))).toBe(true)
    } finally {
      server.stop(true)
    }
  })

  test("defaults to the public OpenRouter endpoint", () => {
    const provider = createOpenRouter({ apiKey: "k" })
    expect(provider.client.baseURL).toBe(process.env.OPENROUTER_BASE_URL ?? OPENROUTER_BASE_URL)
  })
})
