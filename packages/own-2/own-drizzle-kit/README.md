# @zyraxon-ai/own-drizzle-kit

Replaces `drizzle-kit`. Schema snapshots, diffing and migration tooling: `generate`, `migrate`,
`push`, `introspect` and `check` against real databases.

## Features

- `buildSnapshot` / `snapshotTable` — snapshot tables, columns, indexes and foreign keys from `@zyraxon-ai/own-drizzle` schemas.
- `diffSnapshots` — produces `CREATE TABLE`, `ALTER TABLE ... ADD COLUMN`, `CREATE INDEX` and `DROP` statements.
- `generate` — writes numbered SQL migration files plus a `meta/` snapshot chain.
- `migrate` — applies pending migrations with bookkeeping in `__drizzle_migrations`.
- `push` — applies the diff directly to a live SQLite database.
- `introspect` — reads an existing database back into snapshot form.
- `KitError` with actionable messages.

## Usage

```ts
import { generate, migrate, push } from "@zyraxon-ai/own-drizzle-kit"
import * as schema from "./schema.ts"

const generated = await generate({ schema, out: "./drizzle", dialect: "sqlite" })
console.log(generated.statements)

await migrate({ path: "./drizzle", client: db })
```

## API

| Export | Purpose |
|---|---|
| `buildSnapshot`, `snapshotTable`, `SchemaSnapshot`, `TableSnapshot`, `ColumnSnapshot` | Snapshots |
| `diffSnapshots`, `MigrationStatement` | Diffing |
| `generate`, `GenerateResult` | Migration generation |
| `migrate`, `push`, `PushResult` | Applying migrations |
| `introspect`, `KitError` | Introspection/errors |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

7 tests generate migrations from real schemas and apply them to real SQLite databases, including introspection round trips.
