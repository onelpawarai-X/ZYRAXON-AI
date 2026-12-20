# own-sentry-solid

> Replaces `@sentry/solid` · `@zyraxon-ai/own-sentry-solid` · MIT · zero runtime dependencies

Error tracking client with DSN parsing, scopes, breadcrumbs, sampling, dedupe, rate limiting, envelopes and a Solid-compatible error tracker.

## API

- `Client` / `init()` — capture exceptions and messages with tags, extra, user, fingerprint and contexts
- `Transport` — envelope upload with `X-Sentry-Auth`, timeouts and 429 handling
- `createErrorTracker(runtime?)` — reactive error signal for Solid (or the bundled fallback runtime)
- `trackErrors` / `withErrorTracking` / `captureUnhandled` — sync, async and process-level reporting

## Usage

```ts
import { createErrorTracker, init } from '@zyraxon-ai/own-sentry-solid'

init({ dsn: process.env.SENTRY_DSN, release: 'checkout@1.2.3', tracesSampleRate: 0.1 })
const tracker = createErrorTracker() // pass a Solid runtime in the browser
tracker.capture(new Error('render failed'), { tags: { route: '/pay' } })
```

## Notes

- Events are deduplicated by fingerprint inside a window and queued while rate limited, then drained by `flush()`.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
