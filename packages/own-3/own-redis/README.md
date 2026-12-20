# @zyraxon-ai/own-redis

Redis client: RESP2/RESP3 codec, TCP pipelining, AUTH/HELLO/SELECT, pub/sub, MULTI/EXEC, blocking commands, reconnects, plus an Upstash REST client with retries and a JSON cache with single-flight protection.

Part of the ZYRAXON own-stack (`packages/own-3`, group `3-persistence-native`). Zero third-party runtime dependencies — only Node/Bun built-ins and other `@zyraxon-ai/own-*` packages.

## Install

```json
{ "dependencies": { "@zyraxon-ai/own-redis": "workspace:*" } }
```

## Usage

```ts
import { RedisCache, RedisClient, createUpstashClient } from "@zyraxon-ai/own-redis"

const client = await RedisClient.connect({ host: "127.0.0.1", port: 6379 })
await client.set("user:1", JSON.stringify({ name: "Ada" }), { ex: 60 })
const results = await client.pipeline().get("user:1").incr("hits").exec()
const unsubscribe = await client.subscribe("events", (message) => console.log(message.payload))

const cache = new RedisCache(client, { ttl: 30, prefix: "app:" })
const profile = await cache.wrap("profile:1", () => loadProfile(1))

// Serverless: Upstash REST transport
const rest = createUpstashClient({ url: process.env.UPSTASH_URL!, token: process.env.UPSTASH_TOKEN! })
await rest.set("k", "v", { ex: 30 })
```

## Scripts

```bash
bun test          # real code paths, no mocks
bun run typecheck # tsgo --noEmit, standalone
```

## Design notes

- Structured errors (`DbError` from `@zyraxon-ai/own-db`) with stable codes, categories and retryability.
- Metrics counters/histograms exposed via `metrics()`/`metricsSnapshot()`.
- Every public entry point is typed; no `any` in the public surface.
