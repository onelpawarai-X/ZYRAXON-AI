# @zyraxon-ai/own-sst

Replaces [`sst`](https://www.npmjs.com/package/sst) · zero runtime dependencies · 16 Bun tests

Infrastructure layer: `defineConfig`, App/Stack/Resource modelling, outputs and bindings, dependency-ordered deploys with retries, rollback and a Cloudflare provider.

## Why this exists

`sst` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- Declarative `SstConfig` plus an imperative `App`/`Stack`/`Resource` API with logical names namespaced by stage
- Sensitive outputs are masked by default; `workerBindings` flattens bindings across stacks and rejects duplicates
- `deploymentOrder` performs a topological sort with cycle and missing-dependency detection
- `deployStack` retries transient provider errors and rolls back resources created before a failure
- `cloudflareProvider` maps `kv_namespace`, `r2_bucket`, `d1_database`, `queue`, `dns_record` and `worker_script` onto Cloudflare API calls, with a dry-run mode

## Usage

```ts
import { defineConfig, appFromConfig, deployStack, cloudflareProvider } from "@zyraxon-ai/own-sst";
import { CloudflareClient } from "@zyraxon-ai/own-cloudflare-sdk";

const config = defineConfig({
  app: { name: "zyraxon", stage: process.env.SST_STAGE ?? "dev" },
  stacks: {
    data: { resources: { cache: { type: "kv_namespace" }, db: { type: "d1_database", dependsOn: ["cache"] } } },
  },
});

const app = appFromConfig(config);
const client = new CloudflareClient({ apiToken: process.env.CLOUDFLARE_API_TOKEN!, accountId: "acc" });
const result = await deployStack({ app, provider: cloudflareProvider({ client }) });
```

## API surface

- `defineConfig`, `appFromConfig`, `App`, `Stack`, `Resource`, `workerBindings`
- `deploymentOrder`, `deployStack`, `DeployEvent`, `DeployError`
- `cloudflareProvider`, `ResourceProvider`, `ProviderContext`

## Testing

```bash
bun test        # 16 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

No state file or drift detection yet — deploys are create-only and rollback covers resources created in the same run.
