# own-obs-debug

> Replaces `debug` · `@zyraxon-ai/own-obs-debug` · MIT · zero runtime dependencies

Namespaced debug logging with wildcard enables, formatters, colourised output, JSON mode, sampling and recursive redaction.

## API

- `createDebug(namespace)` — logger with `%s/%d/%j/%o` formatters, `.enabled`, `.extend` and child namespaces
- `enable(spec)` / `disable()` / `enabled(namespace)` — `a:*,-a:noisy` style specs
- `redactText(value, keys)` — mask secrets in nested objects before they reach a sink
- `sinks` — stderr, a custom stream or a captured array

## Usage

```ts
import { createDebug, enable } from '@zyraxon-ai/own-obs-debug'

enable('api:*')
const log = createDebug('api:http')
log('GET %s -> %d in %dms', '/users', 200, 12)
```

## Notes

- `sampleRate` and per-namespace redaction keep verbose logs cheap and safe in production.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
