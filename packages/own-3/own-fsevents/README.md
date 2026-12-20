# @zyraxon-ai/own-fsevents

macOS FSEvents-compatible surface with a portable fallback: `watch()` with change flags (`ITEM_CREATED`, `ITEM_MODIFIED`, ...), monotonic event ids, `getInfo()` and EventEmitter notifications.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-fsevents": "workspace:*" } }
```

## Usage

```ts
import { watch, ITEM_CREATED, ITEM_MODIFIED } from "@zyraxon-ai/own-fsevents"

const watcher = await watch("/tmp/project", (path, flags, eventId) => {
  if (flags & ITEM_CREATED) console.log("created", path, eventId)
  if (flags & ITEM_MODIFIED) console.log("modified", path, eventId)
})
watcher.on("change", (path) => console.log("change", path))
watcher.close()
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
