// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Workers runtime types and helpers.
 *
 * The type surface covers what a Worker touches (env bindings, execution
 * context, queues, cron, KV/R2/D1, fetchers, module handlers). The runtime half
 * is real code: an execution context that drains `waitUntil`, response helpers,
 * a cron expression parser with next-occurrence maths, an env validator, a
 * typed router and an in-memory KV namespace for local development.
 */

// ------------------------------------------------------------------- types

export interface KVNamespaceListKey<Metadata = unknown> {
  name: string;
  expiration?: number;
  metadata?: Metadata;
}

export interface KVNamespaceListResult<Metadata = unknown> {
  keys: Array<KVNamespaceListKey<Metadata>>;
  list_complete: boolean;
  cursor?: string;
}

export interface KVNamespacePutOptions {
  expiration?: number;
  expirationTtl?: number;
  metadata?: unknown;
}

export interface KVGetOptions {
  type?: "text" | "json" | "arrayBuffer" | "stream";
}

export interface KVNamespace<Key extends string = string> {
  get(key: Key, options?: KVGetOptions): Promise<unknown>;
  put(key: Key, value: string | ArrayBuffer | ReadableStream | ArrayBufferView, options?: KVNamespacePutOptions): Promise<void>;
  delete(key: Key): Promise<void>;
  list<Metadata = unknown>(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<KVNamespaceListResult<Metadata>>;
}

export interface R2Object {
  key: string;
  version: string;
  size: number;
  etag: string;
  httpEtag: string;
  uploaded: Date;
  httpMetadata?: { contentType?: string; contentLanguage?: string; contentDisposition?: string; contentEncoding?: string; cacheControl?: string };
  customMetadata?: Record<string, string>;
}

export interface R2ObjectBody extends R2Object {
  body: ReadableStream;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
  json<T = unknown>(): Promise<T>;
  blob(): Promise<Blob>;
}

export interface R2Bucket {
  head(key: string): Promise<R2Object | null>;
  get(key: string, options?: { range?: { offset: number; length?: number } }): Promise<R2ObjectBody | null>;
  put(key: string, value: string | ArrayBuffer | ArrayBufferView | ReadableStream | null, options?: { httpMetadata?: R2Object["httpMetadata"]; customMetadata?: Record<string, string> }): Promise<R2Object>;
  delete(key: string | string[]): Promise<void>;
  list(options?: { prefix?: string; limit?: number; cursor?: string; delimiter?: string }): Promise<{ objects: R2Object[]; truncated: boolean; cursor?: string; delimitedPrefixes?: string[] }>;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta?: { duration?: number; rows_read?: number; rows_written?: number; last_row_id?: number; changes?: number };
  error?: string;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
  raw<T = unknown[]>(): Promise<T[]>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<Array<D1Result<T>>>;
  exec(query: string): Promise<{ count: number; duration: number }>;
  dump(): Promise<ArrayBuffer>;
}

export interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  connect?(address: string | { hostname: string; port: number }, options?: unknown): unknown;
}

export interface QueueMessage<Body = unknown> {
  id: string;
  timestamp: Date;
  body: Body;
  attempts?: number;
  retry(options?: { delaySeconds?: number }): void;
  ack(): void;
}

export interface MessageBatch<Body = unknown> {
  queue: string;
  messages: Array<QueueMessage<Body>>;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface ScheduledController {
  scheduledTime: number;
  cron: string;
  noRetry?(): void;
}

export interface IncomingRequestCfProperties {
  asn?: number;
  asOrganization?: string;
  colo?: string;
  country?: string;
  city?: string;
  region?: string;
  timezone?: string;
  httpProtocol?: string;
  tlsVersion?: string;
  clientTcpRtt?: number;
  botManagement?: { score?: number; verifiedBot?: boolean };
}

export interface ExportedHandler<Env = unknown, QueueBody = unknown> {
  fetch?(request: Request, env: Env, ctx: ExecutionContext): Response | Promise<Response>;
  scheduled?(controller: ScheduledController, env: Env, ctx: ExecutionContext): void | Promise<void>;
  queue?(batch: MessageBatch<QueueBody>, env: Env, ctx: ExecutionContext): void | Promise<void>;
  tail?(events: unknown[], env: Env, ctx: ExecutionContext): void | Promise<void>;
  trace?(traces: unknown[], env: Env, ctx: ExecutionContext): void | Promise<void>;
}

// ------------------------------------------------------------- execution ctx

export interface ManagedExecutionContext extends ExecutionContext {
  /** Resolves once every `waitUntil` promise settled (used by the dev server). */
  drain(): Promise<void>;
  readonly pending: number;
  readonly failed: unknown[];
  readonly passThroughRequested: boolean;
}

/** Execution context backed by a real promise set; drainable in tests/dev. */
export function createExecutionContext(): ManagedExecutionContext {
  const pending = new Set<Promise<unknown>>();
  const failed: unknown[] = [];
  let passThrough = false;

  return {
    waitUntil(promise: Promise<unknown>): void {
      const tracked = Promise.resolve(promise).catch((error) => {
        failed.push(error);
      });
      pending.add(tracked);
      void tracked.finally(() => pending.delete(tracked));
    },
    passThroughOnException(): void {
      passThrough = true;
    },
    async drain(): Promise<void> {
      while (pending.size > 0) await Promise.all([...pending]);
    },
    get pending(): number {
      return pending.size;
    },
    get failed(): unknown[] {
      return failed;
    },
    get passThroughRequested(): boolean {
      return passThrough;
    },
  };
}

// ------------------------------------------------------------ response utils

export function json<T>(data: T, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type")) headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function text(value: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type")) headers.set("content-type", "text/plain; charset=utf-8");
  return new Response(value, { ...init, headers });
}

