// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  ConfigError,
  DeployError,
  type DeployClient,
  collectModules,
  deploy,
  deleteSecret,
  executeD1,
  extractBindings,
  generateTypes,
  kvGet,
  kvList,
  kvPut,
  loadConfig,
  parseArgs,
  parseJsonc,
  parseToml,
  putSecret,
  resolveEnvironment,
  runCli,
  validateConfig,
} from "../src/index";

const TOML = `
# worker config
name = "zyraxon-api"
main = "src/index.ts"
compatibility_date = "2024-11-01"
compatibility_flags = ["nodejs_compat", "no_handle_cross_request_promise_resolution"]
account_id = "acc-123"
workers_dev = false

[vars]
API_BASE = "https://api.zyraxon.ai"
RATE_LIMIT = 100
DEBUG = false

[[kv_namespaces]]
binding = "CACHE"
id = "kv-1"

[[r2_buckets]]
binding = "ASSETS"
bucket_name = "zyraxon-assets"

[[d1_databases]]
binding = "DB"
database_name = "zyraxon"
database_id = "db-1"

[[services]]
binding = "AUTH"
service = "zyraxon-auth"

[[queues.producers]]
binding = "JOBS"
queue = "jobs"

[[routes]]
pattern = "api.zyraxon.ai/*"
zone_name = "zyraxon.ai"

[durable_objects]
bindings = [{ name = "ROOMS", class_name = "Room" }]

[env.staging]
name = "zyraxon-api-staging"
workers_dev = true

[env.staging.vars]
API_BASE = "https://staging.api.zyraxon.ai"
`;

describe("toml", () => {
  test("parses tables, arrays of tables and inline tables", () => {
    const parsed = parseToml(TOML) as Record<string, unknown>;
    expect(parsed.name).toBe("zyraxon-api");
    expect(parsed.compatibility_flags).toEqual(["nodejs_compat", "no_handle_cross_request_promise_resolution"]);
    expect(parsed.workers_dev).toBe(false);
    expect((parsed.vars as Record<string, unknown>).RATE_LIMIT).toBe(100);
    expect((parsed.vars as Record<string, unknown>).DEBUG).toBe(false);
    expect(parsed.kv_namespaces).toEqual([{ binding: "CACHE", id: "kv-1" }]);
    expect(parsed.routes).toEqual([{ pattern: "api.zyraxon.ai/*", zone_name: "zyraxon.ai" }]);
    expect(parsed.durable_objects).toEqual({ bindings: [{ name: "ROOMS", class_name: "Room" }] });
    expect(parsed.env).toMatchObject({ staging: { name: "zyraxon-api-staging", vars: { API_BASE: "https://staging.api.zyraxon.ai" } } });
  });

  test("handles comments, escapes, multi-line arrays and dotted keys", () => {
    const parsed = parseToml(
      [
        'a = "line\\nbreak" # trailing comment',
        "b = 'literal # not a comment'",
        "c = [1, 2,",
        "  3]",
        "d.e.f = true",
        'text = """',
        "multi",
        'line"""',
      ].join("\n"),
    ) as Record<string, unknown>;
    expect(parsed.a).toBe("line\nbreak");
    expect(parsed.b).toBe("literal # not a comment");
    expect(parsed.c).toEqual([1, 2, 3]);
    expect(parsed.d).toEqual({ e: { f: true } });
    expect(parsed.text).toBe("\nmulti\nline");
  });

  test("rejects malformed input", () => {
    expect(() => parseToml("oops")).toThrow(/expected "key = value"/);
    expect(() => parseToml("a = ")).toThrow();
    expect(() => parseToml('a = "unterminated')).toThrow();
  });
});

describe("jsonc", () => {
  test("strips comments and trailing commas", () => {
    const parsed = parseJsonc(`{
      // line comment
      "name": "worker", /* block */
      "routes": [{ "pattern": "example.com/*" },],
    }`) as Record<string, unknown>;
    expect(parsed).toEqual({ name: "worker", routes: [{ pattern: "example.com/*" }] });
  });

  test("keeps comment-like text inside strings", () => {
    expect(parseJsonc('{ "url": "https://x.dev//path" }')).toEqual({ url: "https://x.dev//path" });
  });
});

