import { describe, expect, test } from "bun:test"
import {
  GATEWAY_BASE_URL,
  UNIVERSAL_PATH,
  buildGatewayUrl,
  createAiGateway,
  gatewayHeaders,
} from "@zyraxon-ai/own-ai-gateway"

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

describe("url building", () => {
  test("builds provider and universal URLs", () => {
    expect(buildGatewayUrl({ accountId: "acc", gatewayId: "gw", provider: "openai" })).toBe(
      `${GATEWAY_BASE_URL}/acc/gw/openai`,
    )
    expect(buildGatewayUrl({ accountId: "acc", gatewayId: "gw", provider: "anthropic", path: "/v1/messages" })).toBe(
      `${GATEWAY_BASE_URL}/acc/gw/anthropic/v1/messages`,
    )
    expect(buildGatewayUrl({ accountId: "a b", gatewayId: "g/w", provider: "compat" })).toBe(
      `${GATEWAY_BASE_URL}/a%20b/g%2Fw/compat`,
    )
    expect(UNIVERSAL_PATH).toBe("/compat/chat/completions")
  })
})

describe("gateway headers", () => {
  test("maps settings to cf-aig headers", () => {
    expect(
      gatewayHeaders({
        accountId: "a",
        gatewayId: "g",
        gatewayToken: "token",
        byokAlias: "prod-key",
        cache: { cacheTtl: 300, skipCache: true, collectLog: false },
        metadata: { team: "ai" },
      }),
    ).toEqual({
      "cf-aig-authorization": "Bearer token",
      "cf-aig-byok-alias": "prod-key",
      "cf-aig-cache-ttl": "300",
      "cf-aig-skip-cache": "true",
      "cf-aig-collect-log": "false",
      "cf-aig-metadata-team": "ai",
    })
    expect(gatewayHeaders({ accountId: "a", gatewayId: "g" })).toEqual({})
  })
})

describe("provider", () => {
  test("routes chat completions through the gateway", async () => {
    const { server, requests, baseURL } = mockServer(() =>
      Response.json({
        id: "1",
        object: "chat.completion",
        created: 1,
        model: "gpt-4o-mini",
        choices: [{ index: 0, message: { role: "assistant", content: "through gateway" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 },
      }),
    )
    const gateway = createAiGateway({
      accountId: "acc",
      gatewayId: "gw",
      provider: "compat",
      apiKey: "sk-upstream",
      gatewayToken: "cf-token",
      byokAlias: "openai-prod",
      cache: { cacheTtl: 60 },
      baseURL,
    })
    try {
      const result = await gateway.chat("gpt-4o-mini").doGenerate({ prompt: [{ role: "user", content: "hi" }] })
      expect(result.content).toEqual([{ type: "text", text: "through gateway" }])
      expect(requests[0]!.url).toBe(`${baseURL}/chat/completions`)
      expect(requests[0]!.headers.get("cf-aig-authorization")).toBe("Bearer cf-token")
      expect(requests[0]!.headers.get("cf-aig-byok-alias")).toBe("openai-prod")
      expect(requests[0]!.headers.get("cf-aig-cache-ttl")).toBe("60")
      expect(requests[0]!.headers.get("authorization")).toBe("Bearer sk-upstream")
    } finally {
      server.stop(true)
    }
  })

  test("calls the universal endpoint with provider override", async () => {
    const { server, requests, baseURL } = mockServer(() =>
      Response.json({ choices: [{ message: { content: "universal" } }] }),
    )
    const gateway = createAiGateway({ accountId: "acc", gatewayId: "gw", apiKey: "k", baseURL })
    try {
      const response = (await gateway.universal({
        model: "openai/gpt-4o",
        provider: "openai",
        messages: [{ role: "user", content: "hi" }],
      })) as { choices: Array<{ message: { content: string } }> }
      expect(response.choices[0]!.message.content).toBe("universal")
      expect(requests[0]!.url).toBe(`${baseURL}${UNIVERSAL_PATH}`)
      expect(requests[0]!.body).toEqual({
        model: "openai/gpt-4o",
        provider: "openai",
        messages: [{ role: "user", content: "hi" }],
      })
    } finally {
      server.stop(true)
    }
  })

  test("streams universal endpoint events", async () => {
    const encoder = new TextEncoder()
    const { server, baseURL } = mockServer(() => {
      const payload = ['data: {"choices":[{"delta":{"content":"a"}}]}', 'data: {"choices":[{"delta":{"content":"b"}}]}', "data: [DONE]"]
      return new Response(
        new ReadableStream({
          start(controller) {
            for (const line of payload) controller.enqueue(encoder.encode(`${line}\n`))
            controller.close()
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      )
    })
    const gateway = createAiGateway({ accountId: "acc", gatewayId: "gw", apiKey: "k", baseURL })
    try {
      const events: string[] = []
      for await (const data of gateway.universalStream({ model: "m", messages: [] })) events.push(data)
      expect(events).toHaveLength(2)
      expect(JSON.parse(events[0]!)).toEqual({ choices: [{ delta: { content: "a" } }] })
    } finally {
      server.stop(true)
    }
  })

  test("surfaces gateway errors", async () => {
    const { server, baseURL } = mockServer(() => Response.json({ error: "unauthorized" }, { status: 401 }))
    const gateway = createAiGateway({ accountId: "acc", gatewayId: "gw", apiKey: "k", baseURL })
    try {
      await expect(gateway.universal({ model: "m", messages: [] })).rejects.toThrow(/401/)
    } finally {
      server.stop(true)
    }
  })

  test("defaults the gateway URL from account and gateway ids", () => {
    const gateway = createAiGateway({ accountId: "acc", gatewayId: "gw", apiKey: "k" })
    expect(gateway.url).toBe(`${GATEWAY_BASE_URL}/acc/gw/compat`)
    expect(gateway.headers()).toEqual({})
  })
})
