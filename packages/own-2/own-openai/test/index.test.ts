import { describe, expect, test } from "bun:test"
import {
  OpenAIClient,
  OpenAIError,
  ToolCallAccumulator,
  createOpenAI,
  mapFinishReason,
  mapUsage,
  parseToolArguments,
  toOpenAIMessages,
  toOpenAIToolChoice,
  toOpenAITools,
} from "@zyraxon-ai/own-openai"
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
  return { server, requests, baseURL: `http://localhost:${server.port}/v1` }
}

function sse(lines: string[]): Response {
  const stream = new ReadableStream({
    start(controller) {
      for (const line of lines) controller.enqueue(new TextEncoder().encode(`${line}\n`))
      controller.close()
    },
  })
  return new Response(stream, { headers: { "content-type": "text/event-stream" } })
}

async function collect(stream: ReadableStream<LanguageModelStreamPart>): Promise<LanguageModelStreamPart[]> {
  const parts: LanguageModelStreamPart[] = []
  const reader = stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
  }
  return parts
}

describe("mapping", () => {
  test("converts model messages including tool calls and results", () => {
    const messages = toOpenAIMessages([
      { role: "system", content: "be brief" },
      { role: "user", content: [{ type: "text", text: "look" }, { type: "image", image: "https://example.com/a.png" }] },
      {
        role: "assistant",
        content: [
          { type: "reasoning", text: "thinking" },
          { type: "text", text: "calling" },
          { type: "tool-call", toolCallId: "c1", toolName: "lookup", input: { id: 7 } },
        ],
      },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "c1", toolName: "lookup", output: { ok: true } }] },
    ])
    expect(messages[0]).toEqual({ role: "system", content: "be brief" })
    expect(messages[1]!.content).toEqual([
      { type: "text", text: "look" },
      { type: "image_url", image_url: { url: "https://example.com/a.png" } },
    ])
    expect(messages[2]).toEqual({
      role: "assistant",
      content: "calling",
      tool_calls: [{ id: "c1", type: "function", function: { name: "lookup", arguments: '{"id":7}' } }],
      reasoning_content: "thinking",
    })
    expect(messages[3]).toEqual({ role: "tool", tool_call_id: "c1", content: '{"ok":true}' })
  })

  test("maps tools, tool choice, finish reasons and usage", () => {
    expect(
      toOpenAITools([
        { type: "function", name: "search", description: "Search", inputSchema: { type: "object" }, providerOptions: { strict: true } },
      ]),
    ).toEqual([{ type: "function", function: { name: "search", description: "Search", parameters: { type: "object" }, strict: true } }])
    expect(toOpenAITools([])).toBeUndefined()
    expect(toOpenAIToolChoice({ type: "tool", toolName: "search" })).toEqual({ type: "function", function: { name: "search" } })
    expect(toOpenAIToolChoice({ type: "required" })).toBe("required")
    expect(toOpenAIToolChoice(undefined)).toBeUndefined()

    expect(mapFinishReason("stop")).toBe("stop")
    expect(mapFinishReason("length")).toBe("length")
    expect(mapFinishReason("content_filter")).toBe("content-filter")
    expect(mapFinishReason("tool_calls")).toBe("tool-calls")
    expect(mapFinishReason("weird")).toBe("other")
    expect(mapFinishReason(null)).toBe("unknown")

    expect(
      mapUsage({
        prompt_tokens: 10,
        completion_tokens: 5,
        total_tokens: 15,
        prompt_tokens_details: { cached_tokens: 4 },
        completion_tokens_details: { reasoning_tokens: 2 },
      }),
    ).toEqual({ inputTokens: 10, outputTokens: 5, totalTokens: 15, cachedInputTokens: 4, reasoningTokens: 2 })
    expect(mapUsage(undefined)).toEqual({})
  })

  test("accumulates tool call fragments and parses arguments", () => {
    const accumulator = new ToolCallAccumulator()
    accumulator.push([{ index: 0, id: "call_1", function: { name: "get_weather", arguments: '{"city"' } }])
    accumulator.push([{ index: 0, function: { arguments: ':"Paris"}' } }])
    accumulator.push([{ index: 1, id: "call_2", function: { name: "now", arguments: "" } }])
    expect(accumulator.finish()).toEqual([
      { id: "call_1", name: "get_weather", arguments: '{"city":"Paris"}' },
      { id: "call_2", name: "now", arguments: "" },
    ])
    expect(parseToolArguments('{"a":1}')).toEqual({ a: 1 })
    expect(parseToolArguments("")).toEqual({})
    expect(parseToolArguments("{oops")).toEqual({ __raw: "{oops" })
  })
})

