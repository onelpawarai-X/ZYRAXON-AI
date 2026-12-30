// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BuildError,
  MemoryD1,
  MemoryKv,
  MemoryR2,
  type WorkerModule,
  buildWorker,
  cloudflare,
  createDevServer,
  createEnv,
  runWorker,
} from "../src/index";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "zyraxon-cf-"));
  dirs.push(dir);
  return dir;
}

const WORKER_SOURCE = `
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/kv") {
      await env.CACHE.put("hits", String(Number((await env.CACHE.get("hits")) ?? 0) + 1));
      return Response.json({ hits: await env.CACHE.get("hits"), greeting: env.GREETING });
    }
    if (url.pathname === "/r2") {
      await env.BUCKET.put("file.txt", "hello r2", { httpMetadata: { contentType: "text/plain" } });
      const object = await env.BUCKET.get("file.txt");
      return new Response(await object.text(), { headers: { "content-type": "text/plain" } });
    }
    if (url.pathname === "/d1") {
      const rows = await env.DB.prepare("select 1 as one").bind().all();
      return Response.json(rows);
    }
    if (url.pathname === "/boom") throw new Error("worker exploded");
    return new Response("worker:" + url.pathname);
  },
};
`;

async function writeProject(source = WORKER_SOURCE) {
  const dir = tempDir();
  await Bun.write(join(dir, "src/index.ts"), source);
  await Bun.write(join(dir, "public/index.html"), "<!doctype html><title>zyraxon</title>");
  await Bun.write(join(dir, "public/app.css"), "body{color:red}");
  return dir;
}

describe("dev server", () => {
  test("serves worker responses with in-memory bindings over HTTP", async () => {
    const root = await writeProject();
    const server = await createDevServer({
      root,
      entry: "src/index.ts",
      assetsDir: join(root, "public"),
      bindings: { vars: { GREETING: "hi" }, kv: ["CACHE"], r2: ["BUCKET"] },
      watch: false,
    });

    try {
      const first = await fetch(`${server.url}/kv`);
      expect(await first.json()).toEqual({ hits: "1", greeting: "hi" });
      const second = await fetch(`${server.url}/kv`);
      expect(await second.json()).toEqual({ hits: "2", greeting: "hi" });

      const r2 = await fetch(`${server.url}/r2`);
      expect(await r2.text()).toBe("hello r2");

      const passthrough = await fetch(`${server.url}/anything`);
      expect(await passthrough.text()).toBe("worker:/anything");
    } finally {
      await server.close();
    }
  });

  test("serves static assets, SPA fallback and 404s for missing assets", async () => {
    const root = await writeProject();
    const server = await createDevServer({ root, assetsDir: join(root, "public"), watch: false, bindings: {} });
    try {
      const html = await fetch(`${server.url}/`);
      expect(html.headers.get("content-type")).toContain("text/html");
      expect(await html.text()).toContain("zyraxon");

      const css = await fetch(`${server.url}/app.css`);
      expect(css.headers.get("content-type")).toContain("text/css");
      expect(await css.text()).toBe("body{color:red}");

      const missing = await fetch(`${server.url}/nope.js`);
      expect(missing.status).toBe(404);
    } finally {
      await server.close();
    }
  });

  test("returns 500 with the error message when the worker throws", async () => {
    const root = await writeProject();
    const server = await createDevServer({ root, watch: false, bindings: {} });
    try {
      const response = await fetch(`${server.url}/boom`);
      expect(response.status).toBe(500);
      expect(await response.text()).toContain("worker exploded");
    } finally {
      await server.close();
    }
  });

  test("hot reloads the worker module", async () => {
    const root = await writeProject();
    const server = await createDevServer({ root, watch: false, bindings: {} });
    try {
      expect(await (await fetch(`${server.url}/x`)).text()).toBe("worker:/x");
      await Bun.write(join(root, "src/index.ts"), `export default { fetch() { return new Response("v2"); } };`);
      await server.reload();
      expect(server.reloads).toBe(1);
      expect(await (await fetch(`${server.url}/x`)).text()).toBe("v2");
    } finally {
      await server.close();
    }
  });

  test("injects a D1 executor and reports missing executors clearly", async () => {
    const root = await writeProject();
    const queries: string[] = [];
    const server = await createDevServer({
      root,
      watch: false,
      bindings: { d1: ["DB"] },
      d1Executor: async (sql) => {
        queries.push(sql);
        return { results: [{ one: 1 }], meta: { duration: 0.1 } };
      },
    });
    try {
      expect(await (await fetch(`${server.url}/d1`)).json()).toEqual({ results: [{ one: 1 }], success: true, meta: { duration: 0.1 } });
      expect(queries).toEqual(["select 1 as one"]);
    } finally {
      await server.close();
    }

    const bare = await createDevServer({ root, watch: false, bindings: { d1: ["DB"] } });
    try {
      const response = await fetch(`${bare.url}/d1`);
      expect(response.status).toBe(500);
      expect(await response.text()).toContain("no executor configured");
    } finally {
      await bare.close();
    }
  });

  test("uses an injected loader", async () => {
    const module: { default: WorkerModule } = { default: { fetch: () => new Response("injected") } };
    const server = await createDevServer({ entry: "/virtual/index.ts", watch: false, loader: async () => module });
    try {
      expect(await (await fetch(`${server.url}/`)).text()).toBe("injected");
    } finally {
      await server.close();
    }
  });
});

