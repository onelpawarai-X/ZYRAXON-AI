// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  AdaptiveRateLimiter,
  AwsEventStreamDecoder,
  LRUCache,
  KeyPool,
  SSEParser,
  Semaphore,
  SingleFlight,
  SlidingWindowRateLimiter,
  TokenBucketRateLimiter,
  TokenAccountant,
  ToolCallAccumulator,
  UsageAccumulator,
  base64Decode,
  base64Encode,
  buildMultipartBody,
  collectAsync,
  crc32,
  createAsyncQueue,
  encodeAwsEventStreamMessage,
  estimateCost,
  estimateTokens,
  extractJson,
  formatSSE,
  hashString,
  mergeHeaders,
  parseDataUrl,
  parsePartialJson,
  parseRateLimitHeaders,
  parseSSEString,
  parseSSEStream,
  repairJson,
  s,
  sseJsonStream,
  sseStreamFrom,
  stableStringify,
  toGoogleSchema,
  toStrictSchema,
  toolResultToText,
  validateSchema,
  cosineSimilarity,
  embedMany,
} from "../src/index.ts"
import type { EmbeddingModel } from "@zyraxon-ai/own-provider"

describe("json helpers", () => {
  test("repairs partial JSON while streaming tool arguments", () => {
    expect(parsePartialJson('{"city":"Par').value).toEqual({ city: "Par" })
    expect(parsePartialJson('{"city":"Paris","tags":["a",').value).toEqual({ city: "Paris", tags: ["a"] })
    expect(parsePartialJson('{"a":1}').isComplete).toBe(true)
    expect(parsePartialJson('{"a":').value).toEqual({ a: null })
    expect(repairJson("[1,2")).toBe("[1,2]")
    expect(repairJson("}nope")).toBeUndefined()
  })

  test("extracts JSON from prose and fences", () => {
    expect(extractJson('Here you go: {"a":{"b":1}} thanks')).toBe('{"a":{"b":1}}')
    expect(extractJson('```json\n{"x":1}\n```')).toBe('{"x":1}')
  })

  test("stable stringify is key-order independent", () => {
    expect(stableStringify({ b: 1, a: 2 })).toBe(stableStringify({ a: 2, b: 1 }))
    expect(hashString("abc")).toBe(hashString("abc"))
    expect(hashString("abc")).not.toBe(hashString("abd"))
  })
})

describe("sse", () => {
  test("parses multi-line data, comments and CRLF", () => {
    const messages = parseSSEString(": keep-alive\r\nevent: delta\r\ndata: {\"a\":1}\r\ndata: {\"b\":2}\r\n\r\ndata: [DONE]\n\n")
    expect(messages.length).toBe(2)
    expect(messages[0].event).toBe("delta")
    expect(messages[0].data).toBe('{"a":1}\n{"b":2}')
    expect(messages[0].comments).toEqual(["keep-alive"])
    expect(messages[1].data).toBe("[DONE]")
  })

  test("streams JSON events and skips [DONE]", async () => {
    const stream = sseStreamFrom([
      { event: "message", data: { delta: "a" } },
      { data: { delta: "b" } },
      { data: "[DONE]" },
    ])
    const events = await collectAsync(sseJsonStream<{ delta: string }>(stream))
    expect(events.map((event) => event.data.delta)).toEqual(["a", "b"])
  })

  test("handles chunks split mid-frame", async () => {
    const encoder = new TextEncoder()
    const frame = formatSSE({ data: { value: 42 } })
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < frame.length; i += 3) controller.enqueue(encoder.encode(frame.slice(i, i + 3)))
        controller.close()
      },
    })
    const messages = await collectAsync(parseSSEStream(stream))
    expect(messages.length).toBe(1)
    expect(JSON.parse(messages[0].data)).toEqual({ value: 42 })
  })

  test("incremental parser keeps state across pushes", () => {
    const parser = new SSEParser()
    expect(parser.push("data: {\"a\":")).toEqual([])
    expect(parser.push("1}\n\n").length).toBe(1)
  })
})

describe("schema", () => {
  const toolSchema = s.object(
    {
      city: s.string({ minLength: 2 }),
      unit: s.enum(["c", "f"]),
      days: s.array(s.integer({ minimum: 1, maximum: 14 }), { maxItems: 3 }),
    },
    { required: ["city"] },
  )

  test("validates nested objects, enums and bounds", () => {
    expect(validateSchema({ city: "Paris", unit: "c", days: [1, 2] }, toolSchema).valid).toBe(true)
    const bad = validateSchema({ city: "P", unit: "x", days: [0, 20] }, toolSchema)
    expect(bad.valid).toBe(false)
    expect(bad.errors.join(" ")).toContain("shorter than 2")
    expect(bad.errors.join(" ")).toContain("expected one of")
    expect(bad.errors.join(" ")).toContain("must be >= 1")
  })

  test("supports $ref and anyOf", () => {
    const root: import("@zyraxon-ai/own-provider").JSONSchema = {
      $defs: { point: { type: "object", properties: { x: { type: "number" } }, required: ["x"] } },
      anyOf: [{ $ref: "#/$defs/point" }, { type: "string" }],
    }
    expect(validateSchema({ x: 1 }, root).valid).toBe(true)
    expect(validateSchema("hi", root).valid).toBe(true)
    expect(validateSchema({ y: 1 }, root).valid).toBe(false)
  })

  test("strict and google schema conversions", () => {
    const strict = toStrictSchema(toolSchema)
    expect(strict.additionalProperties).toBe(false)
    expect(strict.required).toEqual(["city", "unit", "days"])
    const google = toGoogleSchema({ type: ["string", "null"], pattern: "^a$", additionalProperties: false, enum: ["a", "b"] })
    expect(google).toEqual({ type: "string", nullable: true, enum: ["a", "b"] })
  })
})

