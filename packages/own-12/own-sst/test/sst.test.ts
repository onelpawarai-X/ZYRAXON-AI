// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  App,
  ConfigError,
  DeployError,
  type DeployEvent,
  type ResourceProvider,
  appFromConfig,
  cloudflareProvider,
  defineConfig,
  deployStack,
  deploymentOrder,
  workerBindings,
} from "../src/index";

function buildApp(stage = "test"): App {
  const app = new App({ name: "zyraxon", stage });
  const data = app.stack("data");
  const cache = data.add("cache", { type: "kv_namespace" });
  const db = data.add("db", { type: "d1_database" });
  data.bind("CACHE", cache);
  data.bind("DB", db);
  data.output("cacheId", cache.logicalName);

  const api = app.stack("api");
  api.add("worker", { type: "worker_script", properties: { content: "export default {}" }, dependsOn: [] });
  api.output("apiUrl", "https://api.test", { sensitive: false });
  api.output("apiKey", "s3cret", { sensitive: true });
  return app;
}

describe("config and app model", () => {
  test("defineConfig is identity and appFromConfig builds stacks", () => {
    const config = defineConfig({
      app: { name: "zyraxon", stage: "prod", region: "weur", removal: "remove" },
      stacks: {
        data: {
          resources: {
            cache: { type: "kv_namespace" },
            db: { type: "d1_database", dependsOn: ["cache"] },
          },
          outputs: { cacheId: { value: "kv-1" }, secret: { value: "shh", sensitive: true } },
        },
      },
    });

    const app = appFromConfig(config);
    expect(app.name).toBe("zyraxon");
    expect(app.stage).toBe("prod");
    expect(app.region).toBe("weur");
    expect(app.removal).toBe("remove");

    const stack = app.stacks.get("data")!;
    expect(stack.resources.size).toBe(2);
    expect(stack.getOutputs()).toEqual({ cacheId: "kv-1", secret: "<sensitive>" });
    expect(stack.getOutputs(false)).toEqual({ cacheId: "kv-1", secret: "shh" });
  });

  test("defaults stage from the environment and retains by default", () => {
    const previous = process.env.SST_STAGE;
    process.env.SST_STAGE = "pr-42";
    try {
      const app = new App({ name: "zyraxon" });
      expect(app.stage).toBe("pr-42");
      expect(app.removal).toBe("retain");
      expect(app.logicalId("api-worker")).toBe("zyraxon-pr-42-api-worker");
    } finally {
      if (previous === undefined) delete process.env.SST_STAGE;
      else process.env.SST_STAGE = previous;
    }
  });

  test("rejects duplicate resources and missing names", () => {
    const app = new App({ name: "zyraxon", stage: "test" });
    const stack = app.stack("api");
    stack.add("worker", { type: "worker_script" });
    expect(() => stack.add("worker", { type: "worker_script" })).toThrow(/already exists/);
    expect(() => new App({ name: "" })).toThrow(/app name is required/);
  });

  test("serialises an app for diffing", () => {
    const app = buildApp();
    const json = app.toJSON();
    expect(json.stacks.data!.resources.map((resource) => resource.key)).toEqual(["cache", "db"]);
    expect(json.stacks.data!.bindings).toEqual({ CACHE: { type: "kv_namespace", resource: "cache" }, DB: { type: "d1_database", resource: "db" } });
    expect(json.stacks.api!.outputs).toEqual({ apiUrl: "https://api.test", apiKey: "s3cret" });
  });

  test("flattens worker bindings across stacks", () => {
    const app = buildApp();
    expect(workerBindings(app)).toEqual({
      CACHE: { type: "kv_namespace", resource: "cache", stack: "data" },
      DB: { type: "d1_database", resource: "db", stack: "data" },
    });
  });

  test("rejects conflicting bindings across stacks", () => {
    const app = buildApp();
    const other = app.stack("other");
    other.bind("CACHE", other.add("cache2", { type: "kv_namespace" }));
    expect(() => workerBindings(app)).toThrow(/defined in both/);
  });
});