export function html(value: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type")) headers.set("content-type", "text/html; charset=utf-8");
  return new Response(value, { ...init, headers });
}

export function redirect(location: string, status: 301 | 302 | 303 | 307 | 308 = 302): Response {
  return new Response(null, { status, headers: { location } });
}

export function noContent(status = 204): Response {
  return new Response(null, { status });
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function httpError(status: number, message: string, details?: unknown): HttpError {
  return new HttpError(status, message, details);
}

// ------------------------------------------------------------- worker shape

export interface WorkerModule<Env = unknown> extends ExportedHandler<Env> {}

/** Identity helper that gives handlers a typed env without a cast at call sites. */
export function defineWorker<Env, Body = unknown>(handler: WorkerModule<Env> & { queue?(batch: MessageBatch<Body>, env: Env, ctx: ExecutionContext): void | Promise<void> }): WorkerModule<Env> {
  if (!handler || (typeof handler.fetch !== "function" && typeof handler.scheduled !== "function" && typeof handler.queue !== "function")) {
    throw new TypeError("a worker must implement at least one of fetch, scheduled or queue");
  }
  return handler;
}

// ------------------------------------------------------------------- cron

export interface CronFields {
  minute: number[];
  hour: number[];
  dayOfMonth: number[];
  month: number[];
  dayOfWeek: number[];
}

const CRON_RANGES: Array<[number, number]> = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 6],
];

/** Parses a five-field cron expression (no seconds, no aliases). */
export function parseCron(expression: string): CronFields {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) throw new TypeError(`cron expression must have 5 fields, received ${parts.length}`);
  const values = parts.map((part, index) => parseCronField(part, CRON_RANGES[index]![0], CRON_RANGES[index]![1]));
  return {
    minute: values[0]!,
    hour: values[1]!,
    dayOfMonth: values[2]!,
    month: values[3]!,
    dayOfWeek: values[4]!,
  };
}

function parseCronField(field: string, min: number, max: number): number[] {
  const values = new Set<number>();
  for (const token of field.split(",")) {
    const [rangePart, stepPart] = token.split("/");
    const step = stepPart === undefined ? 1 : Number(stepPart);
    if (!Number.isInteger(step) || step <= 0) throw new TypeError(`invalid cron step "${token}"`);
    let start: number;
    let end: number;
    if (rangePart === "*") {
      start = min;
      end = max;
    } else if (rangePart!.includes("-")) {
      const [from, to] = rangePart!.split("-").map(Number);
      start = from!;
      end = to!;
    } else {
      start = Number(rangePart);
      end = start;
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) {
      throw new TypeError(`cron field "${token}" is outside ${min}-${max}`);
    }
    for (let value = start; value <= end; value += step) values.add(value);
  }
  return [...values].sort((a, b) => a - b);
}

/** Returns the next UTC time matching the expression, after `from`. */
export function nextCronTime(expression: string, from: Date = new Date()): Date {
  const fields = parseCron(expression);
  const candidate = new Date(from.getTime());
  candidate.setUTCSeconds(0, 0);
  candidate.setUTCMinutes(candidate.getUTCMinutes() + 1);
  const limit = from.getTime() + 366 * 24 * 60 * 60 * 1000;

  while (candidate.getTime() <= limit) {
    if (!fields.month.includes(candidate.getUTCMonth() + 1)) {
      candidate.setUTCMonth(candidate.getUTCMonth() + 1, 1);
      candidate.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!fields.dayOfMonth.includes(candidate.getUTCDate()) || !fields.dayOfWeek.includes(candidate.getUTCDay())) {
      candidate.setUTCDate(candidate.getUTCDate() + 1);
      candidate.setUTCHours(0, 0, 0, 0);
      continue;
    }
    if (!fields.hour.includes(candidate.getUTCHours())) {
      candidate.setUTCHours(candidate.getUTCHours() + 1, 0, 0, 0);
      continue;
    }
    if (!fields.minute.includes(candidate.getUTCMinutes())) {
      candidate.setUTCMinutes(candidate.getUTCMinutes() + 1, 0, 0);
      continue;
    }
    return candidate;
  }
  throw new TypeError(`cron expression "${expression}" has no occurrence within a year`);
}

