# own-obs-source-map-support

> Replaces `source-map-support` · `@zyraxon-ai/own-obs-source-map-support` · MIT · zero runtime dependencies

Rewrites stack traces through inline and external source maps, including a dependency-free VLQ decoder and frame remapping.

## API

- `installSourceMapSupport(options?)` — hook `Error.prepareStackTrace`; returns an uninstall function
- `decodeVlq(segment)` — decode base64 VLQ mappings
- `createConsumer(rawMap)` — `originalPositionFor({ line, column })` over decoded mappings
- `mapStack(stack, retrieve)` — rewrite every frame in a stack string

## Usage

```ts
import { installSourceMapSupport } from '@zyraxon-ai/own-obs-source-map-support'

const uninstall = installSourceMapSupport({ retrieveSourceMap: (file) => readMap(file) })
try {
  throw new Error('boom')
} catch (error) {
  console.error(error.stack) // original file, line and column
}
```

## Notes

- Supports `sourcesContent`, indexed maps and `sourceRoot`; frames without a mapping are left untouched.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
