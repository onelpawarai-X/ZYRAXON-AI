// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Deploy orchestration: module upload, route sync, secrets, D1 and KV helpers,
 * plus a small CLI. All API access goes through a structurally typed client so
 * `@zyraxon-ai/own-cloudflare-sdk` (or a test double) can be injected.
 */
import type { WorkerBinding, WorkerModule } from "@zyraxon-ai/own-cloudflare-sdk";
import { type WranglerConfig, collectModules, extractBindings, generateTypes, loadConfig, resolveEnvironment } from "./config";

export interface DeployClient {
  accountId?: string;
  request<T>(method: string, path: string, options?: { body?: unknown; query?: Record<string, unknown>; formData?: FormData; headers?: Record<string, string> }): Promise<{ result: T }>;
  workers(): {
    upload(name: string, script: { modules: WorkerModule[]; mainModule: string; compatibilityDate?: string; compatibilityFlags?: string[]; bindings?: WorkerBinding[] }): Promise<{ id?: string; etag?: string }>;
    routes: {
      list(query?: { zoneId?: string }): Promise<Array<{ id: string; pattern: string; script?: string }>>;
      create(route: { pattern: string; script?: string }): Promise<{ id: string; pattern: string; script?: string }>;
      delete(routeId: string): Promise<unknown>;
    };
  };
}

export interface DeployOptions {
  config: WranglerConfig;
  environment?: string;
  client?: DeployClient;
  dryRun?: boolean;
  readFile?: (path: string) => Promise<string>;
  /** Remove routes bound to this script that are absent from the config. */
  pruneRoutes?: boolean;
}

export interface DeploySummary {
  scriptName: string;
  environment: string | undefined;
  dryRun: boolean;
  modules: string[];
  bindings: Array<{ name: string; type: string }>;
  routes: { created: string[]; existing: string[]; deleted: string[] };
  uploaded: { id?: string; etag?: string } | undefined;
}

export class DeployError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeployError";
  }
}

export async function deploy(options: DeployOptions): Promise<DeploySummary> {
  const config = resolveEnvironment(options.config, options.environment);
  const modules = await collectModules(config, options.readFile);
  const bindings = extractBindings(config);
  const routes = config.routes ?? [];
  const summary: DeploySummary = {
    scriptName: config.name,
    environment: options.environment,
    dryRun: options.dryRun ?? false,
    modules: modules.map((module) => module.name),
    bindings: bindings.map((binding) => ({ name: binding.name, type: binding.type })),
    routes: { created: [], existing: [], deleted: [] },
    uploaded: undefined,
  };

  if (options.dryRun) {
    summary.routes.created = routes.map((route) => route.pattern);
    return summary;
  }

  const client = options.client;
  if (!client) throw new DeployError("a client is required for a non-dry-run deploy");
  if (!config.account_id && !client.accountId) throw new DeployError("account_id is required (config or client)");

  summary.uploaded = await client.workers().upload(config.name, {
    modules,
    mainModule: modules[0]!.name,
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags,
    bindings,
  });

  if (routes.length > 0) {
    const existing = await client.workers().routes.list();
    const scriptRoutes = existing.filter((route) => route.script === config.name);
    const wanted = new Set(routes.map((route) => route.pattern));

    for (const route of routes) {
      if (scriptRoutes.some((candidate) => candidate.pattern === route.pattern)) {
        summary.routes.existing.push(route.pattern);
        continue;
      }
      const conflicting = existing.find((candidate) => candidate.pattern === route.pattern);
      if (conflicting) {
        throw new DeployError(`route "${route.pattern}" is already assigned to another script`);
      }
      await client.workers().routes.create({ pattern: route.pattern, script: config.name });
      summary.routes.created.push(route.pattern);
    }

    if (options.pruneRoutes) {
      for (const route of scriptRoutes) {
        if (wanted.has(route.pattern)) continue;
        await client.workers().routes.delete(route.id);
        summary.routes.deleted.push(route.pattern);
      }
    }
  }

  return summary;
}

export interface SecretOptions {
  scriptName: string;
  name: string;
  value: string;
  type?: "secret_text" | "plain_text";
}

/** Creates or replaces a Worker secret. */
export async function putSecret(client: DeployClient, options: SecretOptions): Promise<{ name: string; type: string }> {
  const accountId = requireAccount(client);
  const response = await client.request<{ name: string; type: string }>("PUT", `/accounts/${accountId}/workers/scripts/${options.scriptName}/secrets`, {
    body: { name: options.name, text: options.value, type: options.type ?? "secret_text" },
  });
  return response.result;
}

