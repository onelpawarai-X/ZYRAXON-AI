# @zyraxon-ai/own-postgres

PostgreSQL wire protocol v3 client: startup/SSL negotiation, MD5/SCRAM-SHA-256 auth, simple and extended query protocols, prepared statements, LISTEN/NOTIFY, pooling, retries and typed value decoding.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-postgres": "workspace:*" } }
```

## Usage

```ts
import { connect } from "@zyraxon-ai/own-postgres"

const sql = connect({ host: "localhost", database: "app", user: "app", password: "secret" })
const users = await sql`SELECT id, email FROM users WHERE active = ${true}`
const [created] = await sql`INSERT INTO users (email) VALUES (${"ada@example.com"}) RETURNING id`
await sql.listen("events", (payload) => console.log(payload))
await sql.close()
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
