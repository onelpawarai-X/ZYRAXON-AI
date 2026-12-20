# @zyraxon-ai/own-perplexity

> Replaces `@ai-sdk/perplexity` in the ZYRAXON own-stack. Perplexity Sonar provider with citations and search controls.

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
- Citations to source parts plus `extractCitations()`
- Recency / domain filters and image/related-question toggles
- Graceful JSON-mode downgrade

## Environment

- `PERPLEXITY_API_KEY`

## Usage

```ts
import { perplexity, extractCitations } from "@zyraxon-ai/own-perplexity"
const result = await perplexity.languageModel("sonar-pro").doGenerate({ prompt })
const urls = extractCitations(result)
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
