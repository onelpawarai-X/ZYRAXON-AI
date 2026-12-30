// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Wrangler config loading, environment merging, binding extraction and type
 * generation.
 */
import { parseToml } from "./toml";
import type { WorkerBinding, WorkerModule } from "@zyraxon-ai/own-cloudflare-sdk";

export interface WranglerConfig {
  name: string;
  main: string;
  compatibility_date?: string;
  compatibility_flags?: string[];
  account_id?: string;
  workers_dev?: boolean;
  routes?: Array<{ pattern: string; zone_name?: string; zone_id?: string; custom_domain?: boolean }>;
  vars?: Record<string, string | number | boolean>;
  kv_namespaces?: Array<{ binding: string; id: string; preview_id?: string }>;
  r2_buckets?: Array<{ binding: string; bucket_name: string; preview_bucket_name?: string }>;
  d1_databases?: Array<{ binding: string; database_name?: string; database_id: string }>;
  durable_objects?: { bindings?: Array<{ name: string; class_name: string; script_name?: string }> };
  services?: Array<{ binding: string; service: string; environment?: string }>;
  queues?: { producers?: Array<{ binding: string; queue: string }>; consumers?: Array<{ queue: string; max_batch_size?: number }> };
  assets?: { directory?: string; binding?: string };
  vars_env?: Record<string, Record<string, string | number | boolean>>;
  env?: Record<string, Partial<WranglerConfig>>;
  [key: string]: unknown;
}

export class ConfigError extends Error {
  constructor(
    message: string,
    readonly issues: string[] = [],
  ) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Strips comments and trailing commas from JSONC. */
export function parseJsonc(input: string): unknown {
  let output = "";
  let inString = false;
  for (let index = 0; index < input.length; index++) {
    const character = input[index]!;
    if (inString) {
      output += character;
      if (character === "\\") {
        output += input[index + 1] ?? "";
        index += 1;
      } else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      output += character;
      continue;
    }
    if (character === "/" && input[index + 1] === "/") {
      while (index < input.length && input[index] !== "\n") index += 1;
      output += "\n";
      continue;
    }
    if (character === "/" && input[index + 1] === "*") {
      index += 2;
      while (index < input.length && !(input[index] === "*" && input[index + 1] === "/")) index += 1;
      index += 1;
      continue;
    }
    output += character;
  }
  return JSON.parse(output.replace(/,(\s*[}\]])/g, "$1"));
}

export interface LoadConfigOptions {
  toml?: string;
  jsonc?: string;
  json?: unknown;
  path?: string;
}

/** Parses a config from text or from a file on disk. */
export async function loadConfig(options: LoadConfigOptions): Promise<WranglerConfig> {
  let raw: unknown;
  if (options.json !== undefined) raw = options.json;
  else if (options.toml !== undefined) raw = parseToml(options.toml);
  else if (options.jsonc !== undefined) raw = parseJsonc(options.jsonc);
  else if (options.path) {
    const text = await Bun.file(options.path).text();
    raw = options.path.endsWith(".toml") ? parseToml(text) : parseJsonc(text);
  } else {
    throw new ConfigError("no config source provided");
  }
  return validateConfig(raw);
}

/** Validates required fields and normalises defaults. */
export function validateConfig(raw: unknown): WranglerConfig {
  if (!raw || typeof raw !== "object") throw new ConfigError("config must be an object");
  const config = raw as WranglerConfig;
  const issues: string[] = [];
  if (!config.name || typeof config.name !== "string") issues.push("name is required");
  if (!config.main || typeof config.main !== "string") issues.push("main is required");
  if (config.compatibility_date && !/^\d{4}-\d{2}-\d{2}$/.test(config.compatibility_date)) {
    issues.push("compatibility_date must be YYYY-MM-DD");
  }
  for (const [index, route] of (config.routes ?? []).entries()) {
    if (!route.pattern) issues.push(`routes[${index}].pattern is required`);
  }
  for (const [index, namespace] of (config.kv_namespaces ?? []).entries()) {
    if (!namespace.binding) issues.push(`kv_namespaces[${index}].binding is required`);
    if (!namespace.id) issues.push(`kv_namespaces[${index}].id is required`);
  }
  if (issues.length > 0) throw new ConfigError(`invalid Wrangler config: ${issues.join(", ")}`, issues);
  return { workers_dev: true, ...config };
}