/** Lists secret names (values are never returned by the API). */
export async function listSecrets(client: DeployClient, scriptName: string): Promise<Array<{ name: string; type: string }>> {
  const accountId = requireAccount(client);
  const response = await client.request<Array<{ name: string; type: string }>>("GET", `/accounts/${accountId}/workers/scripts/${scriptName}/secrets`);
  return response.result;
}

export async function deleteSecret(client: DeployClient, scriptName: string, name: string): Promise<void> {
  const accountId = requireAccount(client);
  await client.request<unknown>("DELETE", `/accounts/${accountId}/workers/scripts/${scriptName}/secrets/${name}`);
}

export interface D1QueryOptions {
  databaseId: string;
  sql: string;
  params?: unknown[];
}

/** Runs a statement against D1 and returns the rows. */
export async function executeD1(client: DeployClient, options: D1QueryOptions): Promise<{ rows: unknown[]; meta?: Record<string, unknown> }> {
  const accountId = requireAccount(client);
  const response = await client.request<Array<{ results?: unknown[]; success?: boolean; meta?: Record<string, unknown> }>>(
    "POST",
    `/accounts/${accountId}/d1/database/${options.databaseId}/query`,
    { body: { sql: options.sql, params: options.params ?? [] } },
  );
  const first = response.result?.[0];
  return { rows: first?.results ?? [], meta: first?.meta };
}

export interface KvOptions {
  namespaceId: string;
}

export async function kvList(client: DeployClient & { kv?: () => unknown }, options: KvOptions & { prefix?: string; limit?: number; cursor?: string }) {
  const accountId = requireAccount(client);
  const response = await client.request<Array<{ name: string; expiration?: number }>>(
    "GET",
    `/accounts/${accountId}/storage/kv/namespaces/${options.namespaceId}/keys`,
    { query: { prefix: options.prefix, limit: options.limit, cursor: options.cursor } },
  );
  return response.result;
}

export async function kvPut(client: DeployClient, options: KvOptions & { key: string; value: string; expirationTtl?: number }): Promise<void> {
  const accountId = requireAccount(client);
  await client.request<unknown>("PUT", `/accounts/${accountId}/storage/kv/namespaces/${options.namespaceId}/values/${encodeURIComponent(options.key)}`, {
    body: options.value,
    headers: { "content-type": "text/plain" },
    query: { expiration_ttl: options.expirationTtl },
  });
}

export async function kvGet(client: DeployClient, options: KvOptions & { key: string }): Promise<string | null> {
  const accountId = requireAccount(client);
  const response = await client.request<string | null>(
    "GET",
    `/accounts/${accountId}/storage/kv/namespaces/${options.namespaceId}/values/${encodeURIComponent(options.key)}`,
    { headers: { accept: "text/plain" } },
  );
  return response.result;
}

export async function kvDelete(client: DeployClient, options: KvOptions & { key: string }): Promise<void> {
  const accountId = requireAccount(client);
  await client.request<unknown>("DELETE", `/accounts/${accountId}/storage/kv/namespaces/${options.namespaceId}/values/${encodeURIComponent(options.key)}`);
}

function requireAccount(client: DeployClient): string {
  if (!client.accountId) throw new DeployError("client is missing accountId");
  return client.accountId;
}

// ----------------------------------------------------------------------- CLI

async function readConfig(path: string, readFile?: (path: string) => Promise<string>): Promise<WranglerConfig> {
  if (!readFile) return loadConfig({ path });
  const text = await readFile(path);
  return loadConfig(path.endsWith(".toml") ? { toml: text } : { jsonc: text });
}

export interface CliOptions {
  argv: string[];
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
  clientFactory?: (config: WranglerConfig) => DeployClient;
  readFile?: (path: string) => Promise<string>;
}

export interface ParsedArgs {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const [command = "help", ...rest] = argv;
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let index = 0; index < rest.length; index++) {
    const token = rest[index]!;
    if (token.startsWith("--")) {
      const [key, inlineValue] = token.slice(2).split("=");
      if (inlineValue !== undefined) flags[key!] = inlineValue;
      else if (rest[index + 1] && !rest[index + 1]!.startsWith("--")) {
        flags[key!] = rest[index + 1]!;
        index += 1;
      } else flags[key!] = true;
    } else positionals.push(token);
  }
  return { command, positionals, flags };
}

