# @zyraxon-ai/own-sql-sqlite

Replaces `@effect/sql-sqlite-bun`. SQLite client over `bun:sqlite`/`node:sqlite` with tagged-template
queries, nested transactions, migrations and metrics.

## Features

- `SqliteClient` — `client.sql\`…\`` tagged templates with typed rows, `query()`, prepared-statement cache, `all/get/run/values` (sync and async).
- Transactions — nested savepoints, sync and async bodies, `SQLITE_BUSY` retries.
- Migrations — ordered migration runner with `_migrations` bookkeeping.
- Adapters — Bun and Node native loaders, in-memory and file databases, `openAdapter`.
- Observability — `onQuery` hook and counters (`queries`, `errors`, `totalDurationMs`).
- `SqliteError` with `isBusy`/`isUniqueViolation` helpers.

## Usage

```ts
import { SqliteClient } from "@zyraxon-ai/own-sql-sqlite"

const db = SqliteClient.open("app.db")
db.sql`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT UNIQUE)`.runSync()

const insert = db.sql`INSERT INTO users (email) VALUES (${"ada@example.com"})`.runSync()
const rows = await db.sql<{ id: number; email: string }>`SELECT * FROM users`.all()

db.transaction(() => {
  db.sql`INSERT INTO users (email) VALUES (${"grace@example.com"})`.runSync()
})
```

## API

| Export | Purpose |
|---|---|
| `SqliteClient`, `SqliteClientOptions`, `TaggedQuery`, `QueryResult` | Client |
| `SqliteAdapter`, `SqliteStatement`, `openAdapter`, `loadBunSqlite`, `loadNodeSqlite` | Adapters |
| `openMemoryDatabase`, `openFileDatabase` | Database helpers |
| `sqlFragment`, `inList`, `SqlFragment`, `SqlValue` | Query building |
| `SqliteError`, `Migration`, `MigrationRecord` | Errors/migrations |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Runs against real SQLite databases: tagged queries, savepoints, busy retries, migrations and async transactions.
