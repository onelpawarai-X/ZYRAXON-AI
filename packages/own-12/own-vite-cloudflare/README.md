# @zyraxon-ai/own-vite-cloudflare

Replaces [`@cloudflare/vite-plugin`](https://www.npmjs.com/package/@cloudflare/vite-plugin) · zero runtime dependencies · 15 Bun tests

Workers dev server and build plugin: runs the Worker in-process with in-memory bindings, serves static assets with SPA fallback, hot reloads, and bundles with `Bun.build`.

## Why this exists

`@cloudflare/vite-plugin` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- `createDevServer` serves the Worker over `Bun.serve` with an injectable loader, static assets, SPA fallback and 500s that surface the worker error
- In-memory KV (TTL, prefix listing, cursors), R2 (metadata, ranged reads, `text()`/`json()`/`blob()`) and D1 (delegated executor)
- Hot reload with a module cache-busting counter and a `reloads` counter; file watching is best-effort
- `buildWorker` wraps `Bun.build`, writes `worker-manifest.json`, and `runWorker` executes a built artifact against a `Request`
- Vite-compatible plugin (`config`, `configResolved`, `configureServer`, `buildStart`, `generateBundle`, `closeBundle`) without importing Vite

## Usage

```ts
import { createDevServer } from "@zyraxon-ai/own-vite-cloudflare";

const server = await createDevServer({
  entry: "src/index.ts",
  assetsDir: "public",
  bindings: { vars: { GREETING: "hi" }, kv: ["CACHE"], r2: ["BUCKET"] },
});
console.log(server.url); // http://127.0.0.1:PORT
// await server.close();
```

## API surface

- `createDevServer`, `DevServer`, `WorkerModule`, `ExecutionContextLike`
- `MemoryKv`, `MemoryR2`, `MemoryD1`, `createEnv`, `BindingConfig`
- `buildWorker`, `runWorker`, `cloudflare`, `CloudflarePlugin`, `BuildError`

## Testing

```bash
bun test        # 15 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

The plugin emits worker artifacts through `buildStart` rather than transforming user source; D1 needs a real executor and there is no WebSocket/HMR protocol.
