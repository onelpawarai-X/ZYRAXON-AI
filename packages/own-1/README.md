# Own-Stack · Group 1 — AI Core (20 packages)

Self-owned replacements for every `@ai-sdk/*` provider package plus the two foundation packages.
Zero third-party runtime dependencies: Bun/Node built-ins and `@zyraxon-ai/*` only.

## Package map (original → replacement)

| # | Original | Replacement | Notes |
|---|---|---|---|
| 1 | `@ai-sdk/provider` | `@zyraxon-ai/own-provider` | Types, errors, registry, stream collection |
| 2 | `@ai-sdk/provider-utils` | `@zyraxon-ai/own-provider-utils` | HTTP client, SSE/AWS event-stream, schema, cache, limits, tokens |
| 3 | `@ai-sdk/openai-compatible` | `@zyraxon-ai/own-openai-compatible` | Shared Chat Completions + Embeddings runtime |
| 4 | `@ai-sdk/openai` | `@zyraxon-ai/own-openai` | Chat, **Responses API**, images, transcription, speech |
| 5 | `@ai-sdk/anthropic` | `@zyraxon-ai/own-anthropic` | Thinking, signatures, prompt caching, count_tokens |
| 6 | `@ai-sdk/google` | `@zyraxon-ai/own-google` | Gemini generateContent/stream/embeddings |
| 7 | `@ai-sdk/google-vertex` | `@zyraxon-ai/own-google-vertex` | Service-account OAuth2, publisher paths |
| 8 | `@ai-sdk/azure` | `@zyraxon-ai/own-azure` | Deployments, api-version, Entra ID |
| 9 | `@ai-sdk/amazon-bedrock` | `@zyraxon-ai/own-amazon-bedrock` | Converse + ConverseStream, SigV4 |
| 10 | `@ai-sdk/alibaba` | `@zyraxon-ai/own-alibaba` | DashScope / Qwen thinking |
| 11 | `@ai-sdk/cerebras` | `@zyraxon-ai/own-cerebras` | OpenAI-compatible |
| 12 | `@ai-sdk/cohere` | `@zyraxon-ai/own-cohere` | Chat, embed, **rerank** |
| 13 | `@ai-sdk/deepinfra` | `@zyraxon-ai/own-deepinfra` | OpenAI-compatible, BGE embeddings |
| 14 | `@ai-sdk/gateway` | `@zyraxon-ai/own-gateway` | Routing, credits, OIDC |
| 15 | `@ai-sdk/groq` | `@zyraxon-ai/own-groq` | reasoning_format |
| 16 | `@ai-sdk/mistral` | `@zyraxon-ai/own-mistral` | Chat, embed, **FIM** |
| 17 | `@ai-sdk/perplexity` | `@zyraxon-ai/own-perplexity` | Citations, search filters |
| 18 | `@ai-sdk/togetherai` | `@zyraxon-ai/own-togetherai` | OpenAI-compatible |
| 19 | `@ai-sdk/vercel` | `@zyraxon-ai/own-vercel` | v0 models |
| 20 | `@ai-sdk/xai` | `@zyraxon-ai/own-xai` | Live search, reasoning effort |

## Architecture

```
own-provider          types · errors · registry · collectStream
      ▲
own-provider-utils    HttpClient (retry/timeout/429/cache/metrics/signing)
      ▲                    SSE · AWS event-stream · schema · keys · tokens · tools
      ├── own-anthropic · own-google · own-google-vertex · own-amazon-bedrock · own-cohere
      └── own-openai-compatible ──┬── own-openai (Responses, images, audio)
                                  ├── own-azure (deployments, api-version)
                                  ├── own-groq · own-cerebras · own-deepinfra
                                  ├── own-togetherai · own-vercel · own-alibaba
                                  ├── own-xai · own-perplexity · own-gateway
                                  └── own-mistral (chat + embed + FIM)
```

Every provider implements the same contract:

