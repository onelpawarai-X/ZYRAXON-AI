# @zyraxon-ai/own-alibaba

> Replaces `@ai-sdk/alibaba` in the ZYRAXON own-stack. Alibaba DashScope (Qwen) provider with hybrid thinking.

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
- `enableThinking` / `thinkingBudget`
- `reasoning_content` parsing
- `text-embedding-v4` embeddings
- Qwen and Qwen-VL catalogue

## Environment

- `DASHSCOPE_API_KEY or ALIBABA_API_KEY`

## Usage

```ts
import { createAlibaba } from "@zyraxon-ai/own-alibaba"
const alibaba = createAlibaba({ enableThinking: true })
const result = await alibaba.languageModel("qwen3-max").doGenerate({ prompt })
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