describe("deployment order", () => {
  test("orders resources by dependsOn and rejects cycles", () => {
    const app = new App({ name: "zyraxon", stage: "test" });
    const stack = app.stack("data");
    stack.add("db", { type: "d1_database" });
    stack.add("worker", { type: "worker_script", dependsOn: ["db"] });
    stack.add("cron", { type: "worker_script", dependsOn: ["worker"] });

    expect(deploymentOrder(stack).map((resource) => resource.key)).toEqual(["db", "worker", "cron"]);

    stack.add("cycle", { type: "kv_namespace", dependsOn: ["cron"] });
    stack.resources.get("db")!.dependsOn.push("cycle");
    expect(() => deploymentOrder(stack)).toThrow(/cycle/);
  });

  test("rejects unknown dependencies", () => {
    const app = new App({ name: "zyraxon", stage: "test" });
    const stack = app.stack("data");
    stack.add("worker", { type: "worker_script", dependsOn: ["missing"] });
    expect(() => deploymentOrder(stack)).toThrow(/unknown "missing"/);
  });
});

describe("deployStack", () => {
  function recordingProvider(failOn?: string, failTimes = 0): ResourceProvider & { created: string[]; deleted: string[] } {
    const created: string[] = [];
    const deleted: string[] = [];
    let failures = failTimes;
    return {
      created,
      deleted,
      async create(type, properties, context) {
        if (failOn === context.logicalName && failures > 0) {
          failures -= 1;
          throw new Error("transient provider error");
        }
        created.push(`${type}:${context.logicalName}`);
        return { id: `${type}-${created.length}`, outputs: { logicalName: context.logicalName } };
      },
      async delete(id) {
        deleted.push(id);
      },
    };
  }

  test("deploys every stack in dependency order and merges outputs", async () => {
    const app = buildApp();
    const provider = recordingProvider();
    const events: DeployEvent[] = [];

    const result = await deployStack({ app, provider, onProgress: (event) => events.push(event) });
    expect(provider.created).toEqual([
      "kv_namespace:zyraxon-test-data-cache",
      "d1_database:zyraxon-test-data-db",
      "worker_script:zyraxon-test-api-worker",
    ]);
    expect(result.outputs).toEqual({ cacheId: "zyraxon-test-data-cache", apiUrl: "https://api.test", apiKey: "s3cret" });
    expect(result.resources).toHaveLength(3);
    expect(events.filter((event) => event.type === "start")).toHaveLength(2);
    expect(events.filter((event) => event.type === "complete")).toHaveLength(2);
  });

  test("retries transient provider failures", async () => {
    const app = buildApp();
    const provider = recordingProvider("zyraxon-test-data-db", 2);
    const result = await deployStack({ app, provider, retries: 3, retryDelayMs: 1 });
    expect(provider.created).toContain("d1_database:zyraxon-test-data-db");
    expect(result.resources).toHaveLength(3);
  });

  test("rolls back created resources when a resource fails permanently", async () => {
    const app = buildApp();
    const provider = recordingProvider("zyraxon-test-data-db", 99);
    const events: DeployEvent[] = [];

    const error = (await deployStack({ app, provider, retries: 2, retryDelayMs: 1, onProgress: (event) => events.push(event) }).catch((e) => e)) as DeployError;
    expect(error).toBeInstanceOf(DeployError);
    expect(error.failedKey).toBe("db");
    expect(error.rolledBack).toEqual(["cache"]);
    expect(provider.deleted).toEqual(["kv_namespace-1"]);
    expect(events.some((event) => event.type === "rollback")).toBe(true);
  });

  test("deploys a single named stack", async () => {
    const app = buildApp();
    const provider = recordingProvider();
    const result = await deployStack({ app, provider, stackName: "api" });
    expect(result.stack).toBe("api");
    expect(provider.created).toEqual(["worker_script:zyraxon-test-api-worker"]);
    await expect(deployStack({ app, provider, stackName: "missing" })).rejects.toThrow(DeployError);
  });
});

