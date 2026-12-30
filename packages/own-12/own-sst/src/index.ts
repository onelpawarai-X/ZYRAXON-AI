// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * SST-style infrastructure layer.
 *
 * `defineConfig`, `App`/`Stack`/`Resource` modelling, output/binding wiring,
 * dependency-ordered deploy plans with retries, and rollback of resources that
 * were created before a failure. Deploying is provider-agnostic: pass a
 * `ResourceProvider` (e.g. one backed by `@zyraxon-ai/own-cloudflare-sdk`).
 */

export interface SstConfig {
  app?: { name?: string; stage?: string; region?: string; removal?: RemovalPolicy };
  stacks?: Record<string, StackDefinition>;
}

export type RemovalPolicy = "retain" | "remove" | "retain-all";

export interface StackDefinition {
  resources: Record<string, ResourceDefinition>;
  outputs?: Record<string, { value: unknown; sensitive?: boolean }>;
}

export interface ResourceDefinition {
  type: string;
  properties?: Record<string, unknown>;
  /** Other resource keys (within the stack) this one depends on. */
  dependsOn?: string[];
}

export function defineConfig(config: SstConfig): SstConfig {
  return config;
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

export interface AppOptions {
  name: string;
  stage?: string;
  region?: string;
  removal?: RemovalPolicy;
}

export class App {
  readonly name: string;
  readonly stage: string;
  readonly region: string;
  readonly removal: RemovalPolicy;
  readonly stacks = new Map<string, Stack>();

  constructor(options: AppOptions) {
    if (!options.name) throw new ConfigError("app name is required");
    this.name = options.name;
    this.stage = options.stage ?? process.env.SST_STAGE ?? process.env.STAGE ?? "dev";
    this.region = options.region ?? process.env.AWS_REGION ?? process.env.CLOUDFLARE_REGION ?? "auto";
    this.removal = options.removal ?? "retain";
  }

  /** Namespaced name used for cloud resources. */
  logicalId(suffix: string): string {
    return `${this.name}-${this.stage}-${suffix}`.replace(/[^a-zA-Z0-9-]/g, "-");
  }

  stack(name: string): Stack {
    const existing = this.stacks.get(name);
    if (existing) return existing;
    const stack = new Stack(name, this);
    this.stacks.set(name, stack);
    return stack;
  }

  toJSON(): { name: string; stage: string; region: string; removal: RemovalPolicy; stacks: Record<string, ReturnType<Stack["toJSON"]>> } {
    return {
      name: this.name,
      stage: this.stage,
      region: this.region,
      removal: this.removal,
      stacks: Object.fromEntries([...this.stacks.entries()].map(([name, stack]) => [name, stack.toJSON()])),
    };
  }
}

export class Stack {
  readonly resources = new Map<string, Resource>();
  private readonly outputs = new Map<string, { value: unknown; sensitive: boolean }>();
  private readonly bindings = new Map<string, { type: string; resource: string }>();

  constructor(
    readonly name: string,
    readonly app: App,
  ) {}

  add<T extends Record<string, unknown>>(key: string, definition: ResourceDefinition & { properties?: T }): Resource<T> {
    if (this.resources.has(key)) throw new ConfigError(`resource "${key}" already exists in stack "${this.name}"`);
    const resource = new Resource<T>(key, definition.type, (definition.properties ?? {}) as T, this, definition.dependsOn ?? []);
    this.resources.set(key, resource as unknown as Resource);
    return resource;
  }

  output(name: string, value: unknown, options: { sensitive?: boolean } = {}): this {
    this.outputs.set(name, { value, sensitive: options.sensitive ?? false });
    return this;
  }

  /** Exposes a resource to the Worker `env` under `name`. */
  bind(name: string, resource: Resource, type = resource.type): this {
    this.bindings.set(name, { type, resource: resource.key });
    return this;
  }

  getOutputs(maskSensitive = true): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const [name, output] of this.outputs) result[name] = output.sensitive && maskSensitive ? "<sensitive>" : output.value;
    return result;
  }

  getBindings(): Record<string, { type: string; resource: string }> {
    return Object.fromEntries(this.bindings);
  }

  toJSON() {
    return {
      name: this.name,
      resources: [...this.resources.values()].map((resource) => resource.toJSON()),
      outputs: this.getOutputs(false),
      bindings: this.getBindings(),
    };
  }
}

