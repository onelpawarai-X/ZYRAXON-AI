# own-obs-why-is-node-running

> Replaces `why-is-node-running` · `@zyraxon-ai/own-obs-why-is-node-running` · MIT · zero runtime dependencies

Explains why a Node/Bun process stays alive: tracks handles, requests and resources, attributes stack traces and formats a readable report.

## API

- `createTracker(options)` — sample active handles/requests/resources on an interval
- `tracker.report()` — structured entries with type, id, reference count and captured stack
- `formatReport(entries)` — human-readable table with byte formatting
- `tracker.start()` / `tracker.stop()` — control sampling

## Usage

```ts
import { createTracker, formatReport } from '@zyraxon-ai/own-obs-why-is-node-running'

const tracker = createTracker({ captureStacks: true })
tracker.start()
setTimeout(() => {
  console.error(formatReport(tracker.report()))
  tracker.stop()
}, 5000)
```

## Notes

- Handles and requests come from an injectable provider, so tests never leak real timers.
- Built only on Bun/Node built-ins and sibling `@zyraxon-ai/own-*` packages.
- `bun test` runs the suite; `bun run typecheck` runs the package typecheck.
