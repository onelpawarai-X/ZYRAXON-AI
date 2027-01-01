// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Worker bundling and the Vite-style plugin surface.
 *
 * `buildWorker` drives `Bun.build` and writes a `worker-manifest.json` that the
 * deploy layer consumes. `cloudflare()` returns a plugin object with the hooks
 * Vite calls (`config`, `configResolved`, `configureServer`, `buildStart`,
 * `generateBundle`, `closeBundle`) without importing Vite types.
 */
import { type BindingConfig, createEnv } from "./bindings";
import type { DevServer } from "./dev";

export interface BuildOptions {
  root?: string;
  entry?: string;
  outDir?: string;
  minify?: boolean;
  sourcemap?: boolean;
  define?: Record<string, string>;
  compatibilityDate?: string;
  compatibilityFlags?: string[];
  bindings?: BindingConfig;
  external?: string[];
}

export interface BuildArtifact {
  path: string;
  size: number;
  kind: "entry" | "chunk" | "asset";
}

export interface BuildResult {
  success: boolean;
  outDir: string;
  artifacts: BuildArtifact[];
  manifestPath: string;
  logs: string[];
}

export interface WorkerManifest {
  entry: string;
  compatibilityDate?: string;
  compatibilityFlags?: string[];
  files: BuildArtifact[];
  builtAt: string;
}

export class BuildError extends Error {
  constructor(
    message: string,
    readonly logs: string[] = [],
  ) {
    super(message);
    this.name = "BuildError";
  }
}

const WORKER_TARGET = "bun";

export async function buildWorker(options: BuildOptions = {}): Promise<BuildResult> {
  const root = options.root ?? process.cwd();
  const entry = options.entry ?? "src/index.ts";
  const entryPath = entry.startsWith("/") ? entry : `${root}/${entry}`;
  const outDir = options.outDir ?? `${root}/dist`;

  if (!(await Bun.file(entryPath).exists())) throw new BuildError(`entry not found: ${entryPath}`);

  let result: Awaited<ReturnType<typeof Bun.build>>;
  try {
    result = await Bun.build({
      entrypoints: [entryPath],
      outdir: outDir,
      target: WORKER_TARGET,
      format: "esm",
      minify: options.minify ?? false,
      sourcemap: options.sourcemap ? "external" : "none",
      define: options.define,
      external: options.external,
    });
  } catch (error) {
    throw new BuildError(`build failed for ${entryPath}: ${(error as Error).message}`);
  }

  const logs = result.logs.map((log) => String(log.message ?? log));
  if (!result.success) throw new BuildError(`build failed for ${entryPath}`, logs);

  const artifacts: BuildArtifact[] = [];
  for (const output of result.outputs) {
    const size = (await Bun.file(output.path).stat()).size;
    artifacts.push({ path: output.path, size, kind: output.kind === "entry-point" ? "entry" : output.kind === "asset" ? "asset" : "chunk" });
  }

  const manifest: WorkerManifest = {
    entry: artifacts.find((artifact) => artifact.kind === "entry")?.path ?? artifacts[0]?.path ?? "",
    compatibilityDate: options.compatibilityDate,
    compatibilityFlags: options.compatibilityFlags,
    files: artifacts,
    builtAt: new Date().toISOString(),
  };
  const manifestPath = `${outDir}/worker-manifest.json`;
  await Bun.write(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  return { success: true, outDir, artifacts, manifestPath, logs };
}

/** Loads a built worker and runs a request against it (used by smoke tests). */
export async function runWorker(
  modulePath: string,
  request: Request,
  options: { bindings?: BindingConfig } = {},
): Promise<Response> {
  const loaded = (await import(`${modulePath}?v=${Date.now()}`)) as { default?: { fetch(request: Request, env: unknown, context: unknown): Promise<Response> } };
  if (!loaded.default?.fetch) throw new BuildError(`built module ${modulePath} has no default fetch handler`);
  const env = createEnv({ bindings: options.bindings });
  return loaded.default.fetch(request, env, { waitUntil: () => {}, passThroughOnException: () => {} });
}

// -------------------------------------------------------------------- plugin

export interface PluginContext {
  emitFile(file: { type: "asset"; fileName: string; source: string | Uint8Array }): string;
  warn(message: string): void;
  error(message: string): never;
}

export interface ResolvedConfigLike {
  root: string;
  command: "build" | "serve";
  build: { outDir: string };
  mode: string;
}

export interface PluginServerLike {
  middlewares: { use(path: string, handler: (request: Request, next: () => Promise<Response>) => Promise<Response>): void };
  httpServer?: { once(event: string, handler: () => void): void };
}

export interface CloudflarePluginOptions {
  entry?: string;
  assetsDir?: string;
  outDir?: string;
  minify?: boolean;
  compatibilityDate?: string;
  compatibilityFlags?: string[];
  bindings?: BindingConfig;
  /** Enables the dev middleware (default true). */
  dev?: boolean;
}

export interface CloudflarePlugin {
  name: string;
  config(userConfig: Record<string, unknown>, env: { command: string }): Record<string, unknown>;
  configResolved(config: ResolvedConfigLike): void;
  configureServer(server: PluginServerLike): void;
  buildStart(this: PluginContext): Promise<void>;
  generateBundle(this: PluginContext): void;
  closeBundle(): Promise<void>;
  api: { options: CloudflarePluginOptions; devServer?: DevServer };
}

export function cloudflare(options: CloudflarePluginOptions = {}): CloudflarePlugin {
  const state: CloudflarePlugin["api"] = { options };

  return {
    name: "zyraxon:cloudflare",
    api: state,

    config(userConfig, env) {
      const root = typeof userConfig.root === "string" ? userConfig.root : process.cwd();
      return {
        ...userConfig,
        root,
        build: {
          ...(userConfig.build as Record<string, unknown> | undefined),
          outDir: options.outDir ?? (env.command === "build" ? "dist" : ".wrangler/tmp"),
          ssr: true,
        },
        define: {
          __WORKER__: "true",
          ...(userConfig.define as Record<string, string> | undefined),
        },
      };
    },

    configResolved(config) {
      state.options = {
        ...options,
        entry: options.entry ?? "src/index.ts",
        outDir: options.outDir ?? `${config.root}/${config.build.outDir}`,
      };
    },

    configureServer(server) {
      if (options.dev === false) return;
      server.middlewares.use("/", async (request, next) => {
        const { createDevServer } = await import("./dev");
        state.devServer ??= await createDevServer({
          root: process.cwd(),
          entry: state.options.entry,
          assetsDir: state.options.assetsDir,
          bindings: state.options.bindings,
          watch: false,
        });
        const response = await state.devServer.handleRequest(request);
        return response ?? next();
      });
    },

    async buildStart() {
      const result = await buildWorker({
        entry: state.options.entry,
        outDir: state.options.outDir,
        minify: state.options.minify,
        compatibilityDate: state.options.compatibilityDate,
        compatibilityFlags: state.options.compatibilityFlags,
        bindings: state.options.bindings,
      });
      for (const artifact of result.artifacts) {
        this.emitFile({
          type: "asset",
          fileName: `worker/${artifact.path.split("/").pop()!}`,
          source: await Bun.file(artifact.path).arrayBuffer().then((buffer) => new Uint8Array(buffer)),
        });
      }
      this.warn(`built ${result.artifacts.length} worker artifact(s) into ${result.outDir}`);
    },

    generateBundle() {
      // Worker artifacts were emitted during buildStart.
    },

    async closeBundle() {
      await state.devServer?.close();
      state.devServer = undefined;
    },
  };
}
