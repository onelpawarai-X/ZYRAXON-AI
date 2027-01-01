// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H3Event, HttpError, json, streamResponse } from "../src/event";
import { Router, createApp, serve } from "../src/router";
import { cachedFunction, createStorage } from "../src/storage";

const cleanups: Array<() => unknown> = [];
afterAll(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
});

describe("event", () => {
  test("parses query, params, headers and JSON bodies", async () => {
    const request = new Request("https://api.test/users/7?expand=posts", {
      method: "POST",
      headers: { "content-type": "application/json", "x-request-id": "abc" },
      body: JSON.stringify({ name: "Ada" }),
    });
    const event = new H3Event<{ name: string }>(request);
    event.params = { id: "7" };
    expect(event.method).toBe("POST");
    expect(event.getQuery("expand")).toBe("posts");
    expect(event.getHeader("x-request-id")).toBe("abc");
    expect(await event.body()).toEqual({ name: "Ada" });
    expect(await event.body()).toEqual({ name: "Ada" }); // cached
  });

  test("rejects malformed JSON with a 400 HttpError", async () => {
    const event = new H3Event(new Request("https://api.test/", { method: "POST", headers: { "content-type": "application/json" }, body: "{oops" }));
    const error = (await event.body().catch((e) => e)) as HttpError;
    expect(error).toBeInstanceOf(HttpError);
    expect(error.status).toBe(400);
  });

  test("parses urlencoded and multipart bodies", async () => {
    const form = new H3Event(new Request("https://api.test/", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "a=1&b=2" }));
    expect(await form.body()).toEqual({ a: "1", b: "2" });

    const multipart = new FormData();
    multipart.set("file", new Blob(["content"]), "a.txt");
    multipart.set("name", "upload");
    const event = new H3Event(new Request("https://api.test/", { method: "POST", body: multipart }));
    const parsed = (await event.body()) as { name: string; file: File };
    expect(parsed.name).toBe("upload");
    expect(await parsed.file.text()).toBe("content");
  });

  test("reads cookies and records response helpers", () => {
    const event = new H3Event(new Request("https://api.test/", { headers: { cookie: "session=abc%20123; theme=dark" } }));
    expect(event.getCookie("session")).toBe("abc 123");
    expect(event.cookies()).toEqual({ session: "abc 123", theme: "dark" });

    const response = event.json({ ok: true }, { status: 202 });
    expect(response.status).toBe(202);
    expect(event.handled).toBe(response);

    event.setCookie("session", "next", { httpOnly: true, sameSite: "Lax", maxAge: 60 });
    expect(event.request.headers.get("x-zyraxon-set-cookie")).toContain("session=next");
    expect(event.request.headers.get("x-zyraxon-set-cookie")).toContain("HttpOnly");
  });

  test("streams iterable chunks", async () => {
    const response = streamResponse(["a", "b", "c"].map((chunk) => new TextEncoder().encode(chunk)));
    expect(await response.text()).toBe("abc");
  });
});

describe("router and app", () => {
  test("matches params and catch-all routes", async () => {
    const router = new Router()
      .get("/users/:id", (event) => json({ id: event.params.id }))
      .get("/assets/**", (event) => json({ path: event.params._ }));
    const app = createApp({ router });

    expect(await (await app.fetch(new Request("https://x/users/42"))).json()).toEqual({ id: "42" });
    expect(await (await app.fetch(new Request("https://x/assets/css/app.css"))).json()).toEqual({ path: "css/app.css" });
  });

  test("runs middleware in order and lets it short-circuit", async () => {
    const order: string[] = [];
    const router = new Router();
    router.use((event) => {
      order.push("auth");
      if (event.getHeader("authorization") !== "Bearer ok") return event.json({ error: "unauthorized" }, { status: 401 });
    });
    router.use((event) => {
      order.push("timing");
      event.context.started = true;
    });
    router.get("/private", (event) => json({ started: event.context.started }));

    const app = createApp({ router });
    const denied = await app.fetch(new Request("https://x/private"));
    expect(denied.status).toBe(401);
    expect(order).toEqual(["auth"]);

    const allowed = await app.fetch(new Request("https://x/private", { headers: { authorization: "Bearer ok" } }));
    expect(await allowed.json()).toEqual({ started: true });
    expect(order).toEqual(["auth", "auth", "timing"]);
  });

  test("scopes middleware to a path prefix", async () => {
    const router = new Router();
    router.use("/admin", () => json({ error: "forbidden" }, { status: 403 }));
    router.get("/public", () => json({ ok: true }));
    router.get("/admin/panel", () => json({ ok: true }));
    const app = createApp({ router });

    expect((await app.fetch(new Request("https://x/public"))).status).toBe(200);
    expect((await app.fetch(new Request("https://x/admin/panel"))).status).toBe(403);
  });

  test("returns 404 and 405 with Allow", async () => {
    const app = createApp({ router: new Router().get("/a", () => json({})).post("/a", () => json({})) });
    expect((await app.fetch(new Request("https://x/missing"))).status).toBe(404);
    const wrongMethod = await app.fetch(new Request("https://x/a", { method: "PUT" }));
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get("allow")).toBe("GET, POST");
  });

  test("maps HttpError and unexpected errors", async () => {
    const app = createApp({
      router: new Router()
        .get("/teapot", () => {
          throw new HttpError(418, "short and stout", { pot: true });
        })
        .get("/boom", () => {
          throw new Error("secret details");
        }),
    });
    const teapot = await app.fetch(new Request("https://x/teapot"));
    expect(teapot.status).toBe(418);
    expect(await teapot.json()).toEqual({ error: "short and stout", data: { pot: true } });

    const boom = await app.fetch(new Request("https://x/boom"));
    expect(boom.status).toBe(500);
    expect(await boom.json()).toEqual({ error: "Internal Server Error" });
  });

  test("invokes hooks", async () => {
    const seen: string[] = [];
    const app = createApp({
      router: new Router().get("/", () => json({ ok: true })),
      hooks: {
        onRequest: [() => void seen.push("request")],
        onResponse: [(_event, response) => void seen.push(`response:${response.status}`)],
        onError: [() => void seen.push("error")],
      },
    });
    await app.fetch(new Request("https://x/"));
    expect(seen).toEqual(["request", "response:200"]);
  });

  test("serves real HTTP traffic", async () => {
    const app = createApp({
      router: new Router()
        .get("/health", () => json({ status: "ok" }))
        .post("/echo", async (event) => json(await event.body())),
    });
    const served = serve(app, { port: 0 });
    cleanups.push(() => served.stop());

    const health = await fetch(`${served.url}/health`);
    expect(await health.json()).toEqual({ status: "ok" });

    const echo = await fetch(`${served.url}/echo`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"hello":"world"}' });
    expect(await echo.json()).toEqual({ hello: "world" });
  });
});

