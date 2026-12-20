# @zyraxon-ai/own-openai

> Replaces `@ai-sdk/openai` in the ZYRAXON own-stack. OpenAI provider: Chat Completions, Responses API, embeddings, images, transcription and speech.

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
- Reasoning-model quirks: `max_completion_tokens` and temperature omission for o-series
- Full Responses API: `instructions`, function calls, reasoning summaries, url citations and streaming events
- `imageModel()`, `transcriptionModel()` (multipart) and `speechModel()`
- Organization / project headers and `useResponsesApi` routing

## Environment

- `OPENAI_API_KEY`
- `OPENAI_ORGANIZATION / OPENAI_PROJECT (optional)`

## Usage

```ts
import { openai } from "@zyraxon-ai/own-openai"

const text = await openai.languageModel("gpt-4.1").doGenerate({ prompt })
const resp = await openai.responses("gpt-5").doGenerate({ prompt })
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
