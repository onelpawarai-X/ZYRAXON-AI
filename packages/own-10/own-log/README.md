# @zyraxon-ai/own-log

**Structured logger** — replaces `electron-log`.

Scoped logger with transports, rotation, redaction, hooks and crash capture for desktop and CLI processes.

## Highlights

- Six levels, child scopes, hooks (`beforeWrite`/`afterWrite`/`onError`) and metrics
- Console/stream, memory and rotating file transports
- Recursive redaction of secrets with configurable keys
- Crash handlers for uncaught exceptions and unhandled rejections

## Usage

```ts
import { createLogger, FileTransport, installCrashHandlers } from '@zyraxon-ai/own-log'

const log = createLogger({
  level: 'info',
  transports: [new FileTransport({ path: '/var/log/zyraxon/main.log', maxSize: 5_000_000, maxFiles: 5 })],
})
installCrashHandlers(log)
log.scopeFor('updater').info('checking for updates', { channel: 'stable' })
```

## API

`Logger` (`error`…`silly`, `scopeFor`, `addTransport`, `flush`, `close`), `FileTransport`, `MemoryTransport`, `StreamTransport`, `formatRecord`, `redact`, `installCrashHandlers`.

## Design notes

- Transport failures increment `metrics.errors` and never break the caller.
- File transport writes 0600 files, rotates by size and keeps `maxFiles` generations.

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
