# @zyraxon-ai/own-planetscale

Replaces [`@planetscale/database`](https://www.npmjs.com/package/@planetscale/database) · zero runtime dependencies · 9 Bun tests

PlanetScale serverless driver over the `psdb.v1alpha1.Database` HTTP API, with typed row casting, interactive transactions, retries and a read-only guard.

## Why this exists

`@planetscale/database` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- `execute(sql, args)` decodes base64 row values and casts by MySQL field type (ints, bigints as `BigInt` beyond 2^53, floats, JSON, dates, nulls)
- Interactive transactions: `BeginTransaction` → signed session → `Commit`/`Rollback`, with auto-rollback when the callback throws
- Retries on 429/5xx honouring `retry-after`, plus timeouts via `AbortSignal`
- `readOnly` mode rejects write statements before any network call; `castValue` is exported for custom drivers
- Typed `PlanetScaleError` carrying code/status and `retryable`

## Usage

```ts
import { createClient } from "@zyraxon-ai/own-planetscale";

const db = createClient({ host: "aws-eu-west-1.psdb.cloud", username: process.env.PS_USER!, password: process.env.PS_PASS! });
const { rows } = await db.execute<{ id: number; name: string }>("select id, name from users where id = ?", [1]);

await db.transaction(async (tx) => {
  await tx.execute("insert into audit (event) values (?)", ["login"]);
});
```

## Testing

```bash
bun test        # 9 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

No prepared-statement caching or `psdb.v1alpha1` cursor streaming; `execute` returns the full row set per call.
