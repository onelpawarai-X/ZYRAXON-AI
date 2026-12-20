# @zyraxon-ai/own-openai

Replaces `openai`. OpenAI and OpenAI-compatible API client plus a `LanguageModelV3` provider for
`@zyraxon-ai/own-ai`.

## Features

- `chat.completions.create` / `chat.completions.stream` with SSE parsing and usage accounting.
- `responses.create`, `embeddings.create`, `images.generate`, `moderations.create`, `models.list`.
- Retries with exponential backoff and `retry-after`, typed `OpenAIError` (status, code, type, request id, retryability).
- Message/tool mapping helpers (`toOpenAIMessages`, `toOpenAITools`, `toOpenAIToolChoice`, `toOpenAIResponseFormat`).
- `ToolCallAccumulator` for streamed tool arguments, `parseToolArguments` for partial JSON.
- `createOpenAI()` provider with chat and embedding models implementing `LanguageModelV3`/`EmbeddingModelV3`.

## Usage

```ts
import { createOpenAI } from "@zyraxon-ai/own-openai"
import { generateText } from "@zyraxon-ai/own-ai"

const openai = createOpenAI({ apiKey: process.env.OPENAI_API_KEY })

const result = await generateText({
  model: openai.chat("gpt-4o-mini"),
  prompt: "Summarise the release notes",
})

for await (const chunk of openai.client.chat.completions.stream({
  model: "gpt-4o-mini",
  messages: [{ role: "user", content: "hi" }],
})) {
  process.stdout.write(chunk.choices[0]?.delta?.content ?? "")
}
```

## API

| Export | Purpose |
|---|---|
| `OpenAIClient`, `createOpenAIClient`, `OpenAIError` | HTTP client |
| `createOpenAI`, `OpenAILanguageModel`, `OpenAIEmbeddingModel` | Provider |
| `toOpenAIMessages`, `toOpenAITools`, `toOpenAIToolChoice`, `toOpenAIResponseFormat` | Request mapping |
| `mapUsage`, `mapFinishReason`, `ToolCallAccumulator`, `parseToolArguments` | Response helpers |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Tests run against real local HTTP servers covering streaming, retries, error mapping, provider generation and embeddings.