describe("config", () => {
  test("loads and validates a TOML config", async () => {
    const config = await loadConfig({ toml: TOML });
    expect(config.name).toBe("zyraxon-api");
    expect(config.workers_dev).toBe(false);
  });

  test("merges environment overrides with Wrangler naming", async () => {
    const config = await loadConfig({ toml: TOML });
    const staging = resolveEnvironment(config, "staging");
    expect(staging.name).toBe("zyraxon-api-staging");
    expect(staging.workers_dev).toBe(true);
    expect(staging.vars).toEqual({ API_BASE: "https://staging.api.zyraxon.ai" });
    expect(resolveEnvironment(config, "production")).toBe(config);
    expect(() => resolveEnvironment(config, "missing")).toThrow(ConfigError);
  });

  test("validates required fields and formats", () => {
    expect(() => validateConfig({})).toThrow(/name is required/);
    expect(() => validateConfig({ name: "w" })).toThrow(/main is required/);
    expect(() => validateConfig({ name: "w", main: "i.ts", compatibility_date: "01-2024" })).toThrow(/YYYY-MM-DD/);
    expect(() => validateConfig({ name: "w", main: "i.ts", kv_namespaces: [{ binding: "C" }] })).toThrow(/id is required/);
  });

  test("extracts typed bindings", async () => {
    const config = await loadConfig({ toml: TOML });
    expect(extractBindings(config)).toEqual([
      { type: "plain_text", name: "API_BASE", text: "https://api.zyraxon.ai" },
      { type: "json", name: "RATE_LIMIT", json: 100 },
      { type: "json", name: "DEBUG", json: false },
      { type: "kv_namespace", name: "CACHE", namespace_id: "kv-1" },
      { type: "r2_bucket", name: "ASSETS", bucket_name: "zyraxon-assets" },
      { type: "d1", name: "DB", database_id: "db-1" },
      { type: "durable_object_namespace", name: "ROOMS", class_name: "Room", script_name: undefined },
      { type: "service", name: "AUTH", service: "zyraxon-auth", environment: undefined },
      { type: "queue", name: "JOBS", queue_name: "jobs" },
    ]);
  });

  test("generates worker-configuration types", async () => {
    const config = await loadConfig({ toml: TOML });
    const types = generateTypes(config);
    expect(types).toContain("interface Env {");
    expect(types).toContain("API_BASE: string;");
    expect(types).toContain("CACHE: KVNamespace;");
    expect(types).toContain("ASSETS: R2Bucket;");
    expect(types).toContain("DB: D1Database;");
    expect(types).toContain("ROOMS: DurableObjectNamespace;");
    expect(types).toContain("// compatibility_date: 2024-11-01");
  });

  test("collects the module graph", async () => {
    const config = await loadConfig({ toml: `name = "w"\nmain = "src/index.ts"\nadditional_modules = ["src/util.ts"]\n` });
    const modules = await collectModules(config, async (path) => `// ${path}`);
    expect(modules.map((module) => module.name)).toEqual(["index.ts", "util.ts"]);
    expect(modules[0]!.contentType).toBe("application/javascript+module");
  });
});

interface Recorded {
  method: string;
  path: string;
  body?: unknown;
  query?: Record<string, unknown>;
}

function fakeClient(seed: { routes?: Array<{ id: string; pattern: string; script?: string }> } = {}) {
  const requests: Recorded[] = [];
  const uploads: Array<{ name: string; script: Record<string, unknown> }> = [];
  const routes = [...(seed.routes ?? [])];
  let counter = 0;

  const client: DeployClient = {
    accountId: "acc-123",
    async request<T>(method: string, path: string, options?: { body?: unknown; query?: Record<string, unknown> }) {
      requests.push({ method, path, body: options?.body, query: options?.query });
      if (path.includes("/secrets")) {
        if (method === "GET") return { result: [{ name: "API_KEY", type: "secret_text" }] as T };
        if (method === "DELETE") return { result: null as T };
        return { result: { name: (options?.body as { name: string }).name, type: "secret_text" } as T };
      }
      if (path.includes("/d1/database/")) return { result: [{ results: [{ ok: 1 }], success: true, meta: { duration: 1.2 } }] as T };
      if (path.includes("/storage/kv/")) {
        if (method === "GET" && path.endsWith("/keys")) return { result: [{ name: "a" }, { name: "b" }] as T };
        if (method === "GET") return { result: "value" as T };
        return { result: null as T };
      }
      return { result: null as T };
    },
    workers: () => ({
      upload: async (name, script) => {
        uploads.push({ name, script: script as unknown as Record<string, unknown> });
        return { id: `script-${++counter}`, etag: "etag-1" };
      },
      routes: {
        list: async () => routes,
        create: async (route) => {
          const created = { id: `route-${++counter}`, ...route };
          routes.push(created);
          return created;
        },
        delete: async (routeId) => {
          const index = routes.findIndex((route) => route.id === routeId);
          if (index >= 0) routes.splice(index, 1);
          return null;
        },
      },
    }),
  };

  return { client, requests, uploads, routes };
}

