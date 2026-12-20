# @zyraxon-ai/own-watcher

Cross-platform recursive file watcher: OS notifications plus snapshot diffing, polling fallback, glob include/ignore filters, debounced batches, directory tracking, metrics and a `@parcel/watcher`-style `subscribe()` helper.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-watcher": "workspace:*" } }
```

## Usage

```ts
import { Watcher, subscribe } from "@zyraxon-ai/own-watcher"

const watcher = new Watcher(process.cwd(), { include: ["**/*.ts"], ignore: ["node_modules/**"], debounceMs: 50 })
await watcher.start((events) => {
  for (const event of events) console.log(event.type, event.relativePath)
})

// parcel-style
const subscription = await subscribe(process.cwd(), (events) => console.log(events))
await subscription.unsubscribe()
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
