# @zyraxon-ai/own-cloudflare-sdk

Replaces [`cloudflare`](https://www.npmjs.com/package/cloudflare) · zero runtime dependencies · 15 Bun tests

Cloudflare API v4 client: accounts, zones, DNS (including batch), Workers scripts/routes/subdomain, KV, R2, Pages and pagination.

## Why this exists

`cloudflare` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- Bearer-token or email+key auth with a single `request()` escape hatch
- Namespaced resources: `accounts()`, `zones()`, `dns()`, `workers()`, `kv()`, `r2()`, `pages()`
- Batch DNS record create/update/delete with per-record results
- Cursor pagination helper, rate-limit aware retries honouring `retry-after`, typed `CloudflareApiError` with `errors[]`

## Usage

```ts
import { CloudflareClient } from "@zyraxon-ai/own-cloudflare-sdk";

const cf = new CloudflareClient({ apiToken: process.env.CLOUDFLARE_API_TOKEN!, accountId: "acc" });
const zones = await cf.zones().list({ name: "zyraxon.ai" });
await cf.dns().records.create(zones[0]!.id, { type: "A", name: "api.zyraxon.ai", content: "203.0.113.10", proxied: true });

for await (const page of cf.paginate("/zones", { per_page: 50 })) console.log(page.length);
```

## API surface

- `CloudflareClient` — `request`, `paginate`, `accounts`, `zones`, `dns`, `workers`, `kv`, `r2`, `pages`
- `CloudflareApiError`, `CloudflareResponse`, `WorkerUpload`, `WorkerBinding`

## Testing

```bash
bun test        # 15 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

R2 object bodies and Pages deployments use the documented endpoints but multipart R2 uploads are not implemented.
