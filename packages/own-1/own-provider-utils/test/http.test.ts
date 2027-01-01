// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { APICallError, RateLimitError, TimeoutError } from "@zyraxon-ai/own-provider"
import { HttpClient, InMemoryMetrics, KeyPool, LRUCache, ResponseCache, createHttpClient } from "../src/index.ts"

interface Recorded {
  url: string
  method: string
  headers: Record<string, string>
  body: string
}

const requests: Recorded[] = []
let server: ReturnType<typeof Bun.serve>
let flakyAttempts = 0

server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = request.method === "GET" || request.method === "HEAD" ? "" : await request.text()
    requests.push({ url: request.url, method: request.method, headers: Object.fromEntries(request.headers), body })

    if (url.pathname === "/v1/ok") {
      return Response.json({ ok: true, echo: body ? JSON.parse(body) : null, seen: requests.length })
    }
    if (url.pathname === "/v1/flaky") {
      flakyAttempts++
      if (flakyAttempts < 3) return new Response('{"error":{"message":"overloaded"}}', { status: 503 })
      return Response.json({ attempts: flakyAttempts })
    }
    if (url.pathname === "/v1/ratelimited") {
      return new Response('{"error":{"message":"slow down","type":"rate_limit"}}', {
        status: 429,
        headers: { "retry-after": "0", "x-ratelimit-limit-requests": "100", "x-ratelimit-remaining-requests": "0" },
      })
    }
    if (url.pathname === "/v1/unauthorized") return new Response('{"error":{"message":"bad key"}}', { status: 401 })
    if (url.pathname === "/v1/context") return new Response('{"error":{"message":"prompt is too long: maximum context length exceeded"}}', { status: 400 })
    if (url.pathname === "/v1/slow") {
      await Bun.sleep(250)
      return Response.json({ ok: true })
    }
    if (url.pathname === "/v1/cached") return Response.json({ served: requests.filter((r) => r.url.includes("/v1/cached")).length })
    if (url.pathname === "/v1/keyed") {
      const auth = request.headers.get("authorization") ?? ""
      if (auth.includes("bad-key")) return new Response('{"error":{"message":"invalid key"}}', { status: 401 })
      return Response.json({ auth })
    }
    if (url.pathname === "/v1/stream") {
      const encoder = new TextEncoder()
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode("data: {\"delta\":\"he\"}\n\n"))
          controller.enqueue(encoder.encode("data: {\"delta\":\"llo\"}\n\n"))
          controller.enqueue(encoder.encode("data: [DONE]\n\n"))
          controller.close()
        },
      })
      return new Response(stream, { headers: { "content-type": "text/event-stream" } })
    }
    return new Response("not found", { status: 404 })
  },
})

const baseURL = `http://localhost:${server.port}`

afterAll(() => {
  server.stop(true)
})

function client(overrides: Partial<ConstructorParameters<typeof HttpClient>[0]> = {}) {
  return createHttpClient({
    provider: "test",
    baseURL,
    apiKey: "secret-key",
    retries: { maxRetries: 3, initialDelayMs: 1, maxDelayMs: 20, jitter: false, random: () => 0.5 },
    ...overrides,
  })
}

