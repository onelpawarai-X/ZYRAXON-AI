# @zyraxon-ai/own-athena

Replaces [`@aws-sdk/client-athena`](https://www.npmjs.com/package/@aws-sdk/client-athena) · zero runtime dependencies · 15 Bun tests

Athena client that runs queries, polls execution state, pages through results and casts rows using the declared column metadata.

## Why this exists

`@aws-sdk/client-athena` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- `startQueryExecution`, `getQueryExecution`, `waitForQuery` with bounded backoff and terminal-state detection
- `getQueryResults` with header-row skipping, `NextToken` pagination and typed column casting (int/bigint/double/boolean/timestamp/json)
- `paginateQueryResults` async generator that streams rows page by page
- Batch operations: `batchGetQueryExecution`, `stopQueryExecution`, `listQueryExecutions` with pagination
- Query statistics and `ResultConfiguration` mapping (bytes scanned, engine time, output location, encryption)

## Usage

```ts
import { AthenaClient } from "@zyraxon-ai/own-athena";

const athena = new AthenaClient({ region: "eu-west-1", workGroup: "primary" });
const { queryExecutionId } = await athena.startQueryExecution({
  queryString: "select id, name from users limit 10",
  resultConfiguration: { outputLocation: "s3://athena-results/own-12/" },
});

await athena.waitForQuery(queryExecutionId!);
for await (const page of athena.paginateQueryResults({ queryExecutionId, cast: true })) {
  console.log(page.rows);
}
```

## API surface

- `AthenaClient` — `startQueryExecution`, `getQueryExecution`, `getQueryResults`, `paginateQueryResults`, `waitForQuery`
- `batchGetQueryExecution`, `stopQueryExecution`, `listQueryExecutions`
- `castRow`, `mapStatistics`, `mapResultConfiguration`, `AthenaError`

## Testing

```bash
bun test        # 15 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

Work-group management (`createWorkGroup` et al.) is out of scope; `waitForQuery` polls rather than using long-poll APIs.
