# @zyraxon-ai/own-upstash-redis

Replaces [`@upstash/redis`](https://www.npmjs.com/package/@upstash/redis) · zero runtime dependencies · 14 Bun tests

Upstash Redis REST client: single commands, pipelines, MULTI, JSON commands, SCAN iteration, key namespacing and a fixed-window rate limiter.

## Why this exists

`@upstash/redis` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- JSON encoding on write and recursive decoding on read (strings, lists, hashes, sorted sets), with an escape hatch via `automaticDeserialization: false`
- `pipeline()` and `multi()` post batched command arrays and surface per-command errors as `RedisPipelineError`
- Command surface: get/set(+EX/PX/NX/XX), del, exists, incr/incrBy, expire/ttl, hset/hget/hgetall/hdel, lpush/lrange, sadd/smembers, zadd/zrange, scan/keys, flushdb, `json.*`
- `RateLimiter` implements a fixed window with `INCR`+`EXPIRE` in one pipeline and returns `remaining`/`reset`/`retryAfter`
- Retries on 429/5xx with `retry-after` support and typed `RedisError`

## Usage

```ts
import { Redis, RateLimiter } from "@zyraxon-ai/own-upstash-redis";

const redis = new Redis({ url: process.env.UPSTASH_URL!, token: process.env.UPSTASH_TOKEN!, namespace: "app:" });
await redis.set("session:1", { user: "ada" }, { ex: 3600 });

const limiter = new RateLimiter({ redis, limit: 100, windowSeconds: 60 });
const { success, remaining } = await limiter.limit("user-1");
```

## Testing

```bash
bun test        # 14 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

No pub/sub, Lua scripting or blocking commands (they are not available over the REST API); rate limiting is fixed-window, not sliding.
