# @zyraxon-ai/own-anthropic

> Replaces `@ai-sdk/anthropic` in the ZYRAXON own-stack. Anthropic Messages API provider with thinking blocks, signatures, prompt caching and exact token counting.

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
- Messages API with system blocks, images, PDF documents and tool use
- Extended thinking: `thinkingBudgetTokens`, signature round-trip, redacted thinking
- Prompt caching via `cacheControl` (ephemeral markers on system prompt and tools)
- `countTokens()` via `/messages/count_tokens`
- Streaming content blocks mapped to text/reasoning/tool-input deltas
- `betaFeatures` headers and overloaded-error retry classification

## Environment

- `ANTHROPIC_API_KEY`
- `ANTHROPIC_AUTH_TOKEN (bearer mode)`
- `ANTHROPIC_BASE_URL (optional)`

## Usage

```ts
import { anthropic } from "@zyraxon-ai/own-anthropic"

const model = anthropic.languageModel("claude-sonnet-4-5")
const result = await model.doGenerate({ prompt, maxOutputTokens: 1024 })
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
