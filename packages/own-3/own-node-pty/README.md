# @zyraxon-ai/own-node-pty

Pseudo-terminal layer: pty allocation through `script` (POSIX) or `winpty` with a pipe fallback, resize (stty + SIGWINCH), signal delivery to the process group, exit codes, data disposables and `PtySession` scrollback/matching helpers.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-node-pty": "workspace:*" } }
```

## Usage

```ts
import { openSession, spawn } from "@zyraxon-ai/own-node-pty"

const pty = spawn("bash", ["-lc", "npm test"], { cols: 120, rows: 40 })
pty.onData((data) => process.stdout.write(data))
pty.onExit(({ exitCode }) => console.log("exit", exitCode))
pty.write("y\n")
pty.resize(140, 50)
pty.kill()

const session = openSession("sh", [], { scrollback: 64 * 1024 })
session.write("echo ready\n")
await session.waitFor(/ready/)
console.log(session.lines(5))
await session.waitForExit()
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
