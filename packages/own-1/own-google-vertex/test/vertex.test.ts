// Copyright (c) 2027 onelpawarai. All rights reserved.

import { generateKeyPairSync } from "node:crypto"
import { afterAll, describe, expect, test } from "bun:test"
import { buildJwtAssertion, createGoogleVertex, TokenProvider } from "../src/index.ts"

const seen: Array<{ path: string; headers: Record<string, string>; body: Record<string, unknown> }> = []
let tokenRequests = 0
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString()

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === "/token") {
      tokenRequests++
      return Response.json({ access_token: `token-${tokenRequests}`, expires_in: 3600 })
    }
    const body = request.method === "POST" ? JSON.parse(await request.text()) : {}
    seen.push({ path: url.pathname, headers: Object.fromEntries(request.headers), body })
    return Response.json({
      candidates: [{ content: { role: "model", parts: [{ text: "vertex ok" }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2, totalTokenCount: 5 },
    })
  },
})

afterAll(() => server.stop(true))

describe("google vertex", () => {
  test("uses project/location publisher paths with express-mode API keys", async () => {
    const vertex = createGoogleVertex({ project: "proj-1", location: "europe-west4", apiKey: "vk", baseURL: `http://localhost:${server.port}` })
    const result = await vertex.languageModel("gemini-2.5-pro").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    expect(result.content[0]).toMatchObject({ type: "text", text: "vertex ok" })
    const last = seen[seen.length - 1]
    expect(last.path).toBe("/projects/proj-1/locations/europe-west4/publishers/google/models/gemini-2.5-pro:generateContent")
    expect(last.headers["x-goog-api-key"]).toBe("vk")
  })

  test("exchanges a service-account JWT for a cached bearer token", async () => {
    const vertex = createGoogleVertex({
      project: "proj-1",
      location: "us-central1",
      baseURL: `http://localhost:${server.port}`,
      serviceAccount: { client_email: "svc@proj.iam.gserviceaccount.com", private_key: pem, token_uri: `http://localhost:${server.port}/token` },
    })
    await vertex.languageModel("gemini-2.5-flash").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] })
    await vertex.languageModel("gemini-2.5-flash").doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "again" }] }] })
    expect(tokenRequests).toBe(1)
    expect(seen[seen.length - 1].headers["authorization"]).toBe("Bearer token-1")
    expect(seen[seen.length - 1].path).toBe("/projects/proj-1/locations/us-central1/publishers/google/models/gemini-2.5-flash:generateContent")
  })

  test("builds RS256 JWT assertions with the expected claims", () => {
    const jwt = buildJwtAssertion({ client_email: "svc@x", private_key: pem, token_uri: "https://oauth2.googleapis.com/token" }, ["scope-a"], 1_700_000_000_000)
    const [header, payload, signature] = jwt.split(".")
    expect(JSON.parse(atob(header.replace(/-/g, "+").replace(/_/g, "/")))).toEqual({ alg: "RS256", typ: "JWT" })
    const claims = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")))
    expect(claims).toMatchObject({ iss: "svc@x", scope: "scope-a", aud: "https://oauth2.googleapis.com/token", iat: 1_700_000_000, exp: 1_700_003_600 })
    expect(signature.length).toBeGreaterThan(100)
  })

  test("token provider rejects missing credentials", async () => {
    const provider = new TokenProvider({})
    await expect(provider.getToken()).rejects.toThrow(/service account/)
  })
})
