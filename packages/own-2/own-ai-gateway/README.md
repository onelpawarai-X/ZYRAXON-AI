# @zyraxon-ai/own-ai-gateway

Replaces `ai-gateway-provider`. Cloudflare AI Gateway provider with URL building, BYOK headers,
caching controls and the universal endpoint.

## Features

- `buildGatewayUrl()` — `https://gateway.ai.cloudflare.com/v1/{account}/{gateway}/{provider}` with provider-specific paths.
- `gatewayHeaders()` — `cf-aig-authorization`, `cf-aig-byok-alias`, `cf-aig-cache-ttl`, `cf-aig-skip-cache`, `cf-aig-collect-log`, metadata headers.
- `createAiGateway()` — `LanguageModelV3` chat models routed through the gateway, `universal()` and `universalStream()` for the OpenAI-compatible universal endpoint with per-request provider overrides.
- Full `baseURL` override for self-hosted gateways.

## Usage

```ts
import { createAiGateway } from "@zyraxon-ai/own-ai-gateway"
import { generateText } from "@zyraxon-ai/own-ai"

const gateway = createAiGateway({
  accountId: process.env.CF_ACCOUNT_ID!,
  gatewayId: "zyraxon",
  provider: "compat",
  apiKey: process.env.OPENAI_API_KEY,
  gatewayToken: process.env.CF_AIG_TOKEN,
  byokAlias: "openai-prod",
  cache: { cacheTtl: 300 },
})

const result = await generateText({ model: gateway.chat("gpt-4o-mini"), prompt: "hello" })

const universal = await gateway.universal({
  model: "openai/gpt-4o",
  messages: [{ role: "user", content: "hi" }],
})
```

## API

| Export | Purpose |
|---|---|
| `createAiGateway`, `AiGatewayProvider`, `AiGatewayLanguageModel` | Provider |
| `buildGatewayUrl`, `gatewayHeaders`, `GATEWAY_BASE_URL`, `UNIVERSAL_PATH` | URL/header helpers |
| `GatewayProvider`, `GatewayCacheOptions`, `UniversalRequest` | Types |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Covers URL encoding, header mapping, gateway-routed chat, universal endpoint and streaming, plus error propagation.