describe("HttpClient", () => {
  test("sends auth, content-type and parses JSON", async () => {
    const http = client()
    const { data, response } = await http.postJson<{ ok: boolean; echo: { hello: string }; seen: number }>("/v1/ok", { hello: "world" })
    expect(data.ok).toBe(true)
    expect(data.echo).toEqual({ hello: "world" })
    expect(response.status).toBe(200)
    const last = requests[requests.length - 1]
    expect(last.headers["authorization"]).toBe("Bearer secret-key")
    expect(last.headers["content-type"]).toBe("application/json")
    expect(last.headers["user-agent"]).toContain("zyraxon-own/test")
    expect(response.requestId.startsWith("test-")).toBe(true)
  })

  test("retries 503 with backoff and eventually succeeds", async () => {
    flakyAttempts = 0
    const http = client()
    const { data, response } = await http.requestJson<{ attempts: number }>("/v1/flaky")
    expect(data.attempts).toBe(3)
    expect(response.attempts).toBe(3)
  })

  test("maps 429 to RateLimitError with retry hints", async () => {
    const http = client({ retries: { maxRetries: 0 } })
    const error = await http.request("/v1/ratelimited").catch((e) => e)
    expect(error).toBeInstanceOf(RateLimitError)
    expect(error.statusCode).toBe(429)
    expect(error.limit).toBe(100)
    expect(error.remaining).toBe(0)
    expect(error.retryAfterSeconds).toBe(0)
  })

  test("maps auth and context-length failures to structured errors", async () => {
    const http = client({ retries: { maxRetries: 0 } })
    const authError = await http.request("/v1/unauthorized").catch((e) => e)
    expect(authError.name).toBe("AuthenticationError")
    expect(authError.isRetryable).toBe(false)
    const contextError = await http.request("/v1/context").catch((e) => e)
    expect(contextError.name).toBe("ContextLengthError")
    expect(contextError.message).toContain("maximum context length")
    expect(APICallError.isInstance(contextError)).toBe(true)
  })

  test("aborts on timeout with TimeoutError", async () => {
    const http = client({ timeoutMs: 50, retries: { maxRetries: 0 } })
    const error = await http.request("/v1/slow").catch((e) => e)
    expect(error).toBeInstanceOf(TimeoutError)
    expect(error.timeoutMs).toBe(50)
  })

  test("caches GET responses and reports cache hits", async () => {
    const metrics = new InMemoryMetrics()
    const cache = new ResponseCache({ ttlMs: 5_000 })
    const http = client({ cache, metrics })
    const first = await http.requestJson<{ served: number }>("/v1/cached")
    const second = await http.requestJson<{ served: number }>("/v1/cached")
    expect(second.data.served).toBe(first.data.served)
    expect(second.response.fromCache).toBe(true)
    expect(metrics.counter("cache.hit|test")).toBe(1)
    const bypass = await http.requestJson<{ served: number }>("/v1/cached", { cache: false })
    expect(bypass.data.served).toBe(first.data.served + 1)
  })

  test("rotates API keys after an auth failure", async () => {
    const keyPool = new KeyPool(["bad-key", "good-key"], { strategy: "round-robin" })
    const metrics = new InMemoryMetrics()
    const http = client({ keyPool, metrics, retries: { maxRetries: 2, initialDelayMs: 1, jitter: false } })
    const { data } = await http.requestJson<{ auth: string }>("/v1/keyed")
    expect(data.auth).toBe("Bearer good-key")
    expect(metrics.counter("key.rotate|test")).toBe(1)
  })

  test("streams bodies without buffering", async () => {
    const http = client()
    const response = await http.stream("/v1/stream", {})
    expect(response.body).toBeDefined()
    const text = await new Response(response.body).text()
    expect(text).toContain('"hello"'.replace("hello", "hello") === "" ? "" : '"delta":"he"')
    expect(text).toContain("[DONE]")
  })

  test("emits request metrics with durations", async () => {
    const metrics = new InMemoryMetrics()
    const http = client({ metrics })
    await http.request("/v1/ok")
    const summary = metrics.histogram("request.end|test")
    expect(summary?.count).toBe(1)
    expect(summary?.max).toBeGreaterThanOrEqual(0)
    expect(metrics.counter("request.start|test")).toBe(1)
  })

  test("uses a custom response cache store", async () => {
    const store = new LRUCache<{ status: number; statusText: string; headers: Record<string, string>; body: string; url: string }>({ maxSize: 5, defaultTtlMs: 1000 })
    const cache = new ResponseCache({ store })
    const http = client({ cache })
    await http.request("/v1/cached")
    expect(store.size).toBe(1)
  })
})
