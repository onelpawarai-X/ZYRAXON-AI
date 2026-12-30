// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  type EnvSchema,
  type ExecutionContext,
  type ExportedHandler,
  type KVNamespace,
  type MessageBatch,
  type QueueMessage,
  EnvValidationError,
  HttpError,
  WorkerRouter,
  cfProperties,
  consumeQueueBatch,
  createExecutionContext,
  createMemoryKV,
  defineWorker,
  html,
  httpError,
  json,
  nextCronTime,
  noContent,
  parseCron,
  redirect,
  text,
  validateEnv,
} from "../src/index";

interface Env {
  CACHE: KVNamespace;
  API_URL: string;
  RETRIES: number;
  DEBUG: boolean;
}

describe("execution context", () => {
  test("tracks waitUntil promises until drained", async () => {
    const ctx = createExecutionContext();
    let finished = 0;
    ctx.waitUntil(Bun.sleep(10).then(() => finished++));
    ctx.waitUntil(Promise.reject(new Error("background failure")));
    expect(ctx.pending).toBe(2);
    await ctx.drain();
    expect(finished).toBe(1);
    expect(ctx.pending).toBe(0);
    expect(ctx.failed).toHaveLength(1);
  });

  test("records passThroughOnException", () => {
    const ctx = createExecutionContext();
    expect(ctx.passThroughRequested).toBe(false);
    ctx.passThroughOnException();
    expect(ctx.passThroughRequested).toBe(true);
  });
});

describe("response helpers", () => {
  test("json sets the content type and serialises the body", async () => {
    const response = json({ ok: true }, { status: 201, headers: { "x-trace": "1" } });
    expect(response.status).toBe(201);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("x-trace")).toBe("1");
    expect(await response.json()).toEqual({ ok: true });
  });

  test("text, html, redirect and noContent", async () => {
    expect(await text("hi").text()).toBe("hi");
    expect(html("<p>x</p>").headers.get("content-type")).toContain("text/html");
    const moved = redirect("/elsewhere", 307);
    expect(moved.status).toBe(307);
    expect(moved.headers.get("location")).toBe("/elsewhere");
    expect(noContent().status).toBe(204);
  });

  test("httpError carries status and details", () => {
    const error = httpError(422, "invalid", { field: "email" });
    expect(error).toBeInstanceOf(HttpError);
    expect(error.status).toBe(422);
    expect(error.details).toEqual({ field: "email" });
  });
});

describe("defineWorker", () => {
  test("accepts a fetch handler and rejects empty modules", () => {
    const handler: ExportedHandler<Env> = defineWorker<Env>({
      async fetch(request, env, ctx) {
        ctx.waitUntil(Promise.resolve());
        return json({ url: request.url, api: env.API_URL });
      },
    });
    expect(typeof handler.fetch).toBe("function");
    expect(() => defineWorker({} as never)).toThrow(/at least one of fetch/);
  });
});

describe("cron", () => {
  test("parses fields, ranges, steps and lists", () => {
    const fields = parseCron("*/15 0-6,12 1,15 * 1-5");
    expect(fields.minute).toEqual([0, 15, 30, 45]);
    expect(fields.hour).toEqual([0, 1, 2, 3, 4, 5, 6, 12]);
    expect(fields.dayOfMonth).toEqual([1, 15]);
    expect(fields.month).toHaveLength(12);
    expect(fields.dayOfWeek).toEqual([1, 2, 3, 4, 5]);
  });

  test("rejects malformed expressions", () => {
    expect(() => parseCron("* * * *")).toThrow(/5 fields/);
    expect(() => parseCron("60 * * * *")).toThrow(/outside 0-59/);
    expect(() => parseCron("*/0 * * * *")).toThrow(/invalid cron step/);
  });

  test("computes the next occurrence in UTC", () => {
    const from = new Date("2024-05-01T10:07:30Z");
    expect(nextCronTime("*/15 * * * *", from).toISOString()).toBe("2024-05-01T10:15:00.000Z");
    expect(nextCronTime("0 0 1 1 *", from).toISOString()).toBe("2025-01-01T00:00:00.000Z");
    expect(nextCronTime("30 9 * * 1", from).toISOString()).toBe("2024-05-06T09:30:00.000Z");
  });
});

describe("validateEnv", () => {
  const schema: EnvSchema = {
    API_URL: "url",
    RETRIES: "number",
    DEBUG: "boolean",
    OPTIONAL: { optional: true },
    LIMIT: { optional: true, type: "number" },
  };

  test("coerces numbers and booleans and validates URLs", () => {
    const env = validateEnv<{ API_URL: string; RETRIES: number; DEBUG: boolean; LIMIT?: number }>(
      { API_URL: "https://api.example.com", RETRIES: "3", DEBUG: "true", LIMIT: "10" },
      schema,
    );
    expect(env).toMatchObject({ API_URL: "https://api.example.com", RETRIES: 3, DEBUG: true, LIMIT: 10 });
  });

  test("collects every issue", () => {
    const error = (() => {
      try {
        validateEnv({ API_URL: "not a url", RETRIES: "many", DEBUG: "yes" }, schema);
      } catch (caught) {
        return caught as EnvValidationError;
      }
    })();
    expect(error).toBeInstanceOf(EnvValidationError);
    expect(error!.issues).toEqual(["API_URL must be a valid URL", "RETRIES must be a number", "DEBUG must be a boolean"]);
  });

  test("reports missing required keys", () => {
    expect(() => validateEnv({}, { API_URL: "string" })).toThrow(/API_URL is required/);
  });
});

