# @zyraxon-ai/own-drizzle

Replaces `drizzle-orm`. Typed schema definitions, SQL expression builders and a query builder for
SQLite/Postgres-style dialects, including relational queries and DDL generation.

## Features

- Schema — `sqliteTable`, `integer`, `text`, `real`, `blob`, `numeric`, `boolean`, `timestamp`, `json`, `customType`, indexes and `relations()`.
- Operators — `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `like`, `ilike`, `inArray`, `notInArray`, `between`, `isNull`, `isNotNull`, `exists`, `and`, `or`, `not`.
- Aggregates/functions — `count`, `sum`, `avg`, `min`, `max`, `upper`, `lower`, `length`, `concat`, `coalesce`, `asc`, `desc`, `sql` templates with `toSQL`.
- Builders — `db.select().from().where().orderBy().limit().offset()`, `insert().values().returning()`, `update().set()`, `delete()`; `db.query.users.findMany({ with })` relational loading.
- DDL — `createTableSQL`, `createIndexSQL`; `sqliteExecutor` adapter for `@zyraxon-ai/own-sql-sqlite`.
- Typed inference — `InferSelect`, `InferInsert`, `DrizzleError`, `NotFoundError`.

## Usage

```ts
import { eq, integer, sqliteTable, text } from "@zyraxon-ai/own-drizzle"
import { SqliteClient } from "@zyraxon-ai/own-sql-sqlite"
import { drizzle } from "@zyraxon-ai/own-drizzle"

const users = sqliteTable("users", {
  id: integer("id").primaryKey(),
  email: text("email").notNull().unique(),
})

const db = drizzle(SqliteClient.open("app.db"))
const rows = await db.select().from(users).where(eq(users.email, "ada@example.com")).all()
```

## API

| Export | Purpose |
|---|---|
| `drizzle`, `DrizzleDatabase`, `sqliteExecutor` | Database entry points |
| `sqliteTable`, `integer`, `text`, `real`, `blob`, `numeric`, `boolean`, `timestamp`, `json`, `customType`, `relations` | Schema |
| `eq`, `and`, `or`, `inArray`, `between`, `like`, `isNull`, `sql`, `count`, `sum`, `avg` | Expressions |
| `SelectBuilder`, `InsertBuilder`, `UpdateBuilder`, `DeleteBuilder` | Query builders |
| `createTableSQL`, `createIndexSQL` | DDL |
| `InferSelect`, `InferInsert`, `DrizzleError`, `NotFoundError`, `InvalidArgumentError` | Types/errors |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

11 tests execute real SQL against SQLite through the executor adapter, covering joins, relations, aggregates and DDL.
