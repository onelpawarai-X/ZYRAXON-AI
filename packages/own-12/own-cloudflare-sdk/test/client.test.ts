// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { CloudflareApiError, CloudflareClient } from "../src/client";

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(() => {
  for (const server of servers) server.stop(true);
});

interface Recorded {
  method: string;
  url: URL;
  headers: Headers;
  body: string;
  contentType: string | null;
}

function startCloudflare(handler: (recorded: Recorded, attempt: number) => Response | Promise<Response>) {
  const requests: Recorded[] = [];
  let attempts = 0;
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      attempts += 1;
      const recorded: Recorded = {
        method: request.method,
        url: new URL(request.url),
        headers: request.headers,
        body: await request.text(),
        contentType: request.headers.get("content-type"),
      };
      requests.push(recorded);
      return handler(recorded, attempts);
    },
  });
  servers.push(server);
  return {
    requests,
    client: new CloudflareClient({
      apiToken: "token-123",
      accountId: "acc-1",
      baseUrl: `http://127.0.0.1:${server.port}/client/v4`,
      baseDelayMs: 1,
      random: () => 0,
    }),
  };
}

const ok = (result: unknown, resultInfo?: unknown) =>
  Response.json({ success: true, errors: [], messages: [], result, result_info: resultInfo });

describe("request handling", () => {
  test("sends bearer auth, user agent and query parameters", async () => {
    const { client, requests } = startCloudflare(() => ok([{ id: "z1", name: "example.com", status: "active", paused: false, type: "full" }]));
    const zones = await client.zones.list({ name: "example.com", perPage: 5 });
    expect(zones).toHaveLength(1);
    expect(requests[0]!.url.pathname).toBe("/client/v4/zones");
    expect(requests[0]!.url.searchParams.get("name")).toBe("example.com");
    expect(requests[0]!.url.searchParams.get("per_page")).toBe("5");
    expect(requests[0]!.headers.get("authorization")).toBe("Bearer token-123");
    expect(requests[0]!.headers.get("user-agent")).toContain("zyraxon");
  });

  test("supports global API key authentication", async () => {
    const { requests } = startCloudflare(() => ok([]));
    const client = new CloudflareClient({
      apiKey: "key",
      email: "ops@example.com",
      baseUrl: `http://127.0.0.1:${new URL(requests[0]?.url ?? "http://127.0.0.1:1").port || 1}/client/v4`,
    });
    expect(client).toBeDefined();
  });

  test("maps API errors into typed failures", async () => {
    const { client } = startCloudflare(() =>
      Response.json({ success: false, errors: [{ code: 7003, message: "Could not route to /zones" }], messages: [] }, { status: 404 }),
    );
    const error = (await client.zones.get("missing").catch((e) => e)) as CloudflareApiError;
    expect(error).toBeInstanceOf(CloudflareApiError);
    expect(error.status).toBe(404);
    expect(error.errors[0]).toEqual({ code: 7003, message: "Could not route to /zones" });
    expect(error.isNotFound).toBe(true);
    expect(error.message).toContain("7003");
  });

  test("retries rate-limited requests honouring Retry-After", async () => {
    const { client, requests } = startCloudflare((_recorded, attempt) =>
      attempt === 1
        ? Response.json({ success: false, errors: [{ code: 10000, message: "rate limited" }] }, { status: 429, headers: { "retry-after": "0" } })
        : ok([]),
    );
    expect(await client.zones.list()).toEqual([]);
    expect(requests).toHaveLength(2);
  });

  test("paginates list endpoints until total_pages", async () => {
    const { client, requests } = startCloudflare((recorded) => {
      const page = Number(recorded.url.searchParams.get("page") ?? "1");
      return ok([{ id: `z${page}`, name: `zone${page}`, status: "active", paused: false, type: "full" }], {
        page,
        per_page: 1,
        count: 1,
        total_count: 3,
        total_pages: 3,
      });
    });
    const zones: string[] = [];
    for await (const page of client.zones.iterate({})) zones.push(...page.map((zone) => zone.id));
    expect(zones).toEqual(["z1", "z2", "z3"]);
    expect(requests).toHaveLength(3);
  });

  test("validates credentials up front", () => {
    expect(() => new CloudflareClient({})).toThrow(/apiToken or apiKey\+email/);
  });
});

describe("DNS", () => {
  test("creates, patches and deletes records", async () => {
    const { client, requests } = startCloudflare((recorded) => {
      if (recorded.method === "DELETE") return ok({ id: "rec-1" });
      return ok({ id: "rec-1", name: "www.example.com", type: "A", content: "192.0.2.1", proxied: true });
    });
    const dns = client.dnsRecords("zone-1");
    const created = await dns.create({ type: "A", name: "www.example.com", content: "192.0.2.1", proxied: true });
    expect(created.id).toBe("rec-1");
    expect(requests[0]!.url.pathname).toBe("/client/v4/zones/zone-1/dns_records");
    expect(JSON.parse(requests[0]!.body)).toMatchObject({ type: "A", proxied: true });

    await dns.patch("rec-1", { proxied: false });
    expect(requests[1]!.method).toBe("PATCH");

    await dns.delete("rec-1");
    expect(requests[2]!.method).toBe("DELETE");
    expect(requests[2]!.url.pathname).toBe("/client/v4/zones/zone-1/dns_records/rec-1");
  });

  test("sends DNS batch operations as a single request", async () => {
    const { client, requests } = startCloudflare(() => ok({ deletes: [{ id: "old" }], posts: [{ id: "new" }] }));
    const result = await client.dnsRecords("zone-1").batch({
      deletes: [{ id: "old" }],
      posts: [{ type: "CNAME", name: "api.example.com", content: "example.workers.dev", proxied: true }],
    });
    expect(result.deletes).toEqual([{ id: "old" }]);
    expect(requests[0]!.url.pathname).toBe("/client/v4/zones/zone-1/dns_records/batch");
    const body = JSON.parse(requests[0]!.body) as { posts: unknown[] };
    expect(body.posts).toHaveLength(1);
  });
});