describe("deploy", () => {
  test("uploads modules with bindings and creates missing routes", async () => {
    const config = await loadConfig({ toml: TOML });
    const { client, uploads, routes } = fakeClient({ routes: [{ id: "r0", pattern: "old.zyraxon.ai/*", script: "zyraxon-api" }] });

    const summary = await deploy({ config, client, readFile: async () => "export default { fetch() {} }" });
    expect(summary.scriptName).toBe("zyraxon-api");
    expect(summary.modules).toEqual(["index.ts"]);
    expect(summary.routes.created).toEqual(["api.zyraxon.ai/*"]);
    expect(summary.uploaded?.id).toBe("script-1");

    expect(uploads[0]!.name).toBe("zyraxon-api");
    const script = uploads[0]!.script as { mainModule: string; compatibilityDate: string; bindings: unknown[]; modules: unknown[] };
    expect(script.mainModule).toBe("index.ts");
    expect(script.compatibilityDate).toBe("2024-11-01");
    expect(script.bindings).toHaveLength(9);
    expect(script.modules).toHaveLength(1);
    expect(routes.map((route) => route.pattern)).toEqual(["old.zyraxon.ai/*", "api.zyraxon.ai/*"]);
  });

  test("is idempotent for existing routes and prunes when asked", async () => {
    const config = await loadConfig({ toml: TOML });
    const { client, routes } = fakeClient({
      routes: [
        { id: "r1", pattern: "api.zyraxon.ai/*", script: "zyraxon-api" },
        { id: "r2", pattern: "stale.zyraxon.ai/*", script: "zyraxon-api" },
      ],
    });

    const first = await deploy({ config, client, readFile: async () => "" });
    expect(first.routes.existing).toEqual(["api.zyraxon.ai/*"]);
    expect(first.routes.created).toEqual([]);

    const pruned = await deploy({ config, client, readFile: async () => "", pruneRoutes: true });
    expect(pruned.routes.deleted).toEqual(["stale.zyraxon.ai/*"]);
    expect(routes.map((route) => route.pattern)).toEqual(["api.zyraxon.ai/*"]);
  });

  test("refuses to steal a route owned by another script", async () => {
    const config = await loadConfig({ toml: TOML });
    const { client } = fakeClient({ routes: [{ id: "r1", pattern: "api.zyraxon.ai/*", script: "someone-else" }] });
    await expect(deploy({ config, client, readFile: async () => "" })).rejects.toThrow(/already assigned/);
  });

  test("dry runs without a client and reports the plan", async () => {
    const config = await loadConfig({ toml: TOML });
    const summary = await deploy({ config, dryRun: true, readFile: async () => "" });
    expect(summary.dryRun).toBe(true);
    expect(summary.routes.created).toEqual(["api.zyraxon.ai/*"]);
    expect(summary.uploaded).toBeUndefined();
  });

  test("requires a client and an account id", async () => {
    const config = await loadConfig({ toml: TOML.replace('account_id = "acc-123"', "") });
    await expect(deploy({ config, readFile: async () => "" })).rejects.toThrow(DeployError);
    const { client } = fakeClient();
    const noAccount = { ...client, accountId: undefined };
    await expect(deploy({ config, client: noAccount, readFile: async () => "" })).rejects.toThrow(/account_id is required/);
  });

  test("deploys environment overrides", async () => {
    const config = await loadConfig({ toml: TOML });
    const { client, uploads } = fakeClient();
    const summary = await deploy({ config, client, environment: "staging", readFile: async () => "" });
    expect(summary.scriptName).toBe("zyraxon-api-staging");
    expect(uploads[0]!.name).toBe("zyraxon-api-staging");
  });
});

