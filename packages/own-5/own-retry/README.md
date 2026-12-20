# @zyraxon-ai/own-retry

Replaces [`retry`](https://npmjs.com/retry). Exponential-backoff retry engine with callback operations,
async helpers, jitter, abort signals and structured errors.

## Features

- `timeouts()` schedule generation: factor, `minTimeout`, `maxTimeout`, `randomize`, `forever`.
- `RetryOperation` — the original callback-style API (`attempt`, `retry`, `stop`, `errors`, `mainError`),
  plus `attemptCount` and `remaining` introspection.
- `retryAsync()` — promise/await loop with `shouldRetry`, `onRetry`, `maxRetryTime`, jitter and `AbortSignal`.
- `wrap()` — retry any callback-style method in place.
- `RetryError` carries `attempts`, all `errors` and `cause`; `AbortError` for cancellation.

## Usage

```ts
import { retryAsync, operation, wrap } from "@zyraxon-ai/own-retry"

const data = await retryAsync((attempt) => fetchJson(url), {
  retries: 5,
  minTimeout: 200,
  factor: 2,
  jitter: true,
  shouldRetry: (error) => !(error as any).fatal,
  onRetry: ({ attempt, delayMs }) => console.log(`retry ${attempt} in ${delayMs}ms`),
})

const op = operation({ retries: 3, minTimeout: 100 })
op.attempt((attempt) => {
  doWork((err) => {
    if (err && !op.retry(err)) console.error(op.mainError)
  })
})
```

## API

| Export | Purpose |
|---|---|
| `timeouts(options)` | Delay schedule |
| `RetryOperation`, `operation()` | Callback-style retry operation |
| `retryAsync(fn, options)` | Promise retry loop |
| `wrap(obj, methods, options)` | Retry callback methods in place |
| `sleep(ms, signal)` | Abortable sleep |
| `RetryError`, `AbortError`, `isAbortError` | Error types |

## Notes

`retryAsync` counts retries after the first attempt (`retries: 3` ⇒ up to 4 calls) and wraps the terminal
failure in `RetryError` so callers keep every underlying error. `forever: true` keeps retrying until success,
`shouldRetry` vetoes, or the abort signal fires.
