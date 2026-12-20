# @zyraxon-ai/own-sqlite

**Embedded SQL engine** — replaces `sql.js`.

SQL engine with a real tokenizer, parser and executor, paged persistence and a replayable write-ahead log.

## Highlights

- SELECT with joins, aggregates, GROUP BY/HAVING, ORDER BY, LIMIT/OFFSET and DISTINCT
- DDL, INSERT/UPDATE/DELETE, constraints (NOT NULL, UNIQUE, PRIMARY KEY) and indexes
- Transactions with snapshot rollback; WAL replay for crash recovery and explicit checkpoints
- Page file with CRC-32 verification and `export()`/`Database.load()` snapshots

## Usage

```ts
import { openDatabase } from '@zyraxon-ai/own-sqlite'

const db = openDatabase('/var/lib/zyraxon/app.db')
db.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)')
db.prepare('INSERT INTO notes (id, body) VALUES (?, ?)').run([1, 'hello'])
const rows = db.prepare('SELECT body FROM notes WHERE id = ?').all([1])
db.close() // checkpoint: WAL is folded into the page file
```

## API

`Database` (`exec`, `run`, `prepare`, `export`, `checkpoint`, `close`), `PreparedStatement` (`all`, `get`, `run`), `openDatabase`, `parse`, `tokenize`, `evaluate`.

## Design notes

- Every write appends a WAL record; `close()`/`checkpoint()` rewrites the page file and truncates the WAL.
- Corrupt page files and WAL records are rejected through checksums rather than silently applied.
- Indexes are maintained on write and used for simple equality predicates (`metrics.indexLookups`).

## Testing

```sh
bun test          # behavioural tests, real code paths (no mocks of this package)
bun run typecheck # tsc --noEmit
```

Zero external runtime dependencies. Typed end to end; every subsystem exposes counters through a `metrics` object for observability.
