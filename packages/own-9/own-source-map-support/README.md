# @zyraxon-ai/own-source-map-support

> Own-stack replacement for `source-map-support` · zero runtime dependencies · MIT

Source map v3 decoding and stack trace remapping.

## Highlights
- **Decoder** — `decodeVlq` and `decodeMappings` produce per-line segments with delta accumulation; indexed maps (`sections`) and `sourceRoot` are supported.
- **Consumer** — `SourceMapConsumer.originalPositionFor()` binary-searches generated columns; `sourcesContent` is exposed.
- **Remapping** — `StackMapper` rewrites `at fn (file:line:col)` frames (cached per file, with `metrics`); `mapStackTrace()` for one-shot use.
- **Retrieval** — sidecar `.map` files, inline `data:` maps and `sourceMappingURL` comments via `defaultRetrieveSourceMap`.
- **Install hook** — `install()`, `uninstall()` and `isInstalled()` wire `Error.prepareStackTrace`.

## Usage
```ts
import { install } from '@zyraxon-ai/own-source-map-support'

install() // stack traces now point at the original sources
```

## Testing

```bash
cd packages/own-9/own-source-map-support
bun test
tsc --noEmit -p tsconfig.json
```
