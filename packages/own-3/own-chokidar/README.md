# @zyraxon-ai/own-chokidar

chokidar-compatible watcher: `add`/`change`/`unlink`/`addDir`/`unlinkDir` events, `ready` semantics, ignore globs or predicates, depth limits, polling mode, awaitWriteFinish and `getWatched()`/`unwatch()`.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-chokidar": "workspace:*" } }
```

## Usage

```ts
import { watch } from "@zyraxon-ai/own-chokidar"

const watcher = watch("src", { ignored: ["**/*.test.ts"], ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 100 } })
watcher.on("add", (path) => console.log("added", path))
watcher.on("change", (path) => console.log("changed", path))
watcher.on("unlink", (path) => console.log("removed", path))
watcher.on("ready", () => console.log("scan complete"))
console.log(watcher.getWatched())
await watcher.close()
```

## Scripts

```bash
bun test          # real code paths, no mocks
bun run typecheck # tsgo --noEmit, standalone
```

## Design notes

- Structured errors (`DbError` from `@zyraxon-ai/own-db`) with stable codes, categories and retryability.
- Metrics counters/histograms exposed via `metrics()`/`metricsSnapshot()`.
- Every public entry point is typed; no `any` in the public surface.
