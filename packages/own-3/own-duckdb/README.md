# @zyraxon-ai/own-duckdb

Embedded analytical SQL engine with a DuckDB-compatible API: typed tables, SQL parser, WHERE/GROUP BY/HAVING/ORDER BY/LIMIT, joins, aggregates, parameter binding, transactions with savepoints, prepared statements, appenders, snapshots and file persistence.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-duckdb": "workspace:*" } }
```

## Usage

```ts
import { DuckDBInstance } from "@zyraxon-ai/own-duckdb"

const instance = await DuckDBInstance.create("./analytics.db")
const connection = await instance.connect()
await connection.run("CREATE TABLE events (id INTEGER PRIMARY KEY, kind VARCHAR, amount DOUBLE)")
await connection.run("INSERT INTO events (kind, amount) VALUES (?, ?), (?, ?)", ["buy", 10, "buy", 5])
const result = await connection.runAndReadAll("SELECT kind, SUM(amount) AS total FROM events GROUP BY kind")
console.log(result.getRowObjects()) // [{ kind: "buy", total: 15 }]
await instance.close()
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