describe("tool calls", () => {
  test("accumulates streamed fragments across providers", () => {
    const acc = new ToolCallAccumulator()
    acc.add({ index: 0, id: "call_1", name: "search", argumentsDelta: '{"q":' })
    acc.add({ index: 0, argumentsDelta: '"bun"' })
    acc.add({ index: 0, argumentsDelta: "}" })
    acc.add({ index: 1, id: "call_2", name: "ping", argumentsDelta: "{}" })
    expect(acc.size).toBe(2)
    const calls = acc.finish()
    expect(calls[0]).toEqual({ type: "tool-call", toolCallId: "call_1", toolName: "search", input: { q: "bun" } })
    expect(calls[1].toolName).toBe("ping")
  })

  test("flattens tool results to text", () => {
    expect(toolResultToText({ type: "text", value: "ok" })).toBe("ok")
    expect(toolResultToText({ type: "json", value: { a: 1 } })).toBe('{"a":1}')
    expect(toolResultToText({ type: "error-text", value: "boom" })).toBe("boom")
  })
})

describe("event stream codec", () => {
  test("round-trips messages with headers and CRC", () => {
    const payload = new TextEncoder().encode(JSON.stringify({ hello: "world" }))
    const encoded = encodeAwsEventStreamMessage({
      headers: { ":event-type": { type: "string", value: "chunk" }, ":content-type": { type: "string", value: "application/json" }, flag: { type: "bool", value: true }, count: { type: "integer", value: 7 } },
      payload,
    })
    const decoder = new AwsEventStreamDecoder()
    const messages = decoder.push(encoded)
    expect(messages.length).toBe(1)
    expect(messages[0].headers[":event-type"]).toEqual({ type: "string", value: "chunk" })
    expect(messages[0].headers.count).toEqual({ type: "integer", value: 7 })
    expect(new TextDecoder().decode(messages[0].payload)).toBe('{"hello":"world"}')
    expect(decoder.pending).toBe(0)
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926)
  })

  test("buffers partial frames and detects corruption", () => {
    const encoded = encodeAwsEventStreamMessage({ headers: {}, payload: new TextEncoder().encode("a") })
    const decoder = new AwsEventStreamDecoder()
    expect(decoder.push(encoded.subarray(0, 8))).toEqual([])
    expect(decoder.push(encoded.subarray(8)).length).toBe(1)
    const corrupted = encoded.slice()
    corrupted[corrupted.length - 1] ^= 0xff
    expect(() => new AwsEventStreamDecoder().push(corrupted)).toThrow(/CRC/)
  })
})

describe("cache, keys and limits", () => {
  test("LRU evicts and expires entries", () => {
    let now = 0
    const cache = new LRUCache<number>({ maxSize: 2, defaultTtlMs: 100, now: () => now })
    cache.set("a", 1)
    cache.set("b", 2)
    cache.get("a")
    cache.set("c", 3)
    expect(cache.get("b")).toBeUndefined()
    expect(cache.get("a")).toBe(1)
    now = 500
    expect(cache.get("c")).toBeUndefined()
    expect(cache.hitRate).toBeGreaterThan(0)
  })

  test("key pool rotates, cools down and disables", () => {
    let now = 0
    const pool = new KeyPool(["k1", "k2"], { now: () => now, baseCooldownMs: 100 })
    const first = pool.next()
    const second = pool.next()
    expect(first.key).not.toBe(second.key)
    pool.recordFailure(first, { rateLimited: true })
    now = 50
    expect(pool.next().key).toBe("k2")
    now = 200
    expect(pool.stats().length).toBe(2)
    pool.recordFailure(second, { unauthorized: true })
    expect(pool.stats().find((state) => state.keyPreview.startsWith("k2"))?.disabled).toBe(true)
  })

  test("single flight dedupes concurrent work", async () => {
    const flight = new SingleFlight<number>()
    let calls = 0
    const run = () => flight.run("k", async () => {
      calls++
      await Bun.sleep(5)
      return 42
    })
    const [a, b] = await Promise.all([run(), run()])
    expect(a).toBe(42)
    expect(b).toBe(42)
    expect(calls).toBe(1)
  })

  test("token bucket, sliding window and semaphore bound concurrency", async () => {
    const bucket = new TokenBucketRateLimiter({ capacity: 2, refillIntervalMs: 10 })
    expect(bucket.tryAcquire()).toBe(true)
    expect(bucket.tryAcquire()).toBe(true)
    expect(bucket.tryAcquire()).toBe(false)
    const window = new SlidingWindowRateLimiter({ limit: 1, windowMs: 50 })
    expect(window.tryAcquire()).toBe(true)
    expect(window.tryAcquire()).toBe(false)
    const semaphore = new Semaphore(2)
    let active = 0
    let peak = 0
    await Promise.all(
      Array.from({ length: 6 }, () =>
        semaphore.run(async () => {
          active++
          peak = Math.max(peak, active)
          await Bun.sleep(2)
          active--
        }),
      ),
    )
    expect(peak).toBe(2)
    const adaptive = new AdaptiveRateLimiter({ now: () => 0 })
    adaptive.onRateLimited(100)
    expect(adaptive.pausedForMs).toBeGreaterThan(0)
  })

  test("parses rate-limit headers from several providers", () => {
    const parsed = parseRateLimitHeaders({
      "retry-after": "2",
      "anthropic-ratelimit-requests-limit": "50",
      "anthropic-ratelimit-requests-remaining": "3",
      "anthropic-ratelimit-requests-reset": "1s",
    })
    expect(parsed.retryAfterMs).toBe(2000)
    expect(parsed.limit).toBe(50)
    expect(parsed.remaining).toBe(3)
    expect(parsed.resetAt).toBeInstanceOf(Date)
    expect(mergeHeaders({ a: "1" }, { A: "2" }, { a: "" })).toEqual({})
  })
})

