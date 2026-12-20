# @zyraxon-ai/own-graceful-fs

Replaces [`graceful-fs`](https://npmjs.com/graceful-fs). A drop-in `fs` wrapper that survives `EMFILE`,
`ENFILE`, `EAGAIN`, `EBUSY`, `ETIMEDOUT` and `EINTR` under load.

## Features

- Retries transient failures with linear backoff for callback, promise and sync APIs.
- Concurrency gate (`maxConcurrent`) that queues work instead of exhausting file descriptors.
- `wrapFunction` / `wrapPromiseFunction` for wrapping any fs-like function.
- Opt-in global patching (`patch()` / `unpatch()`), matching `graceful-fs` behaviour.
- Metrics: calls, retries, failures, sync retries, queue depth, active and peak concurrency.
- Full surface coverage: `readFile`, `writeFile`, `stat`, `readdir`, `open`, `read`, `write`, `rm`, `cp`,
  `opendir`, sync variants, and `promises`.

## Usage

```ts
import { gracefulFs } from "@zyraxon-ai/own-graceful-fs"

gracefulFs.configure({ maxConcurrent: 64, maxRetries: 5 })
const text = await gracefulFs.promises.readFile("package.json", "utf8")
console.log(gracefulFs.queueStats())
```

## API

| Export | Purpose |
|---|---|
| `default` / `gracefulFs` | Wrapped `fs` surface |
| `configure(opts)` | `maxRetries`, `maxConcurrent`, `retryDelay` |
| `wrapFunction(fn)` / `wrapPromiseFunction(fn)` | Wrap your own fs-like functions |
| `callWithRetry` / `callSyncWithRetry` | Low-level retry helpers |
| `patch()` / `unpatch()` | Globally replace `node:fs` methods |
| `metrics`, `resetMetrics()`, `queueStats()` | Observability |
| `isRetryable(error)` | Retry classification |

## Notes

Non-transient errors (`ENOENT`, `EACCES`, …) are never retried, so failures stay fast and predictable.
`patch()` stores the originals and `unpatch()` restores them exactly.