describe("cloudflare provider", () => {
  function fakeClient() {
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    return {
      calls,
      accountId: "acc-1",
      async request<T>(method: string, path: string, options?: { body?: unknown }) {
        calls.push({ method, path, body: options?.body });
        if (path.endsWith("/storage/kv/namespaces")) return { result: { id: "kv-9", title: "cache" } as T };
        if (path.endsWith("/r2/buckets")) return { result: { name: "assets" } as T };
        if (path.endsWith("/d1/database")) return { result: { uuid: "db-9", name: "db" } as T };
        if (path.endsWith("/queues")) return { result: { queue_id: "q-9", queue_name: "jobs" } as T };
        if (path.includes("/dns_records")) return { result: { id: "dns-9" } as T };
        return { result: null as T };
      },
      workers: () => ({
        upload: async (name: string) => ({ id: `script-${name}`, etag: "etag" }),
      }),
    };
  }

  test("creates each supported resource type", async () => {
    const client = fakeClient();
    const provider = cloudflareProvider({ client, zoneId: "zone-1" });
    const context = { app: new App({ name: "zyraxon", stage: "test" }), stack: undefined as never, logicalName: "zyraxon-test-cache" };

    expect((await provider.create("kv_namespace", {}, context)).id).toBe("kv-9");
    expect((await provider.create("r2_bucket", { logicalName: "assets" }, context)).id).toBe("assets");
    expect((await provider.create("d1_database", {}, context)).id).toBe("db-9");
    expect((await provider.create("queue", { logicalName: "jobs" }, context)).id).toBe("q-9");
    expect((await provider.create("dns_record", { name: "api.test", content: "target.test" }, context)).id).toBe("dns-9");
    expect((await provider.create("worker_script", {}, context)).id).toBe("script-zyraxon-test-cache");

    expect(client.calls[0]).toMatchObject({ method: "POST", path: "/accounts/acc-1/storage/kv/namespaces", body: { title: "zyraxon-test-cache" } });
    expect(client.calls[4]).toMatchObject({ path: "/zones/zone-1/dns_records", body: { type: "CNAME", name: "api.test", proxied: true, ttl: 1 } });
  });

  test("rejects unsupported types and missing zone ids", async () => {
    const provider = cloudflareProvider({ client: fakeClient() });
    const context = { app: new App({ name: "zyraxon", stage: "test" }), stack: undefined as never, logicalName: "x" };
    await expect(provider.create("unknown_thing", {}, context)).rejects.toThrow(ConfigError);
    await expect(provider.create("dns_record", { name: "a", content: "b" }, context)).rejects.toThrow(/zoneId/);
  });

  test("dry runs without touching the API", async () => {
    const client = fakeClient();
    const provider = cloudflareProvider({ client, dryRun: true });
    const context = { app: new App({ name: "zyraxon", stage: "test" }), stack: undefined as never, logicalName: "zyraxon-test-cache" };
    const result = await provider.create("kv_namespace", {}, context);
    expect(result.id).toBe("dry-zyraxon-test-cache");
    expect(client.calls).toHaveLength(0);
  });

  test("deletes resources by id", async () => {
    const client = fakeClient();
    const provider = cloudflareProvider({ client, zoneId: "zone-1" });
    const context = { app: new App({ name: "zyraxon", stage: "test" }), stack: undefined as never, logicalName: "x" };
    await provider.delete!("kv-9", "kv_namespace", context);
    await provider.delete!("db-9", "d1_database", context);
    await provider.delete!("dns-9", "dns_record", context);
    expect(client.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "DELETE /accounts/acc-1/storage/kv/namespaces/kv-9",
      "DELETE /accounts/acc-1/d1/database/db-9",
      "DELETE /zones/zone-1/dns_records/dns-9",
    ]);
  });
});