// -------------------------------------------------------------------- env

export type EnvValueType = "string" | "number" | "boolean" | "url";
export type EnvRule = EnvValueType | { optional: true; type?: EnvValueType };
export type EnvSchema = Record<string, EnvRule>;

export class EnvValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`invalid environment: ${issues.join(", ")}`);
    this.name = "EnvValidationError";
  }
}

/** Validates and coerces the declared subset of an env object. */
export function validateEnv<T extends Record<string, unknown>>(env: unknown, schema: EnvSchema): T {
  const source = (env ?? {}) as Record<string, unknown>;
  const issues: string[] = [];
  const result: Record<string, unknown> = { ...source };

  for (const [key, rule] of Object.entries(schema)) {
    const optional = typeof rule === "object";
    const type = typeof rule === "object" ? (rule.type ?? "string") : rule;
    const value = source[key];
    if (value === undefined || value === null || value === "") {
      if (!optional) issues.push(`${key} is required`);
      continue;
    }
    if (type === "string") {
      if (typeof value !== "string") issues.push(`${key} must be a string`);
    } else if (type === "number") {
      const parsed = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(parsed)) issues.push(`${key} must be a number`);
      else result[key] = parsed;
    } else if (type === "boolean") {
      if (typeof value === "boolean") continue;
      if (value === "true") result[key] = true;
      else if (value === "false") result[key] = false;
      else issues.push(`${key} must be a boolean`);
    } else if (type === "url") {
      try {
        new URL(String(value));
      } catch {
        issues.push(`${key} must be a valid URL`);
      }
    }
  }

  if (issues.length > 0) throw new EnvValidationError(issues);
  return result as T;
}

// ------------------------------------------------------------------ router

export interface RouteContext<Env = unknown> {
  request: Request;
  env: Env;
  ctx: ExecutionContext;
  params: Record<string, string>;
  url: URL;
}

export type RouteHandler<Env = unknown> = (context: RouteContext<Env>) => Response | Promise<Response>;

interface Route<Env> {
  method: string;
  pattern: string;
  segments: string[];
  handler: RouteHandler<Env>;
}

/** Small method+path router with `:param` and `*` wildcards. */
export class WorkerRouter<Env = unknown> {
  private readonly routes: Route<Env>[] = [];
  private notFoundHandler: RouteHandler<Env> = () => json({ error: "Not Found" }, { status: 404 });

  add(method: string, pattern: string, handler: RouteHandler<Env>): this {
    this.routes.push({
      method: method.toUpperCase(),
      pattern,
      segments: pattern.split("/").filter(Boolean),
      handler,
    });
    return this;
  }

  get(pattern: string, handler: RouteHandler<Env>): this {
    return this.add("GET", pattern, handler);
  }

  post(pattern: string, handler: RouteHandler<Env>): this {
    return this.add("POST", pattern, handler);
  }

  put(pattern: string, handler: RouteHandler<Env>): this {
    return this.add("PUT", pattern, handler);
  }

  delete(pattern: string, handler: RouteHandler<Env>): this {
    return this.add("DELETE", pattern, handler);
  }

  all(pattern: string, handler: RouteHandler<Env>): this {
    return this.add("*", pattern, handler);
  }

  notFound(handler: RouteHandler<Env>): this {
    this.notFoundHandler = handler;
    return this;
  }

  /** Dispatches a request; returns 405 when only the method mismatches. */
  async handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const segments = url.pathname.split("/").filter(Boolean);
    const method = request.method.toUpperCase();
    let pathMatched = false;

    for (const route of this.routes) {
      const params = matchSegments(route.segments, segments);
      if (!params) continue;
      pathMatched = true;
      if (route.method !== "*" && route.method !== method) continue;
      return route.handler({ request, env, ctx, params, url });
    }

    if (pathMatched) return json({ error: "Method Not Allowed" }, { status: 405, headers: { allow: this.allowedMethods(segments).join(", ") } });
    return this.notFoundHandler({ request, env, ctx, params: {}, url });
  }

  private allowedMethods(segments: string[]): string[] {
    const methods = new Set<string>();
    for (const route of this.routes) {
      if (route.method !== "*" && matchSegments(route.segments, segments)) methods.add(route.method);
    }
    return [...methods];
  }
}

