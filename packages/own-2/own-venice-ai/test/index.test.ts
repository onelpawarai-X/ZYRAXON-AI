import { describe, expect, test } from "bun:test"
import {
  VENICE_BASE_URL,
  createVenice,
  mapVeniceUsage,
  toVeniceParameters,
  withVeniceParameters,
} from "@zyraxon-ai/own-venice-ai"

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

describe("venice parameters", () => {
  test("maps camelCase options to venice_parameters", () => {
    expect(
      toVeniceParameters({
        includeVeniceSystemPrompt: false,
        enableWebSearch: "auto",
        enableWebCitations: true,
        enableWebScraping: false,
        stripThinkingResponse: true,
        disableThinking: false,
        characterSlug: "guide",
      }),
    ).toEqual({
      include_venice_system_prompt: false,
      enable_web_search: "auto",
      enable_web_citations: true,
      enable_web_scraping: false,
      strip_thinking_response: true,
      disable_thinking: false,
      character_slug: "guide",
    })
    expect(toVeniceParameters(undefined)).toBeUndefined()
    expect(toVeniceParameters({})).toBeUndefined()
  })

  test("injects parameters into raw bodies", () => {
    expect(withVeniceParameters({ model: "m", messages: [] }, { enableWebSearch: "on" })).toEqual({
      model: "m",
      messages: [],
      venice_parameters: { enable_web_search: "on" },
    })
  })

  test("maps cost", () => {
    expect(mapVeniceUsage({ prompt_tokens: 3, completion_tokens: 1, total_tokens: 4, cost: 0.004 })).toEqual({
      inputTokens: 3,
      outputTokens: 1,
      totalTokens: 4,
      costUsd: 0.004,
    })
  })
})

describe("provider", () => {
  test("sends venice_parameters with chat requests", async () => {
    const { server, requests, baseURL } = mockServer(() =>
      Response.json({
        id: "1",
        object: "chat.completion",
        created: 1,
        model: "llama-3.3-70b",
        choices: [{ index: 0, message: { role: "assistant", content: "hi from venice" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7, cost: 0.0009 },
      }),
    )
    const provider = createVenice({
      apiKey: "venice-key",
      baseURL,
      venice: { includeVeniceSystemPrompt: false, enableWebSearch: "auto", enableWebCitations: true },
    })
    try {
      const result = await provider.chat("llama-3.3-70b").doGenerate({ prompt: [{ role: "user", content: "hi" }] })
      expect(result.content).toEqual([{ type: "text", text: "hi from venice" }])
      expect(result.usage.costUsd).toBe(0.0009)
      expect(requests[0]!.headers.get("authorization")).toBe("Bearer venice-key")
      expect(requests[0]!.body.venice_parameters).toEqual({
        include_venice_system_prompt: false,
        enable_web_search: "auto",
        enable_web_citations: true,
      })
    } finally {
      server.stop(true)
    }
  })

  test("uses the private model variant when requested", async () => {
    const { server, requests, baseURL } = mockServer(() =>
      Response.json({ id: "1", object: "chat.completion", created: 1, model: "m", choices: [{ index: 0, message: { role: "assistant", content: "x" } }] }),
    )
    const provider = createVenice({ apiKey: "k", baseURL, privateModel: true })
    try {
      const model = provider.chat("llama-3.3-70b")
      expect(model.effectiveModelId).toBe("llama-3.3-70b-private")
      await model.doGenerate({ prompt: [{ role: "user", content: "hi" }] })
      expect(requests[0]!.body.model).toBe("llama-3.3-70b-private")
      expect(provider.chat("already-private").effectiveModelId).toBe("already-private")
    } finally {
      server.stop(true)
    }
  })

  test("per-call venice parameters override defaults", async () => {
    const { server, requests, baseURL } = mockServer(() =>
      Response.json({ id: "1", object: "chat.completion", created: 1, model: "m", choices: [{ index: 0, message: { role: "assistant", content: "x" } }] }),
    )
    const provider = createVenice({ apiKey: "k", baseURL, venice: { enableWebSearch: "off" } })
    try {
      await provider.chat("m").doGenerate({
        prompt: [{ role: "user", content: "hi" }],
        providerOptions: { venice: { venice_parameters: { enableWebSearch: "on", characterSlug: "guide" } } },
      })
      expect(requests[0]!.body.venice_parameters).toEqual({ enable_web_search: "on", character_slug: "guide" })
    } finally {
      server.stop(true)
    }
  })

  test("lists model specs and fetches a single model", async () => {
    const { server, baseURL } = mockServer(() =>
      Response.json({
        data: [
          { id: "llama-3.3-70b", object: "model", owned_by: "venice", model_spec: { name: "Llama", availableContextTokens: 65536, privacy: "private" } },
          { id: "qwen-2.5", object: "model", owned_by: "venice", model_spec: { name: "Qwen", availableContextTokens: 32768 } },
        ],
      }),
    )
    const provider = createVenice({ apiKey: "k", baseURL })
    try {
      const models = await provider.models.list()
      expect(models).toHaveLength(2)
      expect((await provider.models.get("qwen-2.5"))?.model_spec?.availableContextTokens).toBe(32768)
      expect(await provider.models.get("unknown")).toBeUndefined()
    } finally {
      server.stop(true)
    }
  })

  test("generates images", async () => {
    const { server, requests, baseURL } = mockServer(() => Response.json({ images: ["base64-image"] }))
    const provider = createVenice({ apiKey: "k", baseURL })
    try {
      const result = await provider.image({ prompt: "a cat", model: "flux-dev", width: 512, height: 512 })
      expect(result.images).toEqual(["base64-image"])
      expect(requests[0]!.url).toBe(`${baseURL}/image/generate`)
      expect(requests[0]!.body).toEqual({ prompt: "a cat", model: "flux-dev", width: 512, height: 512 })
    } finally {
      server.stop(true)
    }
  })

  test("defaults to the public Venice endpoint", () => {
    expect(createVenice({ apiKey: "k" }).client.baseURL).toBe(process.env.VENICE_BASE_URL ?? VENICE_BASE_URL)
  })
})
