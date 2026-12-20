# @zyraxon-ai/own-octokit-rest

Replaces [`@octokit/rest`](https://www.npmjs.com/package/@octokit/rest) · zero runtime dependencies · 14 Bun tests

GitHub REST client with route templating, retries, secondary-rate-limit handling, ETag caching, `Link` pagination, hooks and typed errors.

## Why this exists

`@octokit/rest` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- `request("GET /repos/{owner}/{repo}", params)` splits path/query/body automatically; `rest.repos.get(...)` etc. are generated from the endpoint map
- Retries 5xx, 429 and secondary rate limits, honouring `retry-after` and `x-ratelimit-reset`
- Conditional requests: ETags are cached and 304s replay the stored payload (`clearCache()` to reset)
- `paginate()` async generator follows `Link rel=next`, with `per_page=100` by default
- `before`/`after`/`error` hooks (header mutations propagate), function-based auth for rotating tokens, typed `RequestError` with `documentationUrl`

## Usage

```ts
import { createOctokit } from "@zyraxon-ai/own-octokit-rest";

const octokit = createOctokit({ auth: process.env.GITHUB_TOKEN! });

const { data: repo } = await octokit.rest.repos.get({ owner: "zyraxon", repo: "api" });
await octokit.request("POST /repos/{owner}/{repo}/issues", { owner: "zyraxon", repo: "api", title: "Bug" });

for await (const page of octokit.paginate("GET /repos/{owner}/{repo}/issues", { owner: "zyraxon", repo: "api" })) {
  console.log(page.length);
}
```

## API surface

- `Octokit`, `createOctokit`, `ENDPOINTS`, `parseNextLink`
- `RequestError`, `Response`, `OctokitOptions`, `Hooks`, `HookContext`

## Testing

```bash
bun test        # 14 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

`rest.*` covers the endpoints in `ENDPOINTS` (repos, issues, pulls, git, actions, checks, apps, search); anything else goes through `request()`.