function matchSegments(pattern: string[], path: string[]): Record<string, string> | undefined {
  const params: Record<string, string> = {};
  for (let index = 0; index < pattern.length; index++) {
    const segment = pattern[index]!;
    if (segment === "*" || segment === "**") {
      params["*"] = path.slice(index).join("/");
      return params;
    }
    const value = path[index];
    if (value === undefined) return undefined;
    if (segment.startsWith(":")) params[segment.slice(1)] = decodeURIComponent(value);
    else if (segment !== value) return undefined;
  }
  return pattern.length === path.length ? params : undefined;
}

// ---------------------------------------------------------------- queue

export interface QueueConsumerOptions<Env, Body> {
  handler: (message: QueueMessage<Body>, env: Env) => Promise<void> | void;
  /** Retries a failed message this many times before acknowledging it. */
  maxRetries?: number;
  /** Messages that exhaust retries are reported here instead of thrown. */
  onDeadLetter?: (message: QueueMessage<Body>, error: unknown) => void;
}

/**
 * Consumes a batch, isolating failures per message so one bad payload does not
 * re-deliver the whole batch.
 */
export async function consumeQueueBatch<Env, Body>(batch: MessageBatch<Body>, env: Env, options: QueueConsumerOptions<Env, Body>): Promise<{ acknowledged: number; retried: number; deadLettered: number }> {
  const maxRetries = options.maxRetries ?? 3;
  let acknowledged = 0;
  let retried = 0;
  let deadLettered = 0;

  await Promise.all(
    batch.messages.map(async (message) => {
      try {
        await options.handler(message, env);
        message.ack();
        acknowledged += 1;
      } catch (error) {
        if ((message.attempts ?? 1) >= maxRetries) {
          options.onDeadLetter?.(message, error);
          message.ack();
          deadLettered += 1;
          return;
        }
        message.retry();
        retried += 1;
      }
    }),
  );

  return { acknowledged, retried, deadLettered };
}

// -------------------------------------------------------------- memory KV

export interface MemoryKVOptions {
  now?: () => number;
  limit?: number;
}

interface KvEntry {
  value: string;
  expiration?: number;
  metadata?: unknown;
}

/** In-memory KV namespace implementing the Workers semantics, TTL included. */
export function createMemoryKV(options: MemoryKVOptions = {}): KVNamespace {
  const store = new Map<string, KvEntry>();
  const now = options.now ?? Date.now;
  const limit = options.limit ?? 1000;

  const live = (key: string): KvEntry | undefined => {
    const entry = store.get(key);
    if (!entry) return undefined;
    if (entry.expiration !== undefined && entry.expiration <= now()) {
      store.delete(key);
      return undefined;
    }
    return entry;
  };

  return {
    async get(key: string, opts?: KVGetOptions): Promise<unknown> {
      const entry = live(key);
      if (!entry) return null;
      const type = opts?.type ?? "text";
      if (type === "json") return JSON.parse(entry.value);
      if (type === "arrayBuffer") return new TextEncoder().encode(entry.value).buffer;
      if (type === "stream") return new Blob([entry.value]).stream();
      return entry.value;
    },
    async put(key: string, value: string | ArrayBuffer | ReadableStream | ArrayBufferView, putOptions: KVNamespacePutOptions = {}): Promise<void> {
      let textValue: string;
      if (typeof value === "string") textValue = value;
      else if (value instanceof ArrayBuffer) textValue = new TextDecoder().decode(new Uint8Array(value));
      else if (ArrayBuffer.isView(value)) textValue = new TextDecoder().decode(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
      else textValue = await new Response(value).text();

      const expiration = putOptions.expiration
        ? putOptions.expiration * 1000
        : putOptions.expirationTtl
          ? now() + putOptions.expirationTtl * 1000
          : undefined;
      store.set(key, { value: textValue, expiration, metadata: putOptions.metadata });
    },
    async delete(key: string): Promise<void> {
      store.delete(key);
    },
    async list<Metadata = unknown>(listOptions: { prefix?: string; limit?: number; cursor?: string } = {}) {
      const prefix = listOptions.prefix ?? "";
      const keys = [...store.keys()]
        .filter((key) => key.startsWith(prefix) && live(key) !== undefined)
        .sort()
        .slice(0, Math.min(listOptions.limit ?? limit, limit))
        .map((name) => {
          const entry = store.get(name)!;
          return { name, expiration: entry.expiration ? Math.floor(entry.expiration / 1000) : undefined, metadata: entry.metadata as Metadata | undefined };
        });
      return { keys, list_complete: true };
    },
  };
}

/** Request helper mirroring `request.cf` typing. */
export function cfProperties(request: Request): IncomingRequestCfProperties | undefined {
  return (request as Request & { cf?: IncomingRequestCfProperties }).cf;
}