describe("client", () => {
  test("creates chat completions with auth headers", async () => {
    const { server, requests, baseURL } = mockServer(() =>
      Response.json({
        id: "chatcmpl-1",
        object: "chat.completion",
        created: 1_700_000_000,
        model: "gpt-test",
        choices: [{ index: 0, message: { role: "assistant", content: "hi" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
      }),
    )
    const client = new OpenAIClient({ apiKey: "sk-test", baseURL, organization: "org-1" })
    try {
      const response = await client.chat.completions.create({
        model: "gpt-test",
        messages: [{ role: "user", content: "hello" }],
        temperature: 0.2,
      })
      expect(response.choices[0]!.message!.content).toBe("hi")
      expect(requests[0]!.headers.get("authorization")).toBe("Bearer sk-test")
      expect(requests[0]!.headers.get("openai-organization")).toBe("org-1")
      expect(requests[0]!.body).toMatchObject({ model: "gpt-test", stream: false, temperature: 0.2 })
    } finally {
      server.stop(true)
    }
  })

  test("streams chat chunks and usage", async () => {
    const { server, baseURL } = mockServer(() =>
      sse([
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"Hel"}}]}',
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"lo"}}]}',
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[],"usage":{"prompt_tokens":2,"completion_tokens":2,"total_tokens":4}}',
        "data: [DONE]",
      ]),
    )
    const client = new OpenAIClient({ apiKey: "k", baseURL })
    try {
      const chunks: string[] = []
      let usage: unknown
      for await (const chunk of client.chat.completions.stream({ model: "m", messages: [{ role: "user", content: "hi" }] })) {
        chunks.push(chunk.choices[0]?.delta?.content ?? "")
        if (chunk.usage) usage = chunk.usage
      }
      expect(chunks.join("")).toBe("Hello")
      expect(usage).toEqual({ prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 })
    } finally {
      server.stop(true)
    }
  })

  test("maps API errors and exposes retry metadata", async () => {
    const { server, baseURL } = mockServer(
      () =>
        Response.json(
          { error: { message: "bad key", type: "invalid_request_error", code: "invalid_api_key", param: null } },
          { status: 401, headers: { "x-request-id": "req-1" } },
        ),
    )
    const client = new OpenAIClient({ apiKey: "k", baseURL })
    try {
      const error = await client.chat.completions.create({ model: "m", messages: [] }).catch((caught) => caught)
      expect(error).toBeInstanceOf(OpenAIError)
      expect(error).toMatchObject({
        statusCode: 401,
        code: "invalid_api_key",
        type: "invalid_request_error",
        requestId: "req-1",
        isRetryable: false,
      })
      expect(error.message).toBe("bad key")
    } finally {
      server.stop(true)
    }
  })

  test("retries rate limits then succeeds", async () => {
    let attempts = 0
    const { server, baseURL } = mockServer(() => {
      attempts++
      if (attempts === 1)
        return Response.json({ error: { message: "slow down" } }, { status: 429, headers: { "retry-after": "0" } })
      return Response.json({ id: "1", object: "chat.completion", created: 1, model: "m", choices: [{ index: 0, message: { role: "assistant", content: "ok" } }] })
    })
    const logs: Array<{ attempt: number; status?: number }> = []
    const client = new OpenAIClient({ apiKey: "k", baseURL, maxRetries: 2, log: (event) => logs.push(event) })
    try {
      const response = await client.chat.completions.create({ model: "m", messages: [] })
      expect(response.choices[0]!.message!.content).toBe("ok")
      expect(attempts).toBe(2)
      expect(logs.map((entry) => entry.status)).toEqual([429, 200])
    } finally {
      server.stop(true)
    }
  })

  test("supports embeddings, images, moderation, responses and models", async () => {
    const { server, baseURL } = mockServer((request) => {
      const path = new URL(request.url).pathname
      if (path.endsWith("/embeddings"))
        return Response.json({ object: "list", model: "e", data: [{ index: 0, embedding: [0.1, 0.2], object: "embedding" }], usage: { prompt_tokens: 2, total_tokens: 2 } })
      if (path.endsWith("/images/generations")) return Response.json({ created: 1, data: [{ url: "https://img" }] })
      if (path.endsWith("/moderations"))
        return Response.json({ id: "mod-1", model: "omni", results: [{ flagged: false, categories: {}, category_scores: {} }] })
      if (path.endsWith("/responses"))
        return Response.json({ id: "resp-1", model: "gpt", output: [{ type: "message" }], output_text: "done", usage: { total_tokens: 3 } })
      if (path.endsWith("/models")) return Response.json({ data: [{ id: "gpt-test", created: 1, owned_by: "openai" }] })
      return new Response("not found", { status: 404 })
    })
    const client = new OpenAIClient({ apiKey: "k", baseURL })
    try {
      expect((await client.embeddings.create({ model: "e", input: ["a"] })).data[0]!.embedding).toEqual([0.1, 0.2])
      expect((await client.images.generate({ prompt: "cat" })).data[0]!.url).toBe("https://img")
      expect((await client.moderations.create({ input: "hi" })).results[0]!.flagged).toBe(false)
      expect((await client.responses.create({ model: "gpt", input: "hi" })).output_text).toBe("done")
      expect((await client.models.list()).data[0]!.id).toBe("gpt-test")
    } finally {
      server.stop(true)
    }
  })
})