export class Resource<T extends Record<string, unknown> = Record<string, unknown>> {
  constructor(
    readonly key: string,
    readonly type: string,
    readonly properties: T,
    readonly stack: Stack,
    readonly dependsOn: string[] = [],
  ) {}

  /** Cloud name for this resource. */
  get logicalName(): string {
    return this.stack.app.logicalId(`${this.stack.name}-${this.key}`);
  }

  toJSON() {
    return { key: this.key, type: this.type, properties: this.properties, dependsOn: this.dependsOn, logicalName: this.logicalName };
  }
}

// ---------------------------------------------------------------- deployment

export interface ProviderContext {
  app: App;
  stack: Stack;
  logicalName: string;
}

export interface ProviderResult {
  id: string;
  outputs?: Record<string, unknown>;
}

export interface ResourceProvider {
  create(type: string, properties: Record<string, unknown>, context: ProviderContext): Promise<ProviderResult>;
  update?(id: string, type: string, properties: Record<string, unknown>, context: ProviderContext): Promise<ProviderResult>;
  delete?(id: string, type: string, context: ProviderContext): Promise<void>;
}

export interface DeployOptions {
  app: App;
  provider: ResourceProvider;
  stackName?: string;
  retries?: number;
  retryDelayMs?: number;
  onProgress?: (event: DeployEvent) => void;
}

export type DeployEvent =
  | { type: "start"; stack: string; total: number }
  | { type: "resource"; stack: string; key: string; action: "create" | "update"; id: string }
  | { type: "complete"; stack: string; outputs: Record<string, unknown> }
  | { type: "rollback"; stack: string; key: string; id: string }
  | { type: "failed"; stack: string; key: string; error: unknown };

export interface DeployResult {
  stack: string;
  outputs: Record<string, unknown>;
  resources: Array<{ key: string; type: string; id: string; outputs?: Record<string, unknown> }>;
  rolledBack: string[];
}

export class DeployError extends Error {
  constructor(
    message: string,
    readonly failedKey: string,
    readonly rolledBack: string[],
  ) {
    super(message);
    this.name = "DeployError";
  }
}