```ts
interface Provider {
  readonly providerId: string
  languageModel(modelId: string): LanguageModel
  embeddingModel?(modelId: string): EmbeddingModel
  models(): Promise<ModelInfo[]>
  readonly client: HttpClient
}

interface LanguageModel {
  doGenerate(options): Promise<LanguageModelGenerateResult>
  doStream(options): Promise<{ stream: ReadableStream<LanguageModelStreamPart> }>
}
```

## Cross-cutting capabilities

- **Streaming** — typed parts: `stream-start`, `text-start/delta/end`, `reasoning-*`,
  `tool-input-start/delta/end`, `tool-call`, `source`, `response-metadata`, `raw`, `finish`, `error`.
- **Tools** — declarations (strict mode adds `additionalProperties: false`), `auto`/`none`/`required`/`tool`
  choice, parallel calls, incremental JSON argument accumulation (`ToolCallAccumulator`).
- **Resilience** — retries with exponential backoff + jitter, per-attempt timeouts, abort signals,
  `retry-after` aware 429 handling, retryability classification per status code, `KeyPool` rotation.
- **Efficiency** — optional `ResponseCache` (TTL + LRU), single-flight de-duplication, pluggable rate
  limiters (sliding window / token bucket / adaptive).
- **Observability** — `MetricsSink` counters/timings per provider/model, structured `Logger`.
- **Accounting** — normalised `LanguageModelUsage` (input/output/total/cached/reasoning/cache-write),
  `UsageAccumulator`, `TokenAccountant` with pricing tables, offline estimators.
- **Errors** — one hierarchy: `APICallError` (status, url, responseBody, code, isRetryable),
  `AuthenticationError`, `RateLimitError` (retryAfterMs), `TimeoutError`, `ContextLengthError`,
  `ContentFilterError`, `InvalidToolInputError`, `TypeValidationError`, `NoSuchModelError`, `LoadSettingError`.

## Quick start

```ts
import { anthropic } from "@zyraxon-ai/own-anthropic"
import { openai } from "@zyraxon-ai/own-openai"
import { collectStream } from "@zyraxon-ai/own-provider"

const model = anthropic.languageModel("claude-sonnet-4-5")
const { stream } = await model.doStream({
  prompt: [{ role: "user", content: [{ type: "text", text: "Explain Bun.serve" }] }],
})
const result = await collectStream(stream)
console.log(result.content)
```

## Verification

```bash
cd packages/own-1/<package>
bun test         # real HTTP round-trips against local Bun.serve fixtures
bun typecheck    # tsc --noEmit -p tsconfig.json
```

All packages typecheck with `strict`, `noUncheckedIndexedAccess`-style discipline via
`@tsconfig/bun` and use explicit `.ts` import specifiers (Bun-native, no build step).

## Honest gaps

- **No live provider credentials were used.** Tests exercise real code paths against local
  `Bun.serve` fixtures that emulate each provider's wire format; nothing is mocked at the module level.
- **Streaming wire formats** follow the documented provider protocols; provider-side edge cases
  (e.g. Anthropic `pause_turn` continuation, Bedrock guardrail events) are surfaced as
  finish reasons/errors rather than being auto-recovered.
- **Model catalogues and prices** are static snapshots and may drift; `models()` merges live
  listings where the provider exposes one.
- **Legacy endpoints are not covered**: OpenAI `/completions` (deprecated) and legacy Bedrock
  `InvokeModel` (non-Converse) are intentionally omitted.
- **Azure** assumes one deployment per model id (no automatic deployment-name mapping).
- **Gateway credits** parses `balance`/`total_used`/`currency`; gateway-specific per-request cost
  reporting is passed through raw rather than normalised.
- **Rerank/image/audio** are provider-specific extras (Cohere, OpenAI); there is no shared
  cross-provider rerank interface in this group.
- **No `ai`-level helpers** (`generateText`, `streamText`, tool loops) — that belongs to group 2
  (`ai` runtime). This group ships the provider layer only.
