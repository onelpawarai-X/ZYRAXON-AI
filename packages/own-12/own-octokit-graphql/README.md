# @zyraxon-ai/own-octokit-graphql

Replaces [`@octokit/graphql`](https://www.npmjs.com/package/@octokit/graphql) · zero runtime dependencies · 9 Bun tests

GitHub GraphQL client with partial-data errors, retries, rate-limit metadata and cursor pagination.

## Why this exists

`@octokit/graphql` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- `graphql(query, variables)` with function-based auth and custom fetch
- `GraphqlResponseError` keeps `errors`, `data`, `status` and the original request for partial responses
- Retries 429/5xx honouring `retry-after`; invalid JSON is reported as a `PARSE` error
- `graphql.rateLimit()` exposes limit/remaining/used/reset/cost/resource from the body or headers
- `graphql.paginate()` walks `pageInfo { hasNextPage endCursor }` connections with `maxPages`

## Usage

```ts
import { createGraphql } from "@zyraxon-ai/own-octokit-graphql";

const graphql = createGraphql({ auth: process.env.GITHUB_TOKEN! });
const data = await graphql<{ viewer: { login: string } }>("query { viewer { login } }");

for await (const nodes of graphql.paginate("query($cursor: String) { search(after: $cursor) { nodes { id } pageInfo { hasNextPage endCursor } } }")) {
  console.log(nodes);
}
```

## Testing

```bash
bun test        # 9 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

No query cost estimation before sending; pagination assumes a single connection per query.