/** Topological order of resources honouring `dependsOn`. */
export function deploymentOrder(stack: Stack): Resource[] {
  const order: Resource[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();

  const visit = (resource: Resource) => {
    if (visited.has(resource.key)) return;
    if (visiting.has(resource.key)) throw new ConfigError(`dependency cycle detected at "${resource.key}"`);
    visiting.add(resource.key);
    for (const dependency of resource.dependsOn) {
      const target = stack.resources.get(dependency);
      if (!target) throw new ConfigError(`resource "${resource.key}" depends on unknown "${dependency}"`);
      visit(target);
    }
    visiting.delete(resource.key);
    visited.add(resource.key);
    order.push(resource);
  };

  for (const resource of stack.resources.values()) visit(resource);
  return order;
}

export async function deployStack(options: DeployOptions): Promise<DeployResult> {
  const stacks = options.stackName ? [options.app.stacks.get(options.stackName)] : [...options.app.stacks.values()];
  if (stacks.some((stack) => stack === undefined)) throw new DeployError(`stack "${options.stackName}" is not defined`, "", []);

  let outputs: Record<string, unknown> = {};
  const resources: DeployResult["resources"] = [];
  let lastStack = "";

  for (const stack of stacks as Stack[]) {
    lastStack = stack.name;
    const order = deploymentOrder(stack);
    options.onProgress?.({ type: "start", stack: stack.name, total: order.length });

    const created: Array<{ key: string; type: string; id: string }> = [];
    for (const resource of order) {
      const context: ProviderContext = { app: options.app, stack, logicalName: resource.logicalName };
      const attempts = Math.max(1, options.retries ?? 3);
      let lastError: unknown;
      let succeeded = false;

      for (let attempt = 1; attempt <= attempts && !succeeded; attempt++) {
        try {
          const result = await options.provider.create(resource.type, { ...resource.properties, logicalName: resource.logicalName }, context);
          created.push({ key: resource.key, type: resource.type, id: result.id });
          resources.push({ key: resource.key, type: resource.type, id: result.id, outputs: result.outputs });
          options.onProgress?.({ type: "resource", stack: stack.name, key: resource.key, action: "create", id: result.id });
          succeeded = true;
        } catch (error) {
          lastError = error;
          if (attempt < attempts) await Bun.sleep((options.retryDelayMs ?? 25) * attempt);
        }
      }

      if (!succeeded) {
        options.onProgress?.({ type: "failed", stack: stack.name, key: resource.key, error: lastError });
        const rolledBack: string[] = [];
        for (const entry of [...created].reverse()) {
          try {
            await options.provider.delete?.(entry.id, entry.type, { app: options.app, stack, logicalName: entry.id });
            rolledBack.push(entry.key);
            options.onProgress?.({ type: "rollback", stack: stack.name, key: entry.key, id: entry.id });
          } catch {
            // Best-effort rollback; keep the original failure.
          }
        }
        throw new DeployError(`resource "${resource.key}" failed: ${(lastError as Error)?.message ?? "unknown error"}`, resource.key, rolledBack);
      }
    }

    outputs = { ...outputs, ...stack.getOutputs(false) };
    options.onProgress?.({ type: "complete", stack: stack.name, outputs });
  }

  return { stack: lastStack, outputs, resources, rolledBack: [] };
}

/** Flattens an `App`'s stacks into bindings for a Worker `env`. */
export function workerBindings(app: App): Record<string, { type: string; resource: string; stack: string }> {
  const bindings: Record<string, { type: string; resource: string; stack: string }> = {};
  for (const stack of app.stacks.values()) {
    for (const [name, binding] of Object.entries(stack.getBindings())) {
      if (bindings[name]) throw new ConfigError(`binding "${name}" is defined in both "${bindings[name]!.stack}" and "${stack.name}"`);
      bindings[name] = { ...binding, stack: stack.name };
    }
  }
  return bindings;
}

// ------------------------------------------------------- Cloudflare provider

export interface CloudflareLikeClient {
  accountId?: string;
  request<T>(method: string, path: string, options?: { body?: unknown; query?: Record<string, unknown>; formData?: FormData; headers?: Record<string, string> }): Promise<{ result: T }>;
  workers?: () => {
    upload(name: string, script: { modules: Array<{ name: string; content: string | Uint8Array; contentType?: string }>; mainModule: string; bindings?: unknown[] }): Promise<{ id?: string; etag?: string }>;
  };
}

export interface CloudflareProviderOptions {
  client: CloudflareLikeClient;
  zoneId?: string;
  dryRun?: boolean;
}

/**
 * Maps SST-ish resource types onto Cloudflare API calls. Unknown types fail
 * loudly rather than silently no-op.
 */
export function cloudflareProvider(options: CloudflareProviderOptions): ResourceProvider {
  const account = (): string => {
    if (!options.client.accountId) throw new ConfigError("Cloudflare client is missing accountId");
    return options.client.accountId;
  };

  return {
    async create(type, properties, context) {
      if (options.dryRun) return { id: `dry-${context.logicalName}`, outputs: {} };
      const name = String(properties.logicalName ?? context.logicalName);

      switch (type) {
        case "kv_namespace": {
          const response = await options.client.request<{ id: string; title: string }>("POST", `/accounts/${account()}/storage/kv/namespaces`, { body: { title: name } });
          return { id: response.result.id, outputs: { id: response.result.id, title: response.result.title } };
        }
        case "r2_bucket": {
          const response = await options.client.request<{ name: string }>("POST", `/accounts/${account()}/r2/buckets`, { body: { name } });
          return { id: response.result.name ?? name, outputs: { name: response.result.name ?? name } };
        }
        case "d1_database": {
          const response = await options.client.request<{ uuid: string; name: string }>("POST", `/accounts/${account()}/d1/database`, { body: { name } });
          return { id: response.result.uuid, outputs: { id: response.result.uuid, name: response.result.name } };
        }
        case "queue": {
          const response = await options.client.request<{ queue_id: string; queue_name: string }>("POST", `/accounts/${account()}/queues`, {
            body: { queue_name: name },
          });
          return { id: response.result.queue_id, outputs: { id: response.result.queue_id, name: response.result.queue_name } };
        }
        case "dns_record": {
          if (!options.zoneId) throw new ConfigError("zoneId is required for dns_record resources");
          const response = await options.client.request<{ id: string }>("POST", `/zones/${options.zoneId}/dns_records`, {
            body: {
              type: properties.recordType ?? "CNAME",
              name: properties.name,
              content: properties.content,
              proxied: properties.proxied ?? true,
              ttl: properties.ttl ?? 1,
            },
          });
          return { id: response.result.id, outputs: { id: response.result.id } };
        }
        case "worker_script": {
          if (!options.client.workers) throw new ConfigError("client does not support worker uploads");
          const content = String(properties.content ?? "export default { fetch() { return new Response('ok') } }");
          const uploaded = await options.client.workers().upload(name, {
            modules: [{ name: "index.js", content, contentType: "application/javascript+module" }],
            mainModule: "index.js",
            bindings: (properties.bindings as unknown[]) ?? [],
          });
          return { id: uploaded.id ?? name, outputs: { id: uploaded.id ?? name, etag: uploaded.etag } };
        }
        default:
          throw new ConfigError(`unsupported resource type "${type}"`);
      }
    },

    async delete(id, type, context) {
      if (options.dryRun) return;
      switch (type) {
        case "kv_namespace":
          await options.client.request("DELETE", `/accounts/${account()}/storage/kv/namespaces/${id}`);
          return;
        case "r2_bucket":
          await options.client.request("DELETE", `/accounts/${account()}/r2/buckets/${id}`);
          return;
        case "d1_database":
          await options.client.request("DELETE", `/accounts/${account()}/d1/database/${id}`);
          return;
        case "queue":
          await options.client.request("DELETE", `/accounts/${account()}/queues/${id}`);
          return;
        case "dns_record":
          if (!options.zoneId) throw new ConfigError("zoneId is required for dns_record resources");
          await options.client.request("DELETE", `/zones/${options.zoneId}/dns_records/${id}`);
          return;
        case "worker_script":
          await options.client.request("DELETE", `/accounts/${account()}/workers/scripts/${id}`);
          return;
        default:
          void context;
      }
    },
  };
}

/** Builds an `App` from a declarative config (handy for tests and CI). */
export function appFromConfig(config: SstConfig): App {
  const app = new App({
    name: config.app?.name ?? "app",
    stage: config.app?.stage,
    region: config.app?.region,
    removal: config.app?.removal,
  });
  for (const [stackName, definition] of Object.entries(config.stacks ?? {})) {
    const stack = app.stack(stackName);
    for (const [key, resource] of Object.entries(definition.resources)) {
      stack.add(key, resource);
    }
    for (const [name, output] of Object.entries(definition.outputs ?? {})) {
      stack.output(name, output.value, { sensitive: output.sensitive });
    }
  }
  return app;
}
