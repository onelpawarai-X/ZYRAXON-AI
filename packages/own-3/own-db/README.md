# @zyraxon-ai/own-db

Shared persistence foundation: structured errors, SQLSTATE classification, retry with jitter, metrics, query cache, single-flight, SQL helpers, migrations, driver registry, pooling and the unified `Database` API.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-db": "workspace:*" } }
```

## Usage

```ts
import { DbError, Metrics, retry, SingleFlight, splitStatements, quoteIdent } from "@zyraxon-ai/own-db"

const metrics = new Metrics()
const rows = await retry(() => fetchPage(), { attempts: 4, minDelayMs: 50 })

try {
  await db.query("SELECT * FROM users WHERE id = $1", [1])
} catch (error) {
  if (error instanceof DbError && error.retryable) {
    // back off and retry
  }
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
