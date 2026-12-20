# own-12 — Cloud & DevOps stack

Self-owned replacements for the AWS, Azure, Cloudflare, PlanetScale, Upstash, mDNS and GitHub platform SDKs. Twenty packages, zero external runtime dependencies, real Bun tests against in-process protocol servers and fake APIs.

```bash
for d in packages/own-12/*/; do (cd "$d" && bun test); done      # 397 tests
for d in packages/own-12/*/; do (cd "$d" && bun run typecheck); done
```

(The repo's `bunfig.toml` blocks running tests from the repository root, so run them per package.)

## Package map

| Replaced package | Own package | Highlights |
|---|---|---|
| `@aws-sdk/client-sts` | [`own-sts`](./own-sts) | SigV4, assume-role, credential chain, IMDSv2 |
| `@aws-sdk/client-s3` | [`own-s3`](./own-s3) | Objects, ranges, multipart, presigned URLs, pagination |
| `@aws-sdk/client-athena` | [`own-athena`](./own-athena) | Query lifecycle, result paging, typed casting |
| `@aws-sdk/client-firehose` | [`own-firehose`](./own-firehose) | Batched puts, partial-failure retries, stream lifecycle |
| `@azure/identity` | [`own-azure-identity`](./own-azure-identity) | Secret/cert/managed identity/CLI/device code, chained creds |
| `@azure/storage-blob` | [`own-azure-blob`](./own-azure-blob) | Shared Key, SAS, block blobs, ranged streaming |
| `@cloudflare/workers-types` | [`own-workers-types`](./own-workers-types) | Runtime types, env validation, router, cron, queues |
| `cloudflare` | [`own-cloudflare-sdk`](./own-cloudflare-sdk) | API v4: DNS, Workers, KV, R2, Pages, pagination |
| `wrangler` | [`own-wrangler`](./own-wrangler) | TOML/JSONC config, deploy, routes, secrets, D1, KV, CLI |
| `nitro` | [`own-nitro`](./own-nitro) | H3 events, router, storage, stale-while-revalidate cache |
| `sst` | [`own-sst`](./own-sst) | App/Stack/Resource, ordered deploy, rollback, CF provider |
| `@cloudflare/vite-plugin` | [`own-vite-cloudflare`](./own-vite-cloudflare) | Worker dev server, bindings, SPA assets, build manifest |
| `@planetscale/database` | [`own-planetscale`](./own-planetscale) | HTTP driver, typed rows, transactions, retries |
| `@upstash/redis` | [`own-upstash-redis`](./own-upstash-redis) | Commands, pipelines, MULTI, JSON, rate limiter |
| `bonjour-service` | [`own-bonjour`](./own-bonjour) | DNS wire codec, responder, browser, TTL expiry |
| `@octokit/rest` | [`own-octokit-rest`](./own-octokit-rest) | Route templates, ETags, pagination, hooks, retries |
| `@octokit/graphql` | [`own-octokit-graphql`](./own-octokit-graphql) | Partial-data errors, rate limits, cursor pagination |
| `@octokit/auth-app` | [`own-octokit-auth-app`](./own-octokit-auth-app) | RS256 JWTs, cached installation tokens |
| `@octokit/auth-oauth-device` | [`own-octokit-auth-oauth-device`](./own-octokit-auth-oauth-device) | Device flow, slow_down, refresh, revoke |
| `@octokit/webhooks-types` | [`own-octokit-webhooks-types`](./own-octokit-webhooks-types) | Payload types, signature verification, dispatch |

## Cross-cutting guarantees

- **Typed everywhere** — every client returns typed results and throws a package-specific error class carrying status/code/request metadata.
- **Retries with backoff** — 429/5xx/throttling are retried with jitter and `retry-after`/`x-ratelimit-reset` awareness; retry budgets are configurable per client.
- **Pagination as async iterators** — S3, Athena, Cloudflare, GitHub REST/GraphQL, KV and mDNS browsing all expose `for await` pagination.
- **Streaming and ranges** — S3/Blob ranged downloads, Firehose batching, mDNS packet streaming, Worker asset responses.
- **Security** — SigV4 canonicalisation, Shared Key SAS signing, timing-safe webhook HMAC comparison, read-only database guard, secrets never logged, JWT signing with `node:crypto`.
- **Metrics** — `own-sts`/`own-s3`/`own-athena`/`own-firehose` accept a `Metrics` sink; the Redis and Cloudflare clients expose retry/rate-limit metadata.

## Testing approach

No mocks of our own code: each suite starts a real in-process HTTP/UDP server (`Bun.serve`, `Bun.udpSocket`) or a filesystem fixture, then exercises the client end to end. AWS suites run against a fake S3/STS/Athena/Firehose endpoint that validates SigV4 signatures; Azure suites verify Shared Key and SAS signatures independently; GitHub suites run against a fake REST/GraphQL/OAuth server; the Workers suite runs a real worker module in-process.

## Known gaps

- AWS: no `selectObjectContent`, no S3 event notifications, no Athena work-group CRUD, S3 multipart uses sequential parts per upload call (concurrency is at the `upload()` helper level).
- Azure: append/page blobs and Data Lake Gen2 are not implemented.
- Cloudflare: R2 multipart uploads and Pages deployment are not implemented; `wrangler` has no Durable Object migrations or `dev` command.
- SST: create-only deploys, no state file or drift detection.
- GitHub: `rest.*` covers the endpoint map only; the GraphQL client does not estimate query cost.
- mDNS: no NSEC records or probe/conflict resolution loop.
