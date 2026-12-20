# @zyraxon-ai/own-planetscale

PlanetScale HTTP driver: serverless `/v1/execute` transport, typed row casting, prepared statements, array/object formats, retries and connection pooling.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-planetscale": "workspace:*" } }
```

## Usage

```ts
import { connect } from "@zyraxon-ai/own-planetscale"

const db = connect({ host: "aws.connect.psdb.cloud", username: "user", password: "token" })
const { rows } = await db.execute("SELECT id, payload FROM items WHERE id = ?", [1])
console.log(rows)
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
