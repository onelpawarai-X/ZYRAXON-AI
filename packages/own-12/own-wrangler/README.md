# @zyraxon-ai/own-wrangler

Replaces [`wrangler`](https://www.npmjs.com/package/wrangler) · zero runtime dependencies · 25 Bun tests

Deploy layer for Workers: TOML/JSONC config parsing, environment merging, binding extraction, type generation, module upload with route sync, secrets, D1 and KV helpers, plus a CLI.

## Why this exists

`wrangler` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- Dependency-free TOML parser (tables, arrays of tables, dotted keys, inline tables, multi-line strings) and a JSONC reader
- `loadConfig` → `resolveEnvironment` → `extractBindings` → `generateTypes` pipeline mirroring Wrangler semantics
- `deploy` uploads the module graph with bindings/compat date, creates missing routes, refuses to steal routes from other scripts and can prune stale ones
- Secrets (`putSecret`/`listSecrets`/`deleteSecret`), D1 `executeD1`, KV `kvList`/`kvGet`/`kvPut`/`kvDelete`
- CLI: `deploy --dry-run`, `types --out`, `secret:put`, `d1:execute`, `kv:list` with injectable client and file reader

## Usage

```ts
import { loadConfig, deploy, generateTypes } from "@zyraxon-ai/own-wrangler";
import { CloudflareClient } from "@zyraxon-ai/own-cloudflare-sdk";

const config = await loadConfig({ path: "wrangler.toml" });
await Bun.write("worker-configuration.d.ts", generateTypes(config));

const client = new CloudflareClient({ apiToken: process.env.CLOUDFLARE_API_TOKEN!, accountId: config.account_id });
const summary = await deploy({ config, environment: "staging", client });
console.log(summary.routes.created);
```

## API surface

- `loadConfig`, `validateConfig`, `resolveEnvironment`, `extractBindings`, `generateTypes`, `collectModules`, `parseToml`, `parseJsonc`
- `deploy`, `putSecret`, `listSecrets`, `deleteSecret`, `executeD1`, `kvList`, `kvGet`, `kvPut`, `kvDelete`
- `runCli`, `parseArgs`, `DeployClient`, `ConfigError`, `DeployError`, `TomlParseError`

## Testing

```bash
bun test        # 25 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

No `dev` command (use `@zyraxon-ai/own-vite-cloudflare`), no Durable Object migrations, and `wrangler.toml` support is limited to the documented subset.
