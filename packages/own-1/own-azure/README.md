# @zyraxon-ai/own-azure

> Replaces `@ai-sdk/azure` in the ZYRAXON own-stack. Azure OpenAI provider with deployment routing, api-version query params and Entra ID auth.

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
- Deployment URLs (`/openai/deployments/{deployment}/chat/completions`)
- `api-version` query parameter (default `2024-10-21`)
- `api-key` header auth or Entra ID bearer tokens via `tokenProvider`

## Environment

- `AZURE_OPENAI_API_KEY`
- `AZURE_RESOURCE_NAME`
- `AZURE_OPENAI_API_VERSION`

## Usage

```ts
import { createAzure } from "@zyraxon-ai/own-azure"

const azure = createAzure({ resourceName: "my-resource" })
const result = await azure.languageModel("my-deployment").doGenerate({ prompt })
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
