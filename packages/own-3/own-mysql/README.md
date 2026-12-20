# @zyraxon-ai/own-mysql

MySQL protocol client: handshake v10, mysql_native_password/caching_sha2, prepared statements, multi-result sets, pooling, transactions and typed decoding.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-mysql": "workspace:*" } }
```

## Usage

```ts
import { connect } from "@zyraxon-ai/own-mysql"

const db = connect({ host: "localhost", user: "app", password: "secret", database: "app" })
await db.execute("INSERT INTO users (email) VALUES (?)", ["ada@example.com"])
const [rows] = await db.query("SELECT id, email FROM users WHERE id = ?", [1])
await db.close()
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
