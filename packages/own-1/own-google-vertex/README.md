# @zyraxon-ai/own-google-vertex

> Replaces `@ai-sdk/google-vertex` in the ZYRAXON own-stack. Google Vertex AI provider with service-account OAuth2, regional endpoints and publisher model paths.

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
- Service-account JWT signing with `node:crypto` and cached access tokens
- ADC file loading, metadata-server fallback and express-mode API keys
- `projects/{project}/locations/{location}/publishers/google/models/{model}:generateContent` routing
- Reuses Gemini payload conversion from `@zyraxon-ai/own-google`

## Environment

- `GOOGLE_VERTEX_PROJECT`
- `GOOGLE_VERTEX_LOCATION`
- `GOOGLE_APPLICATION_CREDENTIALS`

## Usage

```ts
import { createGoogleVertex } from "@zyraxon-ai/own-google-vertex"

const vertex = createGoogleVertex({ project: "my-proj", location: "europe-west4" })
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
