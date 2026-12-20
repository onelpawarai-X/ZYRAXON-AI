# @zyraxon-ai/own-gateway

> Replaces `@ai-sdk/gateway` in the ZYRAXON own-stack. ZYRAXON AI Gateway provider: unified provider/model access with routing, credits and OIDC auth.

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
- Provider routing (`order`, `only`, `sort`, `zeroDataRetention`)
- `getCredits()`
- OIDC auth and team headers
- Gateway model catalogue

## Environment

- `AI_GATEWAY_API_KEY`
- `VERCEL_OIDC_TOKEN`

## Usage

```ts
import { createGateway } from "@zyraxon-ai/own-gateway"
const gateway = createGateway({ routing: { order: ["anthropic", "openai"], sort: "price" } })
const result = await gateway.languageModel("anthropic/claude-sonnet-4-5").doGenerate({ prompt })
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