describe("provider", () => {
  test("generates text and tool calls", async () => {
    const { server, baseURL, requests } = mockServer(() =>
      Response.json({
        id: "chatcmpl-2",
        object: "chat.completion",
        created: 1_700_000_000,
        model: "gpt-test",
        choices: [
          {
            index: 0,
            message: {
              role: "assistant",
              content: "sunny",
              reasoning_content: "checked weather",
              tool_calls: [{ id: "call_1", type: "function", function: { name: "weather", arguments: '{"city":"Paris"}' } }],
            },
            finish_reason: "tool_calls",
          },
        ],
        usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
      }),
    )
    const provider = createOpenAI({ apiKey: "k", baseURL })
    const model = provider.chat("gpt-test")
    try {
      const result = await model.doGenerate({
        prompt: [{ role: "user", content: "weather?" }],
        tools: [{ type: "function", name: "weather", inputSchema: { type: "object" } }],
        toolChoice: { type: "auto" },
        maxOutputTokens: 64,
        temperature: 0.1,
      })
      expect(result.finishReason).toBe("tool-calls")
      expect(result.usage).toMatchObject({ inputTokens: 5, outputTokens: 3, totalTokens: 8 })
      expect(result.content).toEqual([
        { type: "reasoning", text: "checked weather" },
        { type: "text", text: "sunny" },
        { type: "tool-call", toolCallId: "call_1", toolName: "weather", input: { city: "Paris" } },
      ])
      expect(requests[0]!.body.max_tokens).toBe(64)
      expect(requests[0]!.body.tool_choice).toBe("auto")
    } finally {
      server.stop(true)
    }
  })

  test("streams text, reasoning and tool calls", async () => {
    const { server, baseURL } = mockServer(() =>
      sse([
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"reasoning_content":"plan"}}]}',
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"content":"Look"}}]}',
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"call_9","function":{"name":"lookup","arguments":"{\\"q\\":"}}]}}]}',
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"x\\"}"}}]},"finish_reason":"tool_calls"}]}',
        'data: {"id":"c1","object":"chat.completion.chunk","created":1,"model":"m","choices":[],"usage":{"prompt_tokens":1,"completion_tokens":2,"total_tokens":3}}',
        "data: [DONE]",
      ]),
    )
    const provider = createOpenAI({ apiKey: "k", baseURL })
    try {
      const { stream } = await provider.chat("m").doStream({ prompt: [{ role: "user", content: "hi" }] })
      const parts = await collect(stream)
      const types = parts.map((part) => part.type)
      expect(types).toContain("reasoning-delta")
      expect(types).toContain("text-delta")
      expect(parts.find((part) => part.type === "text-delta")).toMatchObject({ delta: "Look" })
      expect(parts.find((part) => part.type === "tool-call")).toMatchObject({ toolCallId: "call_9", toolName: "lookup", input: '{"q":"x"}' })
      expect(parts.find((part) => part.type === "finish")).toMatchObject({ finishReason: "tool-calls", usage: { totalTokens: 3 } })
    } finally {
      server.stop(true)
    }
  })

  test("embeds documents", async () => {
    const { server, baseURL } = mockServer(() =>
      Response.json({
        object: "list",
        model: "e",
        data: [
          { index: 1, embedding: [0.3], object: "embedding" },
          { index: 0, embedding: [0.1], object: "embedding" },
        ],
        usage: { prompt_tokens: 4, total_tokens: 4 },
      }),
    )
    const provider = createOpenAI({ apiKey: "k", baseURL })
    try {
      const result = await provider.embedding("e").doEmbed({ values: ["a", "b"] })
      expect(result.embeddings).toEqual([[0.1], [0.3]])
      expect(result.usage).toEqual({ tokens: 4 })
    } finally {
      server.stop(true)
    }
  })

  test("emits error parts when the transport fails mid-stream", async () => {
    const provider = createOpenAI({
      apiKey: "k",
      baseURL: "https://api.test/v1",
      fetch: (async () => {
        throw new Error("network down")
      }) as unknown as typeof fetch,
    })
    const { stream } = await provider.chat("m").doStream({ prompt: [{ role: "user", content: "hi" }] })
    const parts = await collect(stream)
    const error = parts.find((part) => part.type === "error")
    expect(error).toBeDefined()
  })
})
