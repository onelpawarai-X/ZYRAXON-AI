# @zyraxon-ai/own-sqljs

SQLite for Bun/Node: `Database`/`Statement` compatibility layer, parameter binding, transactions, prepared statement cache, migrations and an optional native `bun:sqlite` backend.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-sqljs": "workspace:*" } }
```

## Usage

```ts
import { Database } from "@zyraxon-ai/own-sqljs"

const db = new Database(":memory:")
db.run("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT UNIQUE)")
const insert = db.prepare("INSERT INTO users (email) VALUES (?)")
insert.run("ada@example.com")
console.log(db.prepare("SELECT * FROM users").all())
db.close()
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
