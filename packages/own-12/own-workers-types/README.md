# @zyraxon-ai/own-workers-types

Replaces [`@cloudflare/workers-types`](https://www.npmjs.com/package/@cloudflare/workers-types) · zero runtime dependencies · 21 Bun tests

Workers runtime types plus the helpers that usually get re-written per project: env validation, routing, cron parsing, queue batching, memory KV and response utilities.

## Why this exists

`@cloudflare/workers-types` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- Ambient-compatible interfaces: `KVNamespace`, `R2Bucket`, `D1Database`, `Fetcher`, `Queue`, `ExecutionContext`, `ExportedHandler`
- `validateEnv` with a declarative schema (string/number/boolean/url, optional rules) and aggregated `EnvValidationError`
- `WorkerRouter` with path parameters, method matching, middleware-style handlers and 405/404 handling
- `parseCron`/`nextCronTime` for 5-field cron expressions, `consumeQueueBatch` with retry/dead-letter accounting
- Response helpers (`json`, `text`, `html`, `redirect`, `noContent`, `httpError`) and `createMemoryKV` for tests

## Usage

```ts
import { defineWorker, validateEnv, WorkerRouter, json } from "@zyraxon-ai/own-workers-types";

const router = new WorkerRouter()
  .get("/health", () => json({ ok: true }))
  .get("/users/:id", ({ params }) => json({ id: params.id }));

export default defineWorker({
  fetch(request, env) {
    const config = validateEnv(env, { API_URL: "url", DEBUG: { optional: true, type: "boolean" } });
    void config;
    return router.handle(request);
  },
});
```

## API surface

- Types: `KVNamespace`, `R2Bucket`, `D1Database`, `Fetcher`, `QueueMessage`, `MessageBatch`, `ExecutionContext`, `ExportedHandler`
- `validateEnv`, `EnvSchema`, `EnvValidationError`, `createMemoryKV`
- `WorkerRouter`, `RouteContext`, `defineWorker`, `consumeQueueBatch`
- `parseCron`, `nextCronTime`, `json`, `text`, `html`, `redirect`, `noContent`, `httpError`, `cfProperties`

## Testing

```bash
bun test        # 21 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

These are structural types for local development and tests; production Workers still compile against Cloudflare's generated `worker-configuration.d.ts`.
