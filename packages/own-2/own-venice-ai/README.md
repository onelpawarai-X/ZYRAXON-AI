# @zyraxon-ai/own-venice-ai

Replaces `venice-ai-sdk-provider`. Venice AI provider with `venice_parameters`, private model
variants, model specs and image generation.

## Features

- `createVenice()` — OpenAI-compatible chat at `https://api.venice.ai/api/v1`.
- `venice_parameters` mapping: `include_venice_system_prompt`, `enable_web_search`, `enable_web_citations`, `enable_web_scraping`, `strip_thinking_response`, `disable_thinking`, `character_slug`.
- Per-call overrides via `providerOptions.venice`.
- Private model variants (`privateModel: true` → `<model>-private`).
- Cost accounting from `usage.cost` → `usage.costUsd`.
- `models.list()`, `models.get()` (model specs) and `image()` generation.

## Usage

```ts
import { createVenice } from "@zyraxon-ai/own-venice-ai"
import { generateText } from "@zyraxon-ai/own-ai"

const venice = createVenice({
  apiKey: process.env.VENICE_API_KEY,
  venice: { includeVeniceSystemPrompt: false, enableWebSearch: "auto", enableWebCitations: true },
})

const result = await generateText({ model: venice.chat("llama-3.3-70b"), prompt: "Latest AI news?" })
const specs = await venice.models.list()
const image = await venice.image({ prompt: "a lighthouse at dusk", width: 1024, height: 1024 })
```

## API

| Export | Purpose |
|---|---|
| `createVenice`, `VeniceProvider`, `VeniceLanguageModel` | Provider |
| `toVeniceParameters`, `withVeniceParameters`, `mapVeniceUsage` | Mapping helpers |
| `VeniceParameters`, `VeniceModelSpec`, `VENICE_BASE_URL` | Types/constants |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Asserts real request bodies (including private model ids and merged parameters) against a local server.