/** Merges `env.<name>` over the top-level config (Wrangler semantics). */
export function resolveEnvironment(config: WranglerConfig, environment?: string): WranglerConfig {
  if (!environment || environment === "production") return config;
  const overrides = config.env?.[environment];
  if (!overrides) throw new ConfigError(`environment "${environment}" is not defined in the config`);
  const merged: WranglerConfig = { ...config, ...overrides };
  merged.name = overrides.name ?? `${config.name}-${environment}`;
  merged.env = config.env;
  return merged;
}

/** Translates config sections into Worker bindings. */
export function extractBindings(config: WranglerConfig): WorkerBinding[] {
  const bindings: WorkerBinding[] = [];
  for (const [name, value] of Object.entries(config.vars ?? {})) {
    bindings.push(typeof value === "string" ? { type: "plain_text", name, text: value } : { type: "json", name, json: value });
  }
  for (const namespace of config.kv_namespaces ?? []) {
    bindings.push({ type: "kv_namespace", name: namespace.binding, namespace_id: namespace.id });
  }
  for (const bucket of config.r2_buckets ?? []) {
    bindings.push({ type: "r2_bucket", name: bucket.binding, bucket_name: bucket.bucket_name });
  }
  for (const database of config.d1_databases ?? []) {
    bindings.push({ type: "d1", name: database.binding, database_id: database.database_id });
  }
  for (const durable of config.durable_objects?.bindings ?? []) {
    bindings.push({ type: "durable_object_namespace", name: durable.name, class_name: durable.class_name, script_name: durable.script_name });
  }
  for (const service of config.services ?? []) {
    bindings.push({ type: "service", name: service.binding, service: service.service, environment: service.environment });
  }
  for (const producer of config.queues?.producers ?? []) {
    bindings.push({ type: "queue", name: producer.binding, queue_name: producer.queue });
  }
  if (config.assets?.binding) bindings.push({ type: "assets", name: config.assets.binding });
  return bindings;
}

/** Emits a `worker-configuration.d.ts` describing the binding surface. */
export function generateTypes(config: WranglerConfig): string {
  const lines: string[] = ["// Generated by @zyraxon-ai/own-wrangler. Do not edit.", ""];
  const typeFor = (binding: WorkerBinding): string => {
    switch (binding.type) {
      case "kv_namespace":
        return "KVNamespace";
      case "r2_bucket":
        return "R2Bucket";
      case "d1":
        return "D1Database";
      case "durable_object_namespace":
        return "DurableObjectNamespace";
      case "service":
        return "Fetcher";
      case "queue":
        return "Queue";
      case "assets":
        return "Fetcher";
      case "json":
        return "unknown";
      default:
        return "string";
    }
  };

  lines.push("interface Env {");
  for (const binding of extractBindings(config)) {
    lines.push(`  ${binding.name}: ${typeFor(binding)};`);
  }
  lines.push("}", "");

  if (config.compatibility_date) {
    lines.push(`// compatibility_date: ${config.compatibility_date}`);
  }
  if (config.compatibility_flags?.length) {
    lines.push(`// compatibility_flags: ${config.compatibility_flags.join(", ")}`);
  }
  return `${lines.join("\n")}\n`;
}

/** Reads the configured module graph for upload. */
export async function collectModules(config: WranglerConfig, readFile: (path: string) => Promise<string> = (path) => Bun.file(path).text()): Promise<WorkerModule[]> {
  const mainContent = await readFile(config.main);
  const modules: WorkerModule[] = [{ name: config.main.split("/").pop()!, content: mainContent, contentType: "application/javascript+module" }];
  const additional = (config as { additional_modules?: string[] }).additional_modules ?? [];
  for (const path of additional) {
    modules.push({ name: path.split("/").pop()!, content: await readFile(path), contentType: "application/javascript+module" });
  }
  return modules;
}
