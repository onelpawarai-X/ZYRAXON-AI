// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Local emulation of the Worker binding surface used by the dev server.
 *
 * KV and R2 are fully functional in memory (expiry, prefix listing, ranged
 * reads); D1 delegates to an injected SQL executor so tests and dev servers can
 * share a real database instead of a silent stub.
 */
export interface KvEntry {
  value: string;
  expiresAt: number | undefined;
  metadata: unknown;
}

export class MemoryKv {
  private readonly store = new Map<string, KvEntry>();
  now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  async get(key: string, options: { type?: "text" | "json" } = {}): Promise<unknown> {
    const entry = this.live(key);
    if (!entry) return null;
    return options.type === "json" ? JSON.parse(entry.value) : entry.value;
  }

  async getWithMetadata<T = unknown>(key: string): Promise<{ value: string | null; metadata: T | null }> {
    const entry = this.live(key);
    return entry ? { value: entry.value, metadata: entry.metadata as T } : { value: null, metadata: null };
  }

  async put(key: string, value: string, options: { expirationTtl?: number; metadata?: unknown } = {}): Promise<void> {
    this.store.set(key, {
      value,
      expiresAt: options.expirationTtl ? this.now() + options.expirationTtl * 1000 : undefined,
      metadata: options.metadata,
    });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async list(options: { prefix?: string; limit?: number; cursor?: string } = {}): Promise<{ keys: Array<{ name: string; expiration?: number; metadata?: unknown }>; list_complete: boolean; cursor?: string }> {
    const names = [...this.store.keys()]
      .filter((key) => this.live(key) !== undefined)
      .filter((key) => (options.prefix ? key.startsWith(options.prefix) : true))
      .sort();

    const start = options.cursor ? Number(options.cursor) : 0;
    const limit = options.limit ?? 1000;
    const page = names.slice(start, start + limit);
    const complete = start + limit >= names.length;
    return {
      keys: page.map((name) => {
        const entry = this.store.get(name)!;
        return { name, expiration: entry.expiresAt ? Math.floor(entry.expiresAt / 1000) : undefined, metadata: entry.metadata };
      }),
      list_complete: complete,
      cursor: complete ? undefined : String(start + limit),
    };
  }

  private live(key: string): KvEntry | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== undefined && entry.expiresAt <= this.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }
}

/** R2 object body with the accessors Workers code expects. */
export interface R2ObjectBody extends R2Object {
  body: ReadableStream | Uint8Array;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
  json<T = unknown>(): Promise<T>;
  blob(): Promise<Blob>;
}

export interface R2Object {
  key: string;
  size: number;
  etag: string;
  uploaded: Date;
  httpMetadata?: { contentType?: string };
  customMetadata?: Record<string, string>;
}

export class MemoryR2 {
  private readonly objects = new Map<string, { body: Uint8Array; object: R2Object }>();

  async put(key: string, value: string | Uint8Array, options: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> } = {}): Promise<R2Object> {
    const body = typeof value === "string" ? new TextEncoder().encode(value) : value;
    const object: R2Object = {
      key,
      size: body.byteLength,
      etag: `"${body.byteLength}-${hash(body)}"`,
      uploaded: new Date(),
      httpMetadata: options.httpMetadata,
      customMetadata: options.customMetadata,
    };
    this.objects.set(key, { body, object });
    return object;
  }

  async get(key: string, options: { range?: { offset: number; length?: number } } = {}): Promise<R2ObjectBody | null> {
    const entry = this.objects.get(key);
    if (!entry) return null;
    let body = entry.body;
    if (options.range) {
      const start = options.range.offset;
      const end = options.range.length === undefined ? undefined : start + options.range.length;
      body = entry.body.slice(start, end);
    }
    const bytes = body;
    return {
      ...entry.object,
      body: bytes,
      arrayBuffer: async () => bytes.slice().buffer as ArrayBuffer,
      text: async () => new TextDecoder().decode(bytes),
      json: async <T,>() => JSON.parse(new TextDecoder().decode(bytes)) as T,
      blob: async () => new Blob([bytes.slice() as unknown as BlobPart], { type: entry.object.httpMetadata?.contentType ?? "application/octet-stream" }),
    };
  }

  async head(key: string): Promise<R2Object | null> {
    return this.objects.get(key)?.object ?? null;
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }

  async list(options: { prefix?: string; limit?: number } = {}): Promise<{ objects: R2Object[]; truncated: boolean }> {
    const objects = [...this.objects.entries()]
      .filter(([key]) => (options.prefix ? key.startsWith(options.prefix) : true))
      .map(([, entry]) => entry.object)
      .sort((left, right) => left.key.localeCompare(right.key));
    const limit = options.limit ?? 1000;
    return { objects: objects.slice(0, limit), truncated: objects.length > limit };
  }
}

export interface D1Executor {
  (sql: string, params: unknown[]): Promise<{ results?: unknown[]; meta?: Record<string, unknown> }>;
}

export class MemoryD1 {
  constructor(private readonly executor: D1Executor | undefined) {}

  prepare(sql: string) {
    const run = async (params: unknown[]) => {
      if (!this.executor) throw new Error("D1 binding has no executor configured; pass `d1Executor` to the dev server");
      return this.executor(sql, params);
    };
    return {
      bind: (...params: unknown[]) => ({
        all: async () => {
          const result = await run(params);
          return { results: result.results ?? [], success: true, meta: result.meta ?? {} };
        },
        first: async () => (await run(params)).results?.[0] ?? null,
        run: async () => {
          const result = await run(params);
          return { success: true, meta: result.meta ?? {} };
        },
      }),
      all: async () => {
        const result = await run([]);
        return { results: result.results ?? [], success: true, meta: result.meta ?? {} };
      },
    };
  }
}

export interface BindingConfig {
  vars?: Record<string, string>;
  kv?: string[];
  r2?: string[];
  d1?: string[];
}

export interface EnvFactoryOptions {
  bindings?: BindingConfig;
  d1Executor?: D1Executor;
  now?: () => number;
  kv?: Record<string, MemoryKv>;
}

export interface WorkerEnv {
  [key: string]: unknown;
}

/** Builds a Worker `env` object with in-memory bindings. */
export function createEnv(options: EnvFactoryOptions = {}): WorkerEnv {
  const env: WorkerEnv = { ...(options.bindings?.vars ?? {}) };
  for (const name of options.bindings?.kv ?? []) env[name] = options.kv?.[name] ?? new MemoryKv(options.now);
  for (const name of options.bindings?.r2 ?? []) env[name] = new MemoryR2();
  for (const name of options.bindings?.d1 ?? []) env[name] = new MemoryD1(options.d1Executor);
  return env;
}

function hash(bytes: Uint8Array): string {
  let value = 0;
  for (const byte of bytes) value = (value * 31 + byte) >>> 0;
  return value.toString(16);
}
