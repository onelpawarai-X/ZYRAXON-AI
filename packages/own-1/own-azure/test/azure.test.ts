// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { createAzure } from "../src/index.ts"

const seen: Array<{ path: string; query: string; headers: Record<string, string>; body: Record<string, unknown> }> = []

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = request.method === "POST" ? JSON.parse(await request.text()) : {}
    seen.push({ path: url.pathname, query: url.search, headers: Object.fromEntries(request.headers), body })
    if (url.pathname.endsWith("/embeddings")) {
      return Response.json({ data: [{ index: 0, embedding: [0.1, 0.2] }], usage: { prompt_tokens: 3 } })
    }
    return Response.json({
      id: "chatcmpl-azure",
      model: body.model,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "azure ok" } }],
      usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
    })
  },
})

afterAll(() => server.stop(true))

describe("azure openai", () => {
  test("routes to deployment paths with api-version and api-key auth", async () => {
    const azure = createAzure({ baseURL: `http://localhost:${server.port}`, apiKey: "az-key", apiVersion: "2024-12-01-preview" })
    const result = await azure.languageModel("my-deployment").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    expect(result.content[0]).toMatchObject({ type: "text", text: "azure ok" })
    const last = seen[seen.length - 1]
    expect(last.path).toBe("/openai/deployments/my-deployment/chat/completions")
    expect(last.query).toContain("api-version=2024-12-01-preview")
    expect(last.headers["api-key"]).toBe("az-key")
    expect(last.headers["authorization"]).toBeUndefined()
    expect(last.body.model).toBe("my-deployment")
  })

  test("supports Entra ID bearer tokens", async () => {
    const azure = createAzure({
      baseURL: `http://localhost:${server.port}`,
      tokenProvider: async () => "entra-token",
    })
    await azure.languageModel("deploy-2").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    const last = seen[seen.length - 1]
    expect(last.headers["authorization"]).toBe("Bearer entra-token")
    expect(last.headers["api-key"]).toBeUndefined()
  })

  test("embeddings use the deployment embeddings path", async () => {
    const azure = createAzure({ baseURL: `http://localhost:${server.port}`, apiKey: "k" })
    const result = await azure.embeddingModel("embed-deploy").doEmbed({ values: ["hello"] })
    expect(result.embeddings).toEqual([[0.1, 0.2]])
    expect(seen[seen.length - 1].path).toBe("/openai/deployments/embed-deploy/embeddings")
    expect(seen[seen.length - 1].query).toContain("api-version=2024-10-21")
  })
})
