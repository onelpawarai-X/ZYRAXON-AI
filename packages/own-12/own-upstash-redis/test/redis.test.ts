// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { RateLimiter, Redis, RedisError, RedisPipelineError } from "../src/client";

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

interface Call {
  path: string;
  command: unknown;
  authorization: string | null;
}

/** In-memory Redis subset served over the Upstash REST shape. */
function startRedis(options: { failFirst?: number } = {}) {
  const store = new Map<string, string>();
  const ttls = new Map<string, number>();
  const calls: Call[] = [];
  let failures = options.failFirst ?? 0;

  const run = (args: unknown[]): { result?: unknown; error?: string } => {
    const [rawCommand, ...rest] = args.map((arg) => String(arg));
    const command = rawCommand!.toUpperCase();
    switch (command) {
      case "GET":
        return { result: store.get(rest[0]!) ?? null };
      case "SET":
        store.set(rest[0]!, rest[1]!);
        return { result: "OK" };
      case "DEL": {
        let removed = 0;
        for (const key of rest) if (store.delete(key)) removed += 1;
        return { result: removed };
      }
      case "EXISTS":
        return { result: rest.filter((key) => store.has(key)).length };
      case "INCR": {
        const next = Number(store.get(rest[0]!) ?? "0") + 1;
        store.set(rest[0]!, String(next));
        return { result: next };
      }
      case "INCRBY": {
        const next = Number(store.get(rest[0]!) ?? "0") + Number(rest[1]);
        store.set(rest[0]!, String(next));
        return { result: next };
      }
      case "EXPIRE":
        ttls.set(rest[0]!, Date.now() + Number(rest[1]) * 1000);
        return { result: 1 };
      case "TTL":
        return { result: ttls.has(rest[0]!) ? Math.round((ttls.get(rest[0]!)! - Date.now()) / 1000) : -1 };
      case "HSET": {
        const key = rest[0]!;
        const hash = JSON.parse(store.get(key) ?? "{}") as Record<string, string>;
        for (let index = 1; index < rest.length; index += 2) hash[rest[index]!] = rest[index + 1]!;
        store.set(key, JSON.stringify(hash));
        return { result: 1 };
      }
      case "HGETALL": {
        const raw = store.get(rest[0]!);
        return { result: raw ? JSON.parse(raw) : null };
      }
      case "LPUSH": {
        const key = rest[0]!;
        const list = JSON.parse(store.get(key) ?? "[]") as string[];
        list.unshift(...rest.slice(1).reverse());
        store.set(key, JSON.stringify(list));
        return { result: list.length };
      }
      case "LRANGE": {
        const list = JSON.parse(store.get(rest[0]!) ?? "[]") as string[];
        const start = Number(rest[1]);
        const stop = Number(rest[2]);
        return { result: list.slice(start, stop === -1 ? undefined : stop + 1) };
      }
      case "SADD": {
        const key = rest[0]!;
        const set = new Set(JSON.parse(store.get(key) ?? "[]") as string[]);
        const before = set.size;
        for (const member of rest.slice(1)) set.add(member);
        store.set(key, JSON.stringify([...set]));
        return { result: set.size - before };
      }
      case "SMEMBERS":
        return { result: JSON.parse(store.get(rest[0]!) ?? "[]") };
      case "ZADD": {
        const key = rest[0]!;
        const sorted = JSON.parse(store.get(key) ?? "[]") as Array<{ score: number; member: string }>;
        for (let index = 1; index < rest.length; index += 2) {
          sorted.push({ score: Number(rest[index]), member: rest[index + 1]! });
        }
        sorted.sort((a, b) => a.score - b.score);
        store.set(key, JSON.stringify(sorted));
        return { result: 1 };
      }
      case "ZRANGE": {
        const sorted = JSON.parse(store.get(rest[0]!) ?? "[]") as Array<{ score: number; member: string }>;
        const start = Number(rest[1]);
        const stop = Number(rest[2]);
        const withScores = rest.includes("WITHSCORES");
        const ordered = rest.includes("REV") ? [...sorted].reverse() : sorted;
        const slice = ordered.slice(start, stop === -1 ? undefined : stop + 1);
        return { result: withScores ? slice.flatMap((entry) => [entry.member, String(entry.score)]) : slice.map((entry) => entry.member) };
      }
      case "SCAN": {
        const cursor = Number(rest[0]);
        const matchIndex = rest.indexOf("MATCH");
        const pattern = matchIndex >= 0 ? rest[matchIndex + 1]! : "*";
        const regex = new RegExp(`^${pattern.replace(/\*/g, ".*")}$`);
        const keys = [...store.keys()].filter((key) => regex.test(key));
        const page = keys.slice(cursor, cursor + 2);
        const next = cursor + 2 >= keys.length ? 0 : cursor + 2;
        return { result: [String(next), page] };
      }
      case "FLUSHDB":
        store.clear();
        return { result: "OK" };
      case "JSON.SET":
        store.set(rest[0]!, rest[2]!);
        return { result: "OK" };
      case "JSON.GET":
        return { result: store.get(rest[0]!) ?? null };
      case "JSON.DEL":
        store.delete(rest[0]!);
        return { result: 1 };
      case "FAIL":
        return { error: "ERR synthetic failure" };
      default:
        return { error: `ERR unknown command '${command}'` };
    }
  };

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const body = JSON.parse((await request.text()) || "null") as unknown;
      calls.push({ path: url.pathname, command: body, authorization: request.headers.get("authorization") });
      if (failures > 0) {
        failures -= 1;
        return new Response(JSON.stringify({ error: "upstream unavailable" }), { status: 503 });
      }
      if (url.pathname === "/pipeline" || url.pathname === "/multi") {
        return Response.json((body as unknown[][]).map((command) => run(command)));
      }
      return Response.json(run(body as unknown[]));
    },
  });
  servers.push(server);

  return {
    calls,
    store,
    redis: new Redis({
      url: `http://127.0.0.1:${server.port}`,
      token: "token-1",
      namespace: "app:",
      retry: { attempts: 3, baseDelayMs: 1 },
    }),
  };
}