describe("tokens and usage", () => {
  test("estimates tokens and costs", () => {
    expect(estimateTokens("hello world")).toBeGreaterThan(0)
    expect(estimateTokens("")).toBe(0)
    const cost = estimateCost({ inputTokens: 1_000_000, outputTokens: 1_000_000 }, { inputPerMillion: 3, outputPerMillion: 15 })
    expect(cost).toBe(18)
    const accountant = new TokenAccountant()
    accountant.record({ provider: "anthropic", modelId: "claude-sonnet-4-5", usage: { inputTokens: 1000, outputTokens: 500 } })
    accountant.record({ provider: "anthropic", modelId: "claude-sonnet-4-5", usage: { inputTokens: 1000, outputTokens: 500 } })
    const totals = accountant.totals()
    expect(totals.requests).toBe(2)
    expect(totals.inputTokens).toBe(2000)
    expect(totals.costUsd).toBeGreaterThan(0)
    expect(Object.keys(accountant.byModel())).toEqual(["anthropic:claude-sonnet-4-5"])
  })

  test("merges streamed usage fragments", () => {
    const acc = new UsageAccumulator()
    acc.add({ inputTokens: 10 })
    acc.add({ outputTokens: 5 })
    expect(acc.snapshot()).toEqual({ inputTokens: 10, outputTokens: 5, totalTokens: 15 })
  })
})

describe("multipart and queues", () => {
  test("builds multipart bodies with fields and files", async () => {
    const { body, contentType, boundary } = await buildMultipartBody({
      fields: { model: "whisper-1", temperature: 0 },
      files: [{ field: "file", data: new Uint8Array([1, 2, 3]), filename: "a.wav", contentType: "audio/wav" }],
      boundary: "xyz",
    })
    const text = new TextDecoder().decode(body)
    expect(contentType).toBe("multipart/form-data; boundary=xyz")
    expect(text).toContain('name="model"')
    expect(text).toContain('filename="a.wav"')
    expect(text.endsWith(`--${boundary}--\r\n`)).toBe(true)
    expect(base64Decode(base64Encode(new Uint8Array([9, 8, 7])))).toEqual(new Uint8Array([9, 8, 7]))
    expect(parseDataUrl("data:text/plain;base64,aGk=")?.bytes).toEqual(new TextEncoder().encode("hi"))
  })

  test("async queue yields pushed values and propagates failures", async () => {
    const queue = createAsyncQueue<number>()
    queue.push(1)
    queue.push(2)
    queue.close()
    const values = await collectAsync(queue)
    expect(values).toEqual([1, 2])

    const failing = createAsyncQueue<number>()
    const consumer = collectAsync(failing)
    failing.fail(new Error("boom"))
    await expect(consumer).rejects.toThrow("boom")
  })

  test("computes cosine similarity", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1)
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0)
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0)
  })

  test("embeds many values with batching", async () => {
    const calls: number[] = []
    const model: EmbeddingModel = {
      specificationVersion: "own-v1",
      provider: "test",
      modelId: "embed",
      maxEmbeddingsPerCall: 2,
      async doEmbed({ values }: { values: string[] }) {
        calls.push(values.length)
        return {
          embeddings: values.map((_, index) => [index, values.length]),
          usage: { tokens: values.length },
          response: {},
          warnings: [],
        }
      },
    }
    const result = await embedMany({ model, values: ["a", "b", "c", "d", "e"] })
    expect(result.embeddings.length).toBe(5)
    expect(calls.sort()).toEqual([1, 2, 2])
    expect(result.usage.inputTokens).toBe(5)
  })
})
