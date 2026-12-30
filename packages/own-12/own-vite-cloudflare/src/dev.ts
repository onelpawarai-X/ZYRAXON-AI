// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Cloudflare dev server.
 *
 * Runs the Worker entry in-process behind `Bun.serve`, injecting in-memory
 * bindings, serving static assets from a directory, falling back to
 * `index.html` for SPA routes, and hot-reloading the Worker when its module
 * changes on disk.
 */
import { type BindingConfig, type D1Executor, type WorkerEnv, createEnv } from "./bindings";

export interface DevServerOptions {
  /** Worker entry module (default `src/index.ts`). */
  entry?: string;
  root?: string;
  port?: number;
  hostname?: string;
  /** Directory of static assets to serve before hitting the Worker. */
  assetsDir?: string;
  /** SPA fallback file inside `assetsDir` (default `index.html`). */
  spaFallback?: string;
  bindings?: BindingConfig;
  d1Executor?: D1Executor;
  /** Watch the entry and its imports for changes (default true). */
  watch?: boolean;
  compatibilityDate?: string;
  log?: (message: string) => void;
  /** Overrides `import()` for tests and custom loaders. */
  loader?: (path: string) => Promise<{ default?: WorkerModule }>;
}

export interface WorkerModule {
  fetch(request: Request, env: WorkerEnv, context: ExecutionContextLike): Promise<Response> | Response;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface DevServer {
  url: string;
  port: number;
  env: WorkerEnv;
  reload(): Promise<void>;
  handleRequest(request: Request): Promise<Response>;
  close(): Promise<void>;
  reloads: number;
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

export async function createDevServer(options: DevServerOptions = {}): Promise<DevServer> {
  const root = options.root ?? process.cwd();
  const entry = options.entry ?? "src/index.ts";
  const entryPath = entry.startsWith("/") ? entry : `${root}/${entry}`;
  let loadCount = 0;
  const load =
    options.loader ??
    (async (path: string) => {
      loadCount += 1;
      // A counter (not a timestamp) guarantees a fresh module instance even
      // when reloads happen within the same millisecond.
      return (await import(`${path}?v=${loadCount}`)) as { default?: WorkerModule };
    });
  const env = createEnv({ bindings: options.bindings, d1Executor: options.d1Executor });
  const log = options.log ?? (() => {});
  let module = await load(entryPath);
  let reloads = 0;
  let watcher: { close(): void } | undefined;

  const context: ExecutionContextLike = {
    waitUntil: () => {},
    passThroughOnException: () => {},
  };

  const serveAsset = async (pathname: string): Promise<Response | undefined> => {
    if (!options.assetsDir) return undefined;
    const decoded = decodeURIComponent(pathname === "/" ? `/${options.spaFallback ?? "index.html"}` : pathname);
    const candidate = `${options.assetsDir}${decoded}`;
    if (!candidate.startsWith(options.assetsDir)) return new Response("Forbidden", { status: 403 });
    const file = Bun.file(candidate);
    if (await file.exists()) {
      const extension = candidate.slice(candidate.lastIndexOf("."));
      return new Response(file, { headers: { "content-type": MIME_TYPES[extension] ?? "application/octet-stream" } });
    }
    return undefined;
  };

  const handleRequest = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const isAssetRequest = url.pathname !== "/" && /\.[a-z0-9]+$/i.test(url.pathname);
    const asset = await serveAsset(url.pathname);
    if (asset) return asset;
    if (isAssetRequest) return new Response("Not found", { status: 404 });

    try {
      const handler = module.default;
      if (!handler?.fetch) throw new Error(`worker entry ${entry} has no default fetch handler`);
      return await handler.fetch(request, env, context);
    } catch (error) {
      log(`worker error: ${(error as Error).message}`);
      if (options.assetsDir && options.spaFallback !== undefined) {
        const fallback = await serveAsset(`/${options.spaFallback}`);
        if (fallback) return fallback;
      }
      return new Response(`Internal Server Error: ${(error as Error).message}`, { status: 500 });
    }
  };

  const reload = async () => {
    module = await load(entryPath);
    reloads += 1;
    log(`reloaded ${entry}`);
  };

  const server = Bun.serve({
    port: options.port ?? 0,
    hostname: options.hostname ?? "127.0.0.1",
    fetch: (request) => handleRequest(request),
  });

  if (options.watch !== false) {
    try {
      const fs = await import("node:fs");
      watcher = fs.watch(root, { recursive: true }, (_event, filename) => {
        if (!filename) return;
        if (filename.includes("node_modules") || filename.startsWith(".")) return;
        if (!/\.(ts|tsx|js|jsx|mjs)$/.test(String(filename))) return;
        void reload().catch((error) => log(`reload failed: ${(error as Error).message}`));
      });
    } catch {
      // Watching is best-effort (some sandboxes disallow it).
    }
  }

  return {
    url: `http://${server.hostname}:${server.port ?? 0}`,
    port: server.port ?? 0,
    env,
    reload,
    handleRequest,
    get reloads() {
      return reloads;
    },
    async close() {
      watcher?.close();
      server.stop(true);
    },
  };
}