describe("storage", () => {
  test("memory driver supports ttl, prefixes and keys", async () => {
    let now = 0;
    const storage = createStorage({ base: "app", now: () => now });
    await storage.set("a", { value: 1 }, { ttlMs: 100 });
    await storage.set("b", "two");
    expect(await storage.get<{ value: number }>("a")).toEqual({ value: 1 });
    expect(await storage.keys()).toEqual(["a", "b"]);
    now = 101;
    expect(await storage.get("a")).toBeUndefined();
    expect(await storage.has("a")).toBe(false);
    expect((await storage.getItem("b"))?.value).toBe("two");
    await storage.remove("b");
    expect(await storage.keys()).toEqual([]);
  });

  test("fs driver persists items across instances", async () => {
    const dir = await mkdtemp(join(tmpdir(), "own-nitro-storage-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const first = createStorage({ driver: "fs", dir, base: "cache" });
    await first.set("session:1", { user: "ada" });
    await first.set("short", "lived", { ttlMs: 10 });
    expect(await first.get<{ user: string }>("session:1")).toEqual({ user: "ada" });

    const second = createStorage({ driver: "fs", dir, base: "cache" });
    expect(await second.get<{ user: string }>("session:1")).toEqual({ user: "ada" });
    expect(await second.keys()).toEqual(["session:1", "short"]);

    await Bun.sleep(15);
    expect(await second.get("short")).toBeUndefined();
    await second.clear();
    expect(await second.keys()).toEqual([]);
  });
});

describe("cachedFunction", () => {
  test("caches by argument key and dedupes concurrent calls", async () => {
    let calls = 0;
    let now = 0;
    const fn = cachedFunction(async (id: number) => {
      calls += 1;
      await Bun.sleep(5);
      return { id, at: calls };
    }, { maxAgeMs: 100, now: () => now });

    const [a, b] = await Promise.all([fn(1), fn(1)]);
    expect(calls).toBe(1);
    expect(a).toEqual(b);
    await fn(1);
    expect(calls).toBe(1);
    expect(fn.stats()).toMatchObject({ hits: 2, misses: 1 });

    now = 150;
    await fn(1);
    expect(calls).toBe(2);
  });

  test("serves stale values while revalidating", async () => {
    let calls = 0;
    let now = 0;
    const fn = cachedFunction(async () => {
      calls += 1;
      return calls;
    }, { maxAgeMs: 10, swrMs: 100, now: () => now });

    expect(await fn()).toBe(1);
    now = 50;
    expect(await fn()).toBe(1); // stale hit, refresh kicked off
    await Bun.sleep(5);
    expect(calls).toBe(2);
    expect(fn.stats()).toMatchObject({ staleHits: 1 });

    now = 500; // past maxAge + swr, so the entry is gone and a miss recomputes
    expect(await fn()).toBe(3);
    expect(fn.stats()).toMatchObject({ misses: 2 });
  });

  test("invalidates by key and by tag", async () => {
    let calls = 0;
    const fn = cachedFunction(async (id: string) => `${id}:${++calls}`, { maxAgeMs: 1000, tags: ["users"] });
    expect(await fn("a")).toBe("a:1");
    expect(await fn("b")).toBe("b:2");

    await fn.invalidate(fn.keyFor(["a"]));
    expect(await fn("a")).toBe("a:3");

    await fn.invalidateTags(["users"]);
    expect(await fn("b")).toBe("b:4");
  });
});