/** Runs a CLI command, returning the process exit code. */
export async function runCli(options: CliOptions): Promise<number> {
  const out = options.stdout ?? ((line: string) => process.stdout.write(`${line}\n`));
  const err = options.stderr ?? ((line: string) => process.stderr.write(`${line}\n`));
  const { command, positionals, flags } = parseArgs(options.argv);

  const configPath = typeof flags.config === "string" ? flags.config : "wrangler.toml";
  const environment = typeof flags.env === "string" ? flags.env : undefined;

  try {
    switch (command) {
      case "deploy": {
        const config = await readConfig(configPath, options.readFile);
        const client = flags["dry-run"] ? undefined : options.clientFactory?.(config);
        const summary = await deploy({
          config,
          environment,
          client,
          dryRun: Boolean(flags["dry-run"]),
          readFile: options.readFile,
          pruneRoutes: Boolean(flags["prune-routes"]),
        });
        out(`script: ${summary.scriptName}`);
        out(`modules: ${summary.modules.join(", ")}`);
        out(`bindings: ${summary.bindings.map((binding) => `${binding.name} (${binding.type})`).join(", ") || "none"}`);
        out(`routes created: ${summary.routes.created.join(", ") || "none"}`);
        if (summary.routes.existing.length > 0) out(`routes unchanged: ${summary.routes.existing.join(", ")}`);
        if (summary.dryRun) out("dry run: no changes were sent to Cloudflare");
        else out(`deployed${summary.uploaded?.id ? ` (${summary.uploaded.id})` : ""}`);
        return 0;
      }

      case "types": {
        const config = await readConfig(configPath, options.readFile);
        const types = generateTypes(resolveEnvironment(config, environment));
        const outPath = typeof flags.out === "string" ? flags.out : undefined;
        if (outPath) {
          await Bun.write(outPath, types);
          out(`wrote ${outPath}`);
        } else out(types);
        return 0;
      }

      case "secret:put": {
        const [name] = positionals;
        if (!name) throw new DeployError("secret:put requires a secret name");
        const value = typeof flags.value === "string" ? flags.value : process.env[`WRANGLER_SECRET_${name}`];
        if (!value) throw new DeployError("provide --value or set WRANGLER_SECRET_<NAME>");
        const config = await readConfig(configPath, options.readFile);
        const client = options.clientFactory?.(config);
        if (!client) throw new DeployError("a Cloudflare client is required");
        const result = await putSecret(client, { scriptName: config.name, name, value });
        out(`secret ${result.name} (${result.type}) written to ${config.name}`);
        return 0;
      }

      case "d1:execute": {
        const databaseId = typeof flags.database === "string" ? flags.database : positionals[0];
        const sql = typeof flags.sql === "string" ? flags.sql : positionals[1];
        if (!databaseId || !sql) throw new DeployError("d1:execute requires --database and --sql");
        const config = await readConfig(configPath, options.readFile);
        const client = options.clientFactory?.(config);
        if (!client) throw new DeployError("a Cloudflare client is required");
        const result = await executeD1(client, { databaseId, sql });
        out(JSON.stringify(result.rows));
        return 0;
      }

      case "kv:list": {
        const namespaceId = typeof flags.namespace === "string" ? flags.namespace : positionals[0];
        if (!namespaceId) throw new DeployError("kv:list requires --namespace");
        const config = await readConfig(configPath, options.readFile);
        const client = options.clientFactory?.(config);
        if (!client) throw new DeployError("a Cloudflare client is required");
        const keys = await kvList(client, { namespaceId, prefix: typeof flags.prefix === "string" ? flags.prefix : undefined });
        for (const key of keys) out(key.name);
        return 0;
      }

      case "help":
      default:
        out("usage: wrangler <deploy|types|secret:put|d1:execute|kv:list> [options]");
        out("  --config <path>       wrangler.toml or wrangler.jsonc (default: wrangler.toml)");
        out("  --env <name>          deploy environment section");
        out("  --dry-run             plan the deploy without calling Cloudflare");
        out("  --out <path>          write generated types to a file");
        out("  --database <id>       D1 database id (d1:execute)");
        out("  --sql <statement>     SQL to execute (d1:execute)");
        out("  --namespace <id>      KV namespace id (kv:list)");
        return command === "help" ? 0 : 1;
    }
  } catch (error) {
    err(`error: ${(error as Error).message}`);
    return 1;
  }
}
