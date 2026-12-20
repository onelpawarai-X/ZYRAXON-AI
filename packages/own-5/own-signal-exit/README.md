# @zyraxon-ai/own-signal-exit

Replaces [`signal-exit`](https://npmjs.com/signal-exit). Reliable cleanup hooks for `exit`, termination
signals and (optionally) uncaught errors.

## Features

- Cleanup on `exit`, `SIGINT`, `SIGTERM`, `SIGHUP` and `SIGQUIT`.
- Optional `uncaughtException` / `unhandledRejection` hooks via `load({ includeUncaught: true })`.
- Signal semantics preserved: after callbacks run, the default disposition is restored and the signal is
  re-raised so the parent process still observes `SIGTERM` and `exitCode` becomes `128 + signo`.
- `alwaysLast` ordering for flush/teardown callbacks.
- Reference-counted `load()`/`unload()`, per-callback unsubscribe functions and `reset()` for tests.
- Shared `emitter` (`exit`, `signal`, `error`) plus callback isolation — one throwing callback cannot stop
  the others.

## Usage

```ts
import { onExit } from "@zyraxon-ai/own-signal-exit"

const off = onExit((code, signal) => {
  console.log("cleanup", code, signal)
})
// later
off()
```

## API

| Export | Purpose |
|---|---|
| `onExit(cb, { alwaysLast })` | Register a cleanup callback; returns an unsubscribe function |
| `load(opts)` / `unload()` | Manual reference-counted handler installation |
| `signals` | Signals that are intercepted |
| `emitter` | EventEmitter for `exit` / `signal` / `error` |
| `reset()` | Remove all callbacks and handlers (tests) |

## Notes

Handlers are installed once and shared by every registration, so dozens of callbacks cost one listener per
signal. Callback errors are emitted on `emitter` (`"error"`) instead of being swallowed.
