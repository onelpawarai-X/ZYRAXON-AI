# @zyraxon-ai/own-provider-utils

> Replaces `@ai-sdk/provider-utils` in the ZYRAXON own-stack. Runtime toolkit: HTTP client, SSE and AWS event-stream decoding, schema validation, caching, rate limiting, token accounting and tool-call accumulation.

Zero runtime dependencies: Bun/Node built-ins and `@zyraxon-ai/*` packages only.

## Features

- `HttpClient`: auth headers, retries with backoff + jitter, timeouts, 429/5xx handling, `retry-after`, response cache, single-flight, metrics, request-signing hook, binary bodies
- `SSEParser`, `parseSSEStream`, `sseJsonStream`, `formatSSE`
- AWS event-stream codec (`decodeAwsEventStream`, `encodeAwsEventStreamMessage`) with CRC32
- JSON helpers (`parseJson`, `parsePartialJson`) and schema validation (`validateSchema`, `toStrictSchema`, `toGoogleSchema`)
- `LRUCache`, `ResponseCache`, `SingleFlight`, `KeyPool`, `Semaphore`, sliding-window / token-bucket / adaptive limiters
- Token accounting (`estimateTokens`, `UsageAccumulator`, `TokenAccountant`, `DEFAULT_PRICING`)
- `ToolCallAccumulator` for streamed tool arguments
- Structured logging and metrics sinks (`InMemoryMetrics`)

## Environment

- None (library only)

## Usage

```ts
import { HttpClient } from "@zyraxon-ai/own-provider-utils"

const http = new HttpClient({
  provider: "acme",
  baseURL: "https://api.acme.dev/v1",
  apiKey: process.env.ACME_API_KEY,
  retries: { maxRetries: 3 },
  timeoutMs: 60_000,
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
