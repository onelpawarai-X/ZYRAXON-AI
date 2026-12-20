# own-obs-source-map-types

> Replaces `@types/source-map-support` · `@zyraxon-ai/own-obs-source-map-types` · MIT · zero runtime dependencies

Type shapes and runtime guards for source maps, retrieval callbacks and install options — no runtime dependency on `@types/*`.

## API

- `RawSourceMap` — v3 map shape with `sourcesContent`, `sourceRoot`, `names` and `mappings`
- `isRawSourceMap(value)` — structural guard used by the retriever
- `SourceMapRetriever` — `(file) => { url, map } | null | Promise<...>`
- `normalizeOptions(options)` — validates environments and filters, dropping unknown keys

## Usage

```ts
import { isRawSourceMap, normalizeOptions } from '@zyraxon-ai/own-obs-source-map-types'

if (isRawSourceMap(candidate)) use(candidate)
const options = normalizeOptions({ environment: 'node', filter: (frame) => !frame.startsWith('node:') })
```

## Notes

- Guards are cheap enough to run on every stack frame in development.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