describe("bindings", () => {
  test("KV honours expiry, prefix listing and pagination", async () => {
    let now = 0;
    const kv = new MemoryKv(() => now);
    await kv.put("user:1", "ada", { metadata: { role: "admin" } });
    await kv.put("user:2", "bob", { expirationTtl: 60 });
    await kv.put("other", "x");

    expect(await kv.get("user:1")).toBe("ada");
    expect(await kv.getWithMetadata("user:1")).toEqual({ value: "ada", metadata: { role: "admin" } });

    now = 61_000;
    expect(await kv.get("user:2")).toBeNull();

    const page = await kv.list({ prefix: "user:", limit: 1 });
    expect(page.keys.map((key) => key.name)).toEqual(["user:1"]);
    expect(page.list_complete).toBe(true);

    await kv.put("user:3", "cy");
    const paged = await kv.list({ prefix: "user:", limit: 1 });
    expect(paged.list_complete).toBe(false);
    expect(paged.cursor).toBe("1");
  });

  test("R2 supports ranged reads and metadata", async () => {
    const r2 = new MemoryR2();
    const object = await r2.put("docs/a.txt", "0123456789", { httpMetadata: { contentType: "text/plain" }, customMetadata: { owner: "ada" } });
    expect(object.size).toBe(10);
    expect(object.customMetadata).toEqual({ owner: "ada" });

    const ranged = await r2.get("docs/a.txt", { range: { offset: 2, length: 3 } });
    expect(await ranged!.text()).toBe("234");

    expect((await r2.list({ prefix: "docs/" })).objects).toHaveLength(1);
    await r2.delete("docs/a.txt");
    expect(await r2.head("docs/a.txt")).toBeNull();
  });

  test("D1 requires an executor", async () => {
    const d1 = new MemoryD1(undefined);
    await expect(d1.prepare("select 1").all()).rejects.toThrow(/no executor configured/);
  });

  test("createEnv wires vars and bindings", () => {
    const env = createEnv({ bindings: { vars: { A: "1" }, kv: ["KV"], r2: ["R2"], d1: ["DB"] } });
    expect(env.A).toBe("1");
    expect(env.KV).toBeInstanceOf(MemoryKv);
    expect(env.R2).toBeInstanceOf(MemoryR2);
    expect(env.DB).toBeInstanceOf(MemoryD1);
  });
});

