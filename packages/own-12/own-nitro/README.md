# @zyraxon-ai/own-nitro

Replaces [`nitro`](https://www.npmjs.com/package/nitro) · zero runtime dependencies · 17 Bun tests

Nitro-style server framework: H3-compatible event objects, a radix router, storage drivers with cached functions and stale-while-revalidate.

## Why this exists

`nitro` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- `H3Event` with query/params/body parsing, header helpers, cookies and `send`/`json`/`error` responses
- Router with static, parameter (`:id`) and wildcard (`**`) segments, method matching and middleware
- Storage: memory and filesystem drivers sharing one interface, TTL support, `createStorage` and `cachedFunction`
- `cachedFunction` with TTL, stale-while-revalidate, in-flight de-duplication and hit/miss/stale statistics

## Usage

```ts
import { createApp, createRouter, createStorage, cachedFunction } from "@zyraxon-ai/own-nitro";

const storage = createStorage({ driver: "memory" });
const loadUser = cachedFunction(async (id: string) => fetchUser(id), {
  storage,
  key: "user",
  maxAge: 60_000,
  staleWhileRevalidate: 30_000,
});

const router = createRouter().get("/users/:id", async (event) => loadUser(event.context.params.id));
const app = createApp(router);
export default { fetch: (request: Request) => app.handle(request) };
```

## API surface

- `H3Event`, `createApp`, `createRouter`, `defineEventHandler`, `readBody`, `getQuery`, `setCookie`, `getCookie`
- `createStorage`, `memoryDriver`, `fsDriver`, `cachedFunction`
- `NitroError`, `createError`, `isError`

## Testing

```bash
bun test        # 17 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

No auto-imports, prerendering or provider presets; the app exposes `handle(Request)` so it can run under Bun or Workers.
