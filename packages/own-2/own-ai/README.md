# @zyraxon-ai/own-ai

Replaces `ai`. Streaming text/tool-call runtime, structured object generation, embeddings,
middleware, provider registry, retries, metrics and response caching.

## Features

- `generateText` / `streamText` with multi-step tool loops (`stopWhen`, `stepCountIs`, `hasToolCall`, `maxTokensExceeded`), usage accumulation and step results.
- `generateObject` / `streamObject` with schema validation, partial JSON streaming (`StreamingJsonParser`) and repair of malformed JSON.
- `embed` / `embedMany` with cosine similarity and batching.
- Tools: `tool()`, `dynamicTool()`, `validateToolSet`, `toLanguageModelTools`, `parseToolInput`, `InvalidToolInputError`.
- Middleware: `wrapLanguageModel`, `defaultSettingsMiddleware`, `extractReasoningMiddleware`, `simulateStreamingMiddleware`.
- Runtime plumbing: `ProviderRegistry`, `customProvider`, `ResponseCache` + `cacheKeyFor`, `AIRuntimeMetrics` (latency, tokens, cost), `estimateCost`, retry helpers, `AbortError`.
- Data streams: `toDataStreamPart`, `encodeDataStreamPart`, `decodeDataStream`, `parseSSE`, `formatSSE`.
- Structured errors: `AISDKError`, `APICallError`, `NoSuchToolError`, `NoObjectGeneratedError`, `UnsupportedFunctionalityError`, `LoadAPIKeyError`.

## Usage

```ts
import { generateText, streamText, tool, stepCountIs } from "@zyraxon-ai/own-ai"
import { createOpenAI } from "@zyraxon-ai/own-openai"

const openai = createOpenAI({ apiKey: process.env.OPENAI_API_KEY })

const result = await generateText({
  model: openai.chat("gpt-4o-mini"),
  prompt: "What is the weather in Paris?",
  tools: {
    weather: tool({
      description: "Current weather",
      inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
      execute: async ({ city }) => ({ city, tempC: 21 }),
    }),
  },
  stopWhen: stepCountIs(3),
})
console.log(result.text, result.usage)

const stream = streamText({ model: openai.chat("gpt-4o-mini"), prompt: "Stream me" })
for await (const part of stream.textStream) process.stdout.write(part)
```

## API

| Area | Exports |
|---|---|
| Generation | `generateText`, `streamText`, `GenerateTextResult`, `StreamTextResult`, `StepResult` |
| Objects | `generateObject`, `streamObject`, `parsePartialJson`, `extractJson`, `repairJson`, `validateSchema` |
| Embeddings | `embed`, `embedMany`, `cosineSimilarity`, `EmbeddingModelV3` |
| Tools | `tool`, `dynamicTool`, `validateToolSet`, `parseToolInput`, `ToolSet`, `ToolChoice` |
| Middleware | `wrapLanguageModel`, `defaultSettingsMiddleware`, `extractReasoningMiddleware`, `simulateStreamingMiddleware` |
| Runtime | `ProviderRegistry`, `customProvider`, `ResponseCache`, `AIRuntimeMetrics`, `estimateCost`, `withCost` |
| Streaming | `parseSSE`, `formatSSE`, `toDataStreamPart`, `encodeDataStreamPart`, `decodeDataStream` |
| Types | `LanguageModelV3`, `ProviderV3`, `ModelMessage`, `Usage`, `FinishReason`, `JSONSchema` |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

31 tests drive real streaming models, tool loops, middleware, caching and object generation end to end.