describe("build", () => {
  test("bundles the worker, writes a manifest and the artifact runs", async () => {
    const root = await writeProject();
    const result = await buildWorker({ root, entry: "src/index.ts", minify: true, compatibilityDate: "2024-11-01" });
    expect(result.success).toBe(true);
    expect(result.artifacts.length).toBeGreaterThan(0);

    const manifest = (await Bun.file(result.manifestPath).json()) as { entry: string; compatibilityDate: string; files: unknown[] };
    expect(manifest.compatibilityDate).toBe("2024-11-01");
    expect(manifest.entry.endsWith(".js")).toBe(true);
    expect(manifest.files.length).toBe(result.artifacts.length);

    const response = await runWorker(manifest.entry, new Request("https://worker.test/kv"), {
      bindings: { vars: { GREETING: "hey" }, kv: ["CACHE"] },
    });
    expect(await response.json()).toEqual({ hits: "1", greeting: "hey" });
  });

  test("reports missing entries and build failures", async () => {
    const root = tempDir();
    await expect(buildWorker({ root, entry: "src/missing.ts" })).rejects.toThrow(BuildError);

    await Bun.write(join(root, "src/index.ts"), "export default { fetch( }");
    await expect(buildWorker({ root, entry: "src/index.ts" })).rejects.toThrow(/build failed/);
  });
});

describe("plugin", () => {
  test("provides Vite-compatible defaults and resolved options", () => {
    const plugin = cloudflare({ entry: "src/index.ts", compatibilityDate: "2024-11-01" });
    expect(plugin.name).toBe("zyraxon:cloudflare");

    const config = plugin.config({ root: "/tmp/app" }, { command: "build" });
    expect(config).toMatchObject({ root: "/tmp/app", build: { outDir: "dist", ssr: true }, define: { __WORKER__: "true" } });

    plugin.configResolved({ root: "/tmp/app", command: "build", build: { outDir: "dist" }, mode: "production" });
    expect(plugin.api.options).toMatchObject({ entry: "src/index.ts", outDir: "/tmp/app/dist" });
  });

  test("buildStart emits worker assets", async () => {
    const root = await writeProject();
    const plugin = cloudflare({ entry: "src/index.ts", outDir: join(root, "dist") });
    const emitted: Array<{ fileName: string; size: number }> = [];
    const warnings: string[] = [];

    const context = {
      emitFile: (file: { fileName: string; source: string | Uint8Array }) => {
        emitted.push({ fileName: file.fileName, size: typeof file.source === "string" ? file.source.length : file.source.byteLength });
        return file.fileName;
      },
      warn: (message: string) => void warnings.push(message),
      error: (message: string) => {
        throw new Error(message);
      },
    };

    const previous = process.cwd();
    process.chdir(root);
    try {
      await plugin.buildStart.call(context);
    } finally {
      process.chdir(previous);
    }

    expect(emitted.length).toBeGreaterThan(0);
    expect(emitted[0]!.fileName.startsWith("worker/")).toBe(true);
    expect(warnings[0]).toContain("built");
    await plugin.closeBundle();
  });

  test("configureServer proxies requests to the dev worker", async () => {
    const root = await writeProject();
    const previous = process.cwd();
    process.chdir(root);
    let middleware: ((request: Request, next: () => Promise<Response>) => Promise<Response>) | undefined;
    const plugin = cloudflare({ entry: "src/index.ts", bindings: { vars: { GREETING: "hi" }, kv: ["CACHE"] } });
    try {
      plugin.configureServer({
        middlewares: {
          use: (_path, handler) => {
            middleware = handler;
          },
        },
      });
      expect(middleware).toBeDefined();
      const response = await middleware!(new Request("http://local/kv"), async () => new Response("next"));
      expect(await response.json()).toEqual({ hits: "1", greeting: "hi" });
    } finally {
      await plugin.closeBundle();
      process.chdir(previous);
    }
  });
});