describe("WorkerRouter", () => {
  const env = {} as Env;
  const ctx = createExecutionContext();

  test("matches params, wildcards and exact segments", async () => {
    const router = new WorkerRouter<Env>()
      .get("/health", () => text("ok"))
      .get("/users/:id/posts/:postId", ({ params }) => json(params))
      .get("/files/*", ({ params }) => text(params["*"] ?? ""));

    expect(await (await router.handle(new Request("https://x/health"), env, ctx)).text()).toBe("ok");
    expect(await (await router.handle(new Request("https://x/users/42/posts/7"), env, ctx)).json()).toEqual({ id: "42", postId: "7" });
    expect(await (await router.handle(new Request("https://x/files/a/b/c.txt"), env, ctx)).text()).toBe("a/b/c.txt");
  });

  test("returns 404 and 405 with an Allow header", async () => {
    const router = new WorkerRouter<Env>().get("/only-get", () => text("ok")).post("/only-get", () => text("posted"));
    const notFound = await router.handle(new Request("https://x/missing"), env, ctx);
    expect(notFound.status).toBe(404);

    const methodNotAllowed = await router.handle(new Request("https://x/only-get", { method: "DELETE" }), env, ctx);
    expect(methodNotAllowed.status).toBe(405);
    expect(methodNotAllowed.headers.get("allow")).toBe("GET, POST");
  });

  test("supports a custom not-found handler", async () => {
    const router = new WorkerRouter<Env>().notFound(() => json({ error: "nope" }, { status: 410 }));
    const response = await router.handle(new Request("https://x/"), env, ctx);
    expect(response.status).toBe(410);
    expect(await response.json()).toEqual({ error: "nope" });
  });
});

describe("queue consumer", () => {
  function batch(bodies: Array<{ body: string; attempts?: number }>): { batch: MessageBatch<string>; acked: string[]; retried: string[] } {
    const acked: string[] = [];
    const retried: string[] = [];
    const messages: QueueMessage<string>[] = bodies.map((entry, index) => ({
      id: `msg-${index}`,
      timestamp: new Date(),
      body: entry.body,
      attempts: entry.attempts ?? 1,
      ack: () => acked.push(entry.body),
      retry: () => retried.push(entry.body),
    }));
    return { batch: { queue: "jobs", messages }, acked, retried };
  }

  test("isolates failures per message", async () => {
    const { batch: messageBatch, acked, retried } = batch([{ body: "good" }, { body: "bad" }, { body: "also-good" }]);
    const deadLetters: string[] = [];
    const result = await consumeQueueBatch(messageBatch, {}, {
      handler: async (message) => {
        if (message.body === "bad") throw new Error("boom");
      },
      onDeadLetter: (message) => deadLetters.push(message.body),
    });
    expect(result).toEqual({ acknowledged: 2, retried: 1, deadLettered: 0 });
    expect(acked).toEqual(["good", "also-good"]);
    expect(retried).toEqual(["bad"]);
    expect(deadLetters).toEqual([]);
  });

  test("dead-letters messages that exhaust retries", async () => {
    const { batch: messageBatch, acked, retried } = batch([{ body: "poison", attempts: 3 }]);
    const deadLetters: string[] = [];
    const result = await consumeQueueBatch(messageBatch, {}, {
      handler: async () => {
        throw new Error("always fails");
      },
      maxRetries: 3,
      onDeadLetter: (message) => deadLetters.push(message.body),
    });
    expect(result).toEqual({ acknowledged: 0, retried: 0, deadLettered: 1 });
    expect(acked).toEqual(["poison"]);
    expect(retried).toEqual([]);
    expect(deadLetters).toEqual(["poison"]);
  });
});

describe("memory KV", () => {
  test("stores, lists and deletes values", async () => {
    const kv = createMemoryKV();
    await kv.put("a", "1");
    await kv.put("b", JSON.stringify({ nested: true }), { metadata: { tag: "x" } });
    expect(await kv.get("a")).toBe("1");
    expect(await kv.get("b", { type: "json" })).toEqual({ nested: true });
    expect(await kv.get("missing")).toBeNull();

    const listed = await kv.list();
    expect(listed.keys.map((key) => key.name)).toEqual(["a", "b"]);
    expect(listed.keys[1]!.metadata).toEqual({ tag: "x" });

    await kv.delete("a");
    expect((await kv.list()).keys.map((key) => key.name)).toEqual(["b"]);
  });

  test("honours expiration and expirationTtl", async () => {
    let now = 1_000_000;
    const kv = createMemoryKV({ now: () => now });
    await kv.put("ttl", "v", { expirationTtl: 60 });
    await kv.put("abs", "v", { expiration: (now + 120_000) / 1000 });
    expect(await kv.get("ttl")).toBe("v");
    now += 61_000;
    expect(await kv.get("ttl")).toBeNull();
    expect(await kv.get("abs")).toBe("v");
    now += 61_000;
    expect(await kv.get("abs")).toBeNull();
  });

  test("supports prefix filtering and array buffer reads", async () => {
    const kv = createMemoryKV();
    await kv.put("user:1", "one");
    await kv.put("user:2", "two");
    await kv.put("other", "three");
    expect((await kv.list({ prefix: "user:" })).keys.map((key) => key.name)).toEqual(["user:1", "user:2"]);
    const buffer = (await kv.get("user:1", { type: "arrayBuffer" })) as ArrayBuffer;
    expect(new TextDecoder().decode(buffer)).toBe("one");
  });
});

describe("cf properties", () => {
  test("reads the cf object when present", () => {
    const request = Object.assign(new Request("https://x/"), { cf: { colo: "FRA", country: "DE" } });
    expect(cfProperties(request)).toEqual({ colo: "FRA", country: "DE" });
    expect(cfProperties(new Request("https://x/"))).toBeUndefined();
  });
});
