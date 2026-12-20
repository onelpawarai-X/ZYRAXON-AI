# @zyraxon-ai/own-openrouter

Replaces `@openrouter/ai-sdk-provider`. OpenRouter provider built on `@zyraxon-ai/own-openai` with
routing preferences, cost accounting and model/credit discovery.

## Features

- `createOpenRouter()` — OpenAI-compatible chat through `https://openrouter.ai/api/v1`.
- Routing preferences (`order`, `allowFallbacks`, `sort`, `only`, `ignore`, `requireParameters`, `dataCollection`, `maxPrice`) mapped to OpenRouter's `provider` field, with per-call overrides.
- App attribution headers (`HTTP-Referer`, `X-Title`).
- Cost accounting — OpenRouter `usage.cost` surfaced as `usage.costUsd`.
- Reasoning extraction from `message.reasoning` (streaming and non-streaming).
- `models.list()`, `models.get()`, `credits()`, `generation(id)`.

## Usage

```ts
import { createOpenRouter } from "@zyraxon-ai/own-openrouter"
import { streamText } from "@zyraxon-ai/own-ai"

const openrouter = createOpenRouter({
  apiKey: process.env.OPENROUTER_API_KEY,
  appName: "zyraxon",
  appUrl: "https://zyraxon.ai",
  routing: { order: ["anthropic", "openai"], allowFallbacks: true, sort: "throughput" },
})

const result = streamText({ model: openrouter.chat("anthropic/claude-sonnet-4"), prompt: "Explain the diff" })
const credits = await openrouter.credits()
```

## API

| Export | Purpose |
|---|---|
| `createOpenRouter`, `OpenRouterProvider`, `OpenRouterLanguageModel` | Provider |
| `toProviderPreferences`, `withRouting` | Routing mapping |
| `mapOpenRouterUsage`, `extractOpenRouterReasoning` | Usage/reasoning mapping |
| `OPENROUTER_BASE_URL`, `OpenRouterModel`, `OpenRouterCredits`, `OpenRouterGeneration` | Constants/types |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Tests assert real request bodies and headers against a local server, including streaming cost/reasoning handling.
