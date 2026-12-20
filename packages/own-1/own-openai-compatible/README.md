# @zyraxon-ai/own-openai-compatible

> Replaces `@ai-sdk/openai-compatible` in the ZYRAXON own-stack. Reusable OpenAI Chat Completions / Embeddings runtime. Every OpenAI-style provider in this group is a thin configuration of it.

Zero runtime dependencies: Bun/Node built-ins and `@zyraxon-ai/*` packages only.

## Features

- Unified `LanguageModel` / `EmbeddingModel` interface from `@zyraxon-ai/own-provider`
- Streaming with typed `LanguageModelStreamPart` events (text, reasoning, tool input, sources, finish)
- Tool calling: declarations, choice modes, parallel calls and incremental argument deltas
- Retries with exponential backoff + jitter, per-request timeouts and abort signals
- Rate-limit handling (429 / provider codes) honouring `retry-after`
- Optional response caching, single-flight de-duplication and metrics hooks
- Multi-key rotation (`KeyPool`) and structured errors (`APICallError`, `RateLimitError`, ...)
- Token accounting: normalised usage, cost estimation and estimators
- Chat Completions with streaming, tool calls, reasoning fields and JSON-schema output
- Embeddings with ordered results and token usage
- Live `/models` discovery merged with a static catalogue
- Hooks: `transformRequestBody`, `transformResponse`, `authHeader`, dynamic `chatPath`/`embeddingsPath`, `extraBody`
- Capability flags emit warnings instead of silently dropping unsupported input
- Citation handling (`annotations` + top-level `citations`) for search-augmented providers

## Environment

- None (library only)

## Usage

```ts
import { createOpenAICompatible } from "@zyraxon-ai/own-openai-compatible"

const provider = createOpenAICompatible({
  providerId: "acme",
  baseURL: "https://api.acme.dev/v1",
  apiKey: process.env.ACME_API_KEY,
})
```

## API surface

See `src/index.ts`. Providers expose `languageModel()`, `embeddingModel()` where supported,
`models()` and a `client: HttpClient` for advanced use.

## Reliability

All network calls go through `HttpClient`: retries with exponential backoff and jitter,
timeouts, 429 handling with `retry-after`, multi-key rotation (`apiKey` may be an array or a
function), optional response caching, single-flight de-duplication and metrics hooks.

## Tests

```bash
bun test        # real HTTP round-trips against a local Bun.serve fixture
bun typecheck   # tsc --noEmit
```
