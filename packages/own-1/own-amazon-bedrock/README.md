# @zyraxon-ai/own-amazon-bedrock

> Replaces `@ai-sdk/amazon-bedrock` in the ZYRAXON own-stack. Amazon Bedrock Converse / ConverseStream provider with hand-written SigV4 signing and event-stream decoding.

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
- AWS SigV4 request signing using `node:crypto` (canonical request, scope, signing key)
- Converse mapping: system, images, PDFs, toolUse, toolResult, reasoningContent
- ConverseStream decoded from the AWS event-stream binary protocol (CRC32 validated)
- Usage + cache-token accounting (`cacheReadInputTokens`, `cacheWriteInputTokens`)
- Credentials from options, provider function or AWS environment variables

## Environment

- `AWS_REGION`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `AWS_SESSION_TOKEN`

## Usage

```ts
import { createAmazonBedrock } from "@zyraxon-ai/own-amazon-bedrock"

const bedrock = createAmazonBedrock({ region: "us-east-1" })
const result = await bedrock.languageModel("amazon.nova-pro-v1:0").doGenerate({ prompt })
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
