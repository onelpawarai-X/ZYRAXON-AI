# @zyraxon-ai/own-platform-node-shared

Replaces `@effect/platform-node-shared`. Node platform services with zero third-party runtime
dependencies: path helpers, filesystem, HTTP client and command execution.

## Features

- `path` — POSIX `join`/`resolve`/`normalize`/`relative`/`parse`/`toPosix` helpers.
- `FileSystem` — typed (`FileSystemError`) reads/writes, JSON helpers, recursive listing, copy, watch.
- `HttpClient` — retries with jitter and `retry-after`, timeouts, JSON/text/bytes helpers, SSE and NDJSON streaming.
- `CommandExecutor` — `node:child_process` execution with env/cwd/stdin, timeouts, abort signals, line streaming and `which`.
- `makeNodePlatform()` — bundles all services for dependency injection.

## Usage

```ts
import { makeNodePlatform, join } from "@zyraxon-ai/own-platform-node-shared"

const platform = makeNodePlatform()
await platform.fs.writeJson(join(platform.cwd, "state.json"), { ok: true })

const data = await platform.http.json<{ id: string }>("/v1/models")

for await (const event of platform.http.sse("/v1/stream")) console.log(event)

const result = await platform.command.exec("git", ["status", "--short"])
```

## API

| Export | Purpose |
|---|---|
| `normalize`, `join`, `resolve`, `relative`, `dirname`, `basename`, `extname`, `parse`, `toPosix` | POSIX path maths |
| `FileSystem`, `fileSystem`, `FileSystemError`, `FileInfo` | Filesystem service |
| `HttpClient`, `HttpClientError`, `RetryConfig` | HTTP client with retries/streaming |
| `CommandExecutor`, `CommandError`, `CommandResult` | Process execution |
| `makeNodePlatform`, `NodePlatform` | Service bundle |

## Testing

```bash
bun test
../../../node_modules/.bin/tsgo --noEmit -p tsconfig.json
```

Tests exercise real files in temp directories, real child processes (`node:child_process`) and real local HTTP servers started through `testkit`.