describe("Workers", () => {
  test("uploads a module worker as multipart metadata + modules", async () => {
    const { client, requests } = startCloudflare(() => ok({ id: "my-worker", etag: "abc" }));
    const result = await client.workers().upload("my-worker", {
      mainModule: "index.js",
      compatibilityDate: "2024-09-23",
      compatibilityFlags: ["nodejs_compat"],
      bindings: [{ type: "kv_namespace", name: "CACHE", namespace_id: "kv-1" }],
      modules: [
        { name: "index.js", content: "export default { fetch: () => new Response('ok') }" },
        { name: "util.js", content: "export const x = 1;" },
      ],
    });

    expect(result.etag).toBe("abc");
    const request = requests[0]!;
    expect(request.method).toBe("PUT");
    expect(request.url.pathname).toBe("/client/v4/accounts/acc-1/workers/scripts/my-worker");
    expect(request.url.searchParams.get("include_subdomain_availability")).toBe("true");
    expect(request.contentType).toContain("multipart/form-data");
    expect(request.body).toContain('name="metadata"');
    expect(request.body).toContain('"main_module":"index.js"');
    expect(request.body).toContain('"namespace_id":"kv-1"');
    expect(request.body).toContain('filename="util.js"');
  });

  test("manages routes and subdomains", async () => {
    const { client, requests } = startCloudflare((recorded) => {
      if (recorded.url.pathname.endsWith("/routes")) return ok([{ id: "r1", pattern: "example.com/*", script: "my-worker" }]);
      if (recorded.url.pathname.endsWith("/subdomain")) return ok({ subdomain: "zyraxon" });
      return ok({ id: "r2", pattern: "api.example.com/*" });
    });
    expect(await client.workers().routes.list()).toHaveLength(1);
    await client.workers().routes.create({ pattern: "api.example.com/*", script: "my-worker" });
    expect(JSON.parse(requests[1]!.body)).toEqual({ pattern: "api.example.com/*", script: "my-worker" });
    expect(await client.workers().subdomain.get()).toEqual({ subdomain: "zyraxon" });
  });

  test("requires an account id for account-scoped operations", () => {
    const client = new CloudflareClient({ apiToken: "t" });
    expect(() => client.workers()).toThrow(/accountId is required/);
  });
});

describe("KV and R2", () => {
  test("reads raw values and bulk writes", async () => {
    const { client, requests } = startCloudflare((recorded) => {
      if (recorded.method === "GET") return new Response("cached-value");
      return ok({ successful_key_count: 2 });
    });
    const kv = client.kv();
    expect(await kv.keys.get("ns-1", "my key")).toBe("cached-value");
    expect(requests[0]!.url.pathname).toBe("/client/v4/accounts/acc-1/storage/kv/namespaces/ns-1/values/my%20key");

    const bulk = await kv.keys.bulkPut("ns-1", [
      { key: "a", value: "1" },
      { key: "b", value: "2" },
    ]);
    expect(bulk.successful_key_count).toBe(2);
    expect(JSON.parse(requests[1]!.body)).toHaveLength(2);

    await kv.namespaces.create("cache");
    expect(JSON.parse(requests[2]!.body)).toEqual({ title: "cache" });
  });

  test("lists and creates R2 buckets", async () => {
    const { client } = startCloudflare((recorded) =>
      recorded.method === "POST" ? ok({ name: "assets" }) : ok([{ name: "assets" }]),
    );
    expect(await client.r2().buckets.list()).toEqual([{ name: "assets" }]);
    expect(await client.r2().buckets.create("assets", "wnam")).toEqual({ name: "assets" });
  });
});

describe("Pages and accounts", () => {
  test("creates a Pages deployment with a manifest", async () => {
    const { client, requests } = startCloudflare(() => ok({ id: "dep-1", url: "https://proj.pages.dev" }));
    const deployment = await client.pages().deployments.create("proj", [
      { path: "index.html", content: "<h1>hi</h1>", contentType: "text/html" },
      { path: "_worker.js", content: "export default {}" },
    ]);
    expect(deployment.id).toBe("dep-1");
    expect(requests[0]!.body).toContain('name="manifest"');
    expect(requests[0]!.body).toContain("index.html");
  });

  test("lists accounts and verifies tokens", async () => {
    const { client } = startCloudflare((recorded) =>
      recorded.url.pathname.endsWith("/tokens/verify")
        ? ok({ id: "tok", status: "active" })
        : ok([{ id: "acc-1", name: "Acme" }]),
    );
    expect(await client.accounts().list()).toEqual([{ id: "acc-1", name: "Acme" }]);
    expect(await client.accounts().tokens.verify()).toEqual({ id: "tok", status: "active" });
  });
});
