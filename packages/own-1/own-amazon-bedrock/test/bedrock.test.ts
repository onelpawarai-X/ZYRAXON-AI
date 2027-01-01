// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test"
import { encodeAwsEventStreamMessage } from "@zyraxon-ai/own-provider-utils"
import { createAmazonBedrock, credentialsFromEnv, signRequest } from "../src/index.ts"

const seen: Array<{ path: string; headers: Record<string, string>; body: Record<string, unknown> }> = []

function event(type: string, payload: unknown): Uint8Array {
  return encodeAwsEventStreamMessage({
    headers: { ":event-type": { type: "string", value: type }, ":content-type": { type: "string", value: "application/json" } },
    payload: new TextEncoder().encode(JSON.stringify(payload)),
  })
}

const streamFrames = [
  event("messageStart", { role: "assistant" }),
  event("contentBlockStart", { contentBlockIndex: 0, start: { toolUse: { toolUseId: "toolu_1", name: "lookup" } } }),
  event("contentBlockDelta", { contentBlockIndex: 0, delta: { toolUse: { input: '{"q":' } } }),
  event("contentBlockDelta", { contentBlockIndex: 0, delta: { toolUse: { input: '"bun"}' } } }),
  event("contentBlockDelta", { contentBlockIndex: 1, delta: { text: "Hello" } }),
  event("contentBlockDelta", { contentBlockIndex: 1, delta: { text: " bedrock" } }),
  event("contentBlockStop", { contentBlockIndex: 1 }),
  event("messageStop", { stopReason: "tool_use" }),
  event("metadata", { usage: { inputTokens: 9, outputTokens: 4, totalTokens: 13, cacheReadInputTokens: 2 } }),
]

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const url = new URL(request.url)
    const body = request.method === "POST" ? JSON.parse(await request.text()) : {}
    seen.push({ path: url.pathname, headers: Object.fromEntries(request.headers), body })
    if (url.pathname.endsWith("/converse")) {
      return Response.json({
        output: {
          message: {
            role: "assistant",
            content: [
              { text: "Sunny." },
              { reasoningContent: { reasoningText: { text: "checking", signature: "sig-1" } } },
              { toolUse: { toolUseId: "toolu_1", name: "lookup", input: { q: "bun" } } },
            ],
          },
        },
        stopReason: "tool_use",
        usage: { inputTokens: 30, outputTokens: 12, totalTokens: 42, cacheReadInputTokens: 5 },
      })
    }
    if (url.pathname.endsWith("/converse-stream")) {
      const merged = new Uint8Array(streamFrames.reduce((sum, frame) => sum + frame.length, 0))
      let offset = 0
      for (const frame of streamFrames) {
        merged.set(frame, offset)
        offset += frame.length
      }
      return new Response(merged, { headers: { "content-type": "application/vnd.amazon.eventstream" } })
    }
    return new Response("nope", { status: 404 })
  },
})

const bedrock = createAmazonBedrock({
  region: "eu-central-1",
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "secret",
  baseURL: `http://localhost:${server.port}`,
})
afterAll(() => server.stop(true))

const prompt = [
  { role: "system" as const, content: "be brief" },
  { role: "user" as const, content: [{ type: "text" as const, text: "weather?" }] },
]

describe("amazon bedrock", () => {
  test("signs requests with SigV4 and parses Converse responses", async () => {
    const result = await bedrock.languageModel("anthropic.claude-sonnet-4-5-20250929-v1:0").doGenerate({
      prompt,
      maxOutputTokens: 128,
      temperature: 0.2,
      tools: [{ type: "function", name: "lookup", inputSchema: { type: "object", properties: { q: { type: "string" } } } }],
    })
    expect(result.content.find((part) => part.type === "text")).toMatchObject({ text: "Sunny." })
    expect(result.content.find((part) => part.type === "reasoning")).toMatchObject({ text: "checking", signature: "sig-1" })
    expect(result.content.find((part) => part.type === "tool-call")).toMatchObject({ toolName: "lookup", input: { q: "bun" } })
    expect(result.finishReason.unified).toBe("tool-calls")
    expect(result.usage).toMatchObject({ inputTokens: 30, outputTokens: 12, totalTokens: 42, cachedInputTokens: 5 })

    const last = seen[seen.length - 1]
    expect(last.path).toBe("/model/anthropic.claude-sonnet-4-5-20250929-v1:0/converse")
    expect(last.headers["authorization"]).toStartWith("AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/")
    expect(last.headers["authorization"]).toContain("/eu-central-1/bedrock/aws4_request")
    expect(last.headers["x-amz-date"]).toMatch(/^\d{8}T\d{6}Z$/)
    expect(last.body.system).toEqual([{ text: "be brief" }])
    expect(last.body.inferenceConfig).toEqual({ maxTokens: 128, temperature: 0.2 })
    expect((last.body.toolConfig as { tools: Array<{ toolSpec: { name: string } }> }).tools[0].toolSpec.name).toBe("lookup")
  })

  test("streams ConverseStream event-stream frames", async () => {
    const { stream } = await bedrock.languageModel("amazon.nova-pro-v1:0").doStream({ prompt })
    const parts: Array<{ type: string; delta?: string; usage?: unknown }> = []
    for await (const part of stream as unknown as AsyncIterable<{ type: string; delta?: string; usage?: unknown }>) parts.push(part)
    expect(parts.filter((part) => part.type === "text-delta").map((part) => part.delta).join("")).toBe("Hello bedrock")
    expect(parts.find((part) => part.type === "tool-call")).toMatchObject({ toolName: "lookup", input: { q: "bun" } })
    expect(parts.find((part) => part.type === "finish")).toMatchObject({ finishReason: { unified: "tool-calls" }, usage: { inputTokens: 9, outputTokens: 4, cachedInputTokens: 2 } })
  })

  test("SigV4 signing is deterministic and body-sensitive", () => {
    const base = {
      method: "POST",
      url: "https://bedrock-runtime.us-east-1.amazonaws.com/model/x/converse",
      headers: { "content-type": "application/json" },
      body: '{"a":1}',
      region: "us-east-1",
      credentials: { accessKeyId: "AKID", secretAccessKey: "SECRET" },
      now: new Date("2026-01-02T03:04:05Z"),
    }
    const first = signRequest(base)
    const second = signRequest(base)
    expect(first.authorization).toBe(second.authorization)
    const changed = signRequest({ ...base, body: '{"a":2}' })
    expect(changed.authorization).not.toBe(first.authorization)
    expect(first.authorization).toContain("SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date")
    expect(first["x-amz-content-sha256"]).toHaveLength(64)
    expect(credentialsFromEnv({ AWS_ACCESS_KEY_ID: "a", AWS_SECRET_ACCESS_KEY: "b", AWS_SESSION_TOKEN: "c" })).toEqual({ accessKeyId: "a", secretAccessKey: "b", sessionToken: "c" })
    expect(credentialsFromEnv({})).toBeUndefined()
  })
})
