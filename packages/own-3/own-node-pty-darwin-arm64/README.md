# @zyraxon-ai/own-node-pty-darwin-arm64

Native pty descriptor for `@zyraxon-ai/own-node-pty` on **darwin-arm64**. Reports availability, selects the `posix_spawn` backend and throws a structured `PTY_PLATFORM_MISMATCH` error on other platforms.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-node-pty-darwin-arm64": "workspace:*" } }
```

## Usage

```ts
import { isAvailable, loadPty } from "@zyraxon-ai/own-node-pty-darwin-arm64"

if (isAvailable()) {
  const native = loadPty()
  const pty = native.spawn("/bin/zsh", ["-lc", "echo hi"])
  pty.onData((data) => process.stdout.write(data))
}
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
