# @zyraxon-ai/own-bytenode

**Bytecode compiler and loader** — replaces `bytenode`.

Versioned container around V8 code cache with compressed-source fallback, integrity hashing and startup metrics.

## Highlights

- Compiles modules with `produceCachedData` and stores the cache in a versioned container
- SHA-256 integrity check over the embedded source
- V8/Node version pinning with explicit cache-rejection handling
- Compressed source means shipped artifacts are not plain text

## Usage

```ts
import { compileFile, loadFile } from '@zyraxon-ai/own-bytenode'

compileFile('dist/main.js', 'dist/main.jsc')
const result = loadFile('dist/main.jsc')
console.log({ usedCache: result.usedCache, ms: result.durationMs })
```

## API

`compile`, `compileModule`, `compileFile`, `load`, `loadFile`, `readHeader`, `inspect`, `BytecodeError`.

## Design notes

- V8 cannot execute bytecode without source text, so the loader requires an embedded (compressed) source copy and uses the cache to skip compilation.
- Tampered or truncated containers fail integrity checks with `BytecodeError`.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