describe("commands", () => {
  test("JSON-encodes writes and decodes reads with the namespace applied", async () => {
    const { redis, calls, store } = startRedis();
    expect(await redis.set("user:1", { name: "ada", roles: ["admin"] })).toBe("OK");
    expect(store.get("app:user:1")).toBe('{"name":"ada","roles":["admin"]}');
    expect(await redis.get<{ name: string; roles: string[] }>("user:1")).toEqual({ name: "ada", roles: ["admin"] });
    expect(calls[0]!.authorization).toBe("Bearer token-1");
    expect(calls[0]!.command).toEqual(["SET", "app:user:1", '{"name":"ada","roles":["admin"]}']);
  });

  test("set options append EX/NX", async () => {
    const { redis, calls } = startRedis();
    await redis.set("k", "v", { ex: 60, nx: true });
    expect(calls[0]!.command).toEqual(["SET", "app:k", "v", "EX", 60, "NX"]);
  });

  test("raw string values survive a round trip", async () => {
    const { redis } = startRedis();
    await redis.set("plain", "not-json");
    expect(await redis.get<string>("plain")).toBe("not-json");
  });

  test("hashes, lists, sets and sorted sets", async () => {
    const { redis } = startRedis();
    await redis.hset("session:1", { user: "ada", role: "admin" });
    expect(await redis.hgetall<Record<string, string>>("session:1")).toEqual({ user: "ada", role: "admin" });
    await redis.lpush("queue", { id: 1 }, { id: 2 });
    expect(await redis.lrange("queue", 0, -1)).toEqual([{ id: 2 }, { id: 1 }]);
    await redis.sadd("tags", "a", "b", "a");
    expect((await redis.smembers("tags")).sort()).toEqual(["a", "b"]);
    await redis.zadd("board", [
      { score: 10, member: "ada" },
      { score: 5, member: "bob" },
    ]);
    expect(await redis.zrange("board", 0, -1)).toEqual(["bob", "ada"]);
    expect(await redis.zrange("board", 0, -1, { rev: true, withScores: true })).toEqual(["ada", 10, "bob", 5]);
  });

  test("counters and TTL", async () => {
    const { redis } = startRedis();
    expect(await redis.incr("hits")).toBe(1);
    expect(await redis.incrBy("hits", 4)).toBe(5);
    await redis.expire("hits", 30);
    expect(await redis.ttl("hits")).toBeGreaterThan(25);
  });

  test("scans keys with cursors", async () => {
    const { redis } = startRedis();
    for (const key of ["a:1", "a:2", "a:3", "b:1"]) await redis.set(key, 1);
    const seen: string[] = [];
    for await (const page of redis.keys("app:a:*")) seen.push(...page);
    expect(seen.sort()).toEqual(["app:a:1", "app:a:2", "app:a:3"]);
  });

  test("JSON commands", async () => {
    const { redis } = startRedis();
    await redis.json.set("doc", "$", { title: "hello" });
    expect(await redis.json.get<{ title: string }>("doc")).toEqual({ title: "hello" });
    expect(await redis.json.del("doc")).toBe(1);
    expect(await redis.json.get("doc")).toBeNull();
  });
});

