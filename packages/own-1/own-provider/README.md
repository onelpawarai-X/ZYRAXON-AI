# @zyraxon-ai/own-provider

> Replaces `@ai-sdk/provider` in the ZYRAXON own-stack. Core types and error taxonomy shared by every own-stack provider.

Zero runtime dependencies: Bun/Node built-ins and `@zyraxon-ai/*` packages only.

## Features

- `LanguageModel`, `EmbeddingModel`, `ImageModel`, `TranscriptionModel`, `SpeechModel`, `Provider` interfaces
- Prompt and content-part types (text, file, reasoning, tool-call, tool-result, source)
- `JSONValue`, `JSONSchema`, provider options and model metadata types
- Error hierarchy: APICallError, AuthenticationError, RateLimitError, TimeoutError, ContextLengthError, ContentFilterError, InvalidToolInputError, NoSuchModelError, LoadSettingError
- `ProviderRegistry` with `provider:model` resolution and aliases
- `collectStream`, `normalizeUsage`, `mapFinishReason` helpers

## Environment

- None (library only)

## Usage

```ts
import { createProvider, collectStream } from "@zyraxon-ai/own-provider"

const provider = createProvider({ providerId: "acme", languageModel: (id) => myModel(id) })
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
