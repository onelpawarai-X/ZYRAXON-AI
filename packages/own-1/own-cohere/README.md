# @zyraxon-ai/own-cohere

> Replaces `@ai-sdk/cohere` in the ZYRAXON own-stack. Cohere v2 provider: chat, embeddings, rerank and model listing.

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
- `/v2/chat` with streaming events, tool calls and citation sources
- `/v2/embed` embeddings with billed-unit token accounting
- `/v2/rerank` exposed as `provider.rerank()`
- `/v1/models` live listing merged with the static catalogue

## Environment

- `COHERE_API_KEY`

## Usage

```ts
import { cohere } from "@zyraxon-ai/own-cohere"

const answer = await cohere.languageModel("command-a-03-2025").doGenerate({ prompt })
const ranked = await cohere.rerank({ query: "bun runtime", documents: ["deno", "bun"] })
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