describe("pipelines and errors", () => {
  test("pipeline posts every command once and returns decoded results", async () => {
    const { redis, calls } = startRedis();
    const results = await redis.pipeline<number>([
      ["INCR", "app:counter"],
      ["INCR", "app:counter"],
    ]);
    expect(results).toEqual([1, 2]);
    expect(calls[0]!.path).toBe("/pipeline");
    expect((calls[0]!.command as unknown[]).length).toBe(2);
  });

  test("multi runs atomically", async () => {
    const { redis, calls } = startRedis();
    const results = await redis.multi<string | number>([
      ["SET", "app:x", "1"],
      ["GET", "app:x"],
    ]);
    expect(results).toEqual(["OK", 1]);
    expect(calls[0]!.path).toBe("/multi");
  });

  test("surfaces command errors from pipelines", async () => {
    const { redis } = startRedis();
    const error = (await redis.pipeline([["FAIL"]]).catch((e) => e)) as RedisPipelineError;
    expect(error).toBeInstanceOf(RedisPipelineError);
    expect(error.message).toContain("synthetic failure");
  });

  test("retries 5xx responses", async () => {
    const { redis, calls } = startRedis({ failFirst: 1 });
    expect(await redis.incr("retry")).toBe(1);
    expect(calls).toHaveLength(2);
  });

  test("maps HTTP failures and validates configuration", async () => {
    const server = Bun.serve({ port: 0, fetch: () => new Response("nope", { status: 400 }) });
    servers.push(server);
    const redis = new Redis({ url: `http://127.0.0.1:${server.port}`, token: "t" });
    const error = (await redis.get("x").catch((e) => e)) as RedisError;
    expect(error).toBeInstanceOf(RedisError);
    expect(error.status).toBe(400);
    expect(() => new Redis({ url: "", token: "t" })).toThrow(/url is required/);
    expect(() => new Redis({ url: "https://x", token: "" })).toThrow(/token is required/);
  });
});

describe("rate limiter", () => {
  test("allows up to the limit then rejects with retryAfter", async () => {
    const { redis } = startRedis();
    let now = 1_700_000_000_000;
    const limiter = new RateLimiter({ redis, limit: 2, windowSeconds: 60, now: () => now, prefix: "rl" });

    expect(await limiter.limit("user-1")).toMatchObject({ success: true, remaining: 1, retryAfter: 0 });
    expect(await limiter.limit("user-1")).toMatchObject({ success: true, remaining: 0 });
    const blocked = await limiter.limit("user-1");
    expect(blocked.success).toBe(false);
    expect(blocked.retryAfter).toBeGreaterThan(0);

    // A different identifier has its own budget.
    expect((await limiter.limit("user-2")).success).toBe(true);

    // The next window resets the counter.
    now += 61_000;
    expect((await limiter.limit("user-1")).success).toBe(true);
  });

  test("validates configuration", () => {
    const { redis } = startRedis();
    expect(() => new RateLimiter({ redis, limit: 0, windowSeconds: 60 })).toThrow(/limit must be positive/);
    expect(() => new RateLimiter({ redis, limit: 1, windowSeconds: 0 })).toThrow(/windowSeconds must be positive/);
  });
});