describe("platform helpers", () => {
  test("writes, lists and deletes secrets", async () => {
    const { client, requests } = fakeClient();
    expect(await putSecret(client, { scriptName: "zyraxon-api", name: "API_KEY", value: "s3cret" })).toEqual({ name: "API_KEY", type: "secret_text" });
    expect(requests[0]).toMatchObject({
      method: "PUT",
      path: "/accounts/acc-123/workers/scripts/zyraxon-api/secrets",
      body: { name: "API_KEY", text: "s3cret", type: "secret_text" },
    });
    await deleteSecret(client, "zyraxon-api", "API_KEY");
    expect(requests[1]!.method).toBe("DELETE");
  });

  test("executes D1 statements", async () => {
    const { client, requests } = fakeClient();
    const result = await executeD1(client, { databaseId: "db-1", sql: "select 1", params: [] });
    expect(result.rows).toEqual([{ ok: 1 }]);
    expect(requests[0]!.path).toBe("/accounts/acc-123/d1/database/db-1/query");
  });

  test("lists and writes KV values", async () => {
    const { client, requests } = fakeClient();
    expect((await kvList(client, { namespaceId: "kv-1", prefix: "user:" })).map((key) => key.name)).toEqual(["a", "b"]);
    await kvPut(client, { namespaceId: "kv-1", key: "user:1", value: "ada", expirationTtl: 60 });
    expect(await kvGet(client, { namespaceId: "kv-1", key: "user:1" })).toBe("value");
    expect(requests[1]!.path).toContain("/values/user%3A1");
    expect(requests[1]!.query).toEqual({ expiration_ttl: 60 });
  });
});

describe("cli", () => {
  test("parses flags and positionals", () => {
    expect(parseArgs(["deploy", "--env", "staging", "--dry-run", "--config=wrangler.toml"])).toEqual({
      command: "deploy",
      positionals: [],
      flags: { env: "staging", "dry-run": true, config: "wrangler.toml" },
    });
  });

  test("deploys in dry-run mode from a config file", async () => {
    const lines: string[] = [];
    const code = await runCli({
      argv: ["deploy", "--config", "wrangler.toml", "--dry-run"],
      stdout: (line) => lines.push(line),
      stderr: (line) => lines.push(`ERR ${line}`),
      readFile: async (path) => (path === "wrangler.toml" ? TOML : "// main"),
    });
    expect(code).toBe(0);
    expect(lines).toContain("script: zyraxon-api");
    expect(lines).toContain("routes created: api.zyraxon.ai/*");
    expect(lines).toContain("dry run: no changes were sent to Cloudflare");
  });

  test("deploys through an injected client", async () => {
    const { client, uploads } = fakeClient();
    const lines: string[] = [];
    const code = await runCli({
      argv: ["deploy", "--config", "wrangler.toml"],
      stdout: (line) => lines.push(line),
      clientFactory: () => client,
      readFile: async (path) => (path === "wrangler.toml" ? TOML : "// main"),
    });
    expect(code).toBe(0);
    expect(uploads).toHaveLength(1);
    expect(lines.at(-1)).toBe("deployed (script-1)");
  });

  test("prints types and writes them to a file", async () => {
    const lines: string[] = [];
    await runCli({
      argv: ["types", "--config", "wrangler.toml"],
      stdout: (line) => lines.push(line),
      readFile: async () => TOML,
    });
    expect(lines.join("\n")).toContain("CACHE: KVNamespace;");

    const path = `${import.meta.dir}/tmp-worker-configuration.d.ts`;
    await runCli({ argv: ["types", "--config", "wrangler.toml", "--out", path], stdout: () => {}, readFile: async () => TOML });
    expect(await Bun.file(path).text()).toContain("interface Env {");
    await Bun.file(path).delete();
  });

  test("reports errors and unknown commands", async () => {
    const lines: string[] = [];
    const code = await runCli({
      argv: ["secret:put", "API_KEY", "--config", "wrangler.toml"],
      stdout: (line) => lines.push(line),
      stderr: (line) => lines.push(line),
      readFile: async () => TOML,
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("provide --value");

    const help = await runCli({ argv: ["nope"], stdout: (line) => lines.push(line) });
    expect(help).toBe(1);
  });
});
