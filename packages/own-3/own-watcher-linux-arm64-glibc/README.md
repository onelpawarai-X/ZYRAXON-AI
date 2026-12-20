# @zyraxon-ai/own-watcher-linux-arm64-glibc

Platform package for `@zyraxon-ai/own-watcher` on **linux-arm64-glibc**. Declares the target descriptor (platform/arch/libc), reports availability and pins the OS-notification backend; all watching logic lives in the portable core.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-watcher-linux-arm64-glibc": "workspace:*" } }
```

## Usage

```ts
import { createWatcher, isAvailable, target } from "@zyraxon-ai/own-watcher-linux-arm64-glibc"

console.log(target, isAvailable())
if (isAvailable()) {
  const watcher = createWatcher(process.cwd(), { include: ["**/*.ts"] })
  await watcher.start((events) => console.log(events))
}
```

Install only the package matching the host (npm enforces `os`/`cpu`/`libc`). The core package `@zyraxon-ai/own-watcher` is always required.

## Scripts

```bash
bun test          # real code paths, no mocks
bun run typecheck # tsgo --noEmit, standalone
```

## Design notes

- Structured errors (`DbError` from `@zyraxon-ai/own-db`) with stable codes, categories and retryability.
- Metrics counters/histograms exposed via `metrics()`/`metricsSnapshot()`.
- Every public entry point is typed; no `any` in the public surface.
