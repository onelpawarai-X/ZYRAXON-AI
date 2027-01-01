// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Upstash Redis REST client.
 *
 * Commands are posted as JSON arrays to the REST endpoint; pipelines and
 * transactions post to `/pipeline` and `/multi`. Values are JSON-encoded on the
 * way in and decoded on the way out, keys are optionally namespaced, and a
 * fixed-window rate limiter is built on top of `INCR`/`EXPIRE`.
 */
export interface RedisConfig {
  url: string;
  token: string;
  fetch?: typeof fetch;
  retry?: { attempts?: number; baseDelayMs?: number; maxDelayMs?: number };
  timeoutMs?: number;
  /** Prefix applied to every key (e.g. `stage:`). */
  namespace?: string;
  /** Decode JSON values on read; disable to read raw strings. */
  automaticDeserialization?: boolean;
}

export interface CommandResult<T> {
  result: T;
  error?: string;
}

export class RedisError extends Error {
  readonly command: string;
  readonly status: number;
  readonly retryable: boolean;

  constructor(init: { message: string; command?: string; status?: number; retryable?: boolean; cause?: unknown }) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "RedisError";
    this.command = init.command ?? "";
    this.status = init.status ?? 0;
    this.retryable = init.retryable ?? false;
  }
}

export class RedisPipelineError extends RedisError {
  constructor(command: string, message: string) {
    super({ message, command });
    this.name = "RedisPipelineError";
  }
}

type RedisArg = string | number | boolean | null | undefined;

export class Redis {
  readonly url: string;
  private readonly config: RedisConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(config: RedisConfig) {
    if (!config.url) throw new RedisError({ message: "url is required" });
    if (!config.token) throw new RedisError({ message: "token is required" });
    this.config = config;
    this.url = config.url.replace(/\/+$/, "");
    this.fetchImpl = config.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** Prefixes a key with the configured namespace. */
  key(name: string): string {
    return this.config.namespace ? `${this.config.namespace}${name}` : name;
  }

  /** Runs a single command and returns its decoded result. */
  async command<T = unknown>(...args: RedisArg[]): Promise<T> {
    const response = await this.send(args, "");
    const entry = Array.isArray(response) ? (response[0] as CommandResult<T>) : (response as unknown as CommandResult<T>);
    if (entry?.error) throw new RedisPipelineError(String(args[0] ?? ""), entry.error);
    return this.decode<T>(entry?.result);
  }

  /** Sends several commands in one round trip; each result is decoded. */
  async pipeline<T = unknown>(commands: RedisArg[][]): Promise<T[]> {
    const response = await this.send(commands, "/pipeline");
    return (response as Array<CommandResult<unknown>>).map((entry) => {
      if (entry.error) throw new RedisPipelineError("pipeline", entry.error);
      return this.decode<T>(entry.result);
    });
  }

  /** MULTI/EXEC: all commands run atomically. */
  async multi<T = unknown>(commands: RedisArg[][]): Promise<T[]> {
    const response = await this.send(commands, "/multi");
    return (response as Array<CommandResult<unknown>>).map((entry) => {
      if (entry.error) throw new RedisPipelineError("multi", entry.error);
      return this.decode<T>(entry.result);
    });
  }

  // ------------------------------------------------------------- commands

  async get<T = unknown>(key: string): Promise<T | null> {
    return this.command<T | null>("GET", this.key(key));
  }

  async set(key: string, value: unknown, options: { ex?: number; px?: number; nx?: boolean; xx?: boolean } = {}): Promise<"OK" | null> {
    const args: RedisArg[] = ["SET", this.key(key), encodeValue(value)];
    if (options.ex) args.push("EX", options.ex);
    if (options.px) args.push("PX", options.px);
    if (options.nx) args.push("NX");
    if (options.xx) args.push("XX");
    return this.command<"OK" | null>(...args);
  }

  async del(...keys: string[]): Promise<number> {
    return this.command<number>("DEL", ...keys.map((key) => this.key(key)));
  }

  async exists(...keys: string[]): Promise<number> {
    return this.command<number>("EXISTS", ...keys.map((key) => this.key(key)));
  }

  async incr(key: string): Promise<number> {
    return this.command<number>("INCR", this.key(key));
  }

  async incrBy(key: string, amount: number): Promise<number> {
    return this.command<number>("INCRBY", this.key(key), amount);
  }

  async expire(key: string, seconds: number): Promise<number> {
    return this.command<number>("EXPIRE", this.key(key), seconds);
  }

  async ttl(key: string): Promise<number> {
    return this.command<number>("TTL", this.key(key));
  }

  async hset(key: string, values: Record<string, unknown>): Promise<number> {
    const args: RedisArg[] = ["HSET", this.key(key)];
    for (const [field, value] of Object.entries(values)) args.push(field, encodeValue(value));
    return this.command<number>(...args);
  }

  async hget<T = unknown>(key: string, field: string): Promise<T | null> {
    return this.command<T | null>("HGET", this.key(key), field);
  }

  async hgetall<T = Record<string, unknown>>(key: string): Promise<T | null> {
    return this.command<T | null>("HGETALL", this.key(key));
  }

  async hdel(key: string, ...fields: string[]): Promise<number> {
    return this.command<number>("HDEL", this.key(key), ...fields);
  }

  async lpush(key: string, ...values: unknown[]): Promise<number> {
    return this.command<number>("LPUSH", this.key(key), ...values.map(encodeValue));
  }

  async lrange<T = unknown>(key: string, start: number, stop: number): Promise<T[]> {
    return this.command<T[]>("LRANGE", this.key(key), start, stop);
  }

  async sadd(key: string, ...members: unknown[]): Promise<number> {
    return this.command<number>("SADD", this.key(key), ...members.map(encodeValue));
  }

  async smembers<T = unknown>(key: string): Promise<T[]> {
    return this.command<T[]>("SMEMBERS", this.key(key));
  }

  async zadd(key: string, entries: Array<{ score: number; member: unknown }>): Promise<number> {
    const args: RedisArg[] = ["ZADD", this.key(key)];
    for (const entry of entries) args.push(entry.score, encodeValue(entry.member));
    return this.command<number>(...args);
  }

  async zrange<T = unknown>(key: string, start: number, stop: number, options: { rev?: boolean; withScores?: boolean } = {}): Promise<T[]> {
    const args: RedisArg[] = ["ZRANGE", this.key(key), start, stop];
    if (options.rev) args.push("REV");
    if (options.withScores) args.push("WITHSCORES");
    return this.command<T[]>(...args);
  }

  async scan(cursor: number, options: { match?: string; count?: number } = {}): Promise<[string, string[]]> {
    const args: RedisArg[] = ["SCAN", cursor];
    if (options.match) args.push("MATCH", options.match);
    if (options.count) args.push("COUNT", options.count);
    return this.command<[string, string[]]>(...args);
  }

  /** Iterates every key matching `match` using SCAN cursors. */
  async *keys(match = "*", count = 100): AsyncGenerator<string[]> {
    let cursor = 0;
    for (;;) {
      const [next, keys] = await this.scan(cursor, { match, count });
      yield keys;
      cursor = Number(next);
      if (cursor === 0) return;
    }
  }

  async flushdb(): Promise<"OK"> {
    return this.command<"OK">("FLUSHDB");
  }

  /** JSON commands (`JSON.SET`, `JSON.GET`) when the Upstash JSON module is on. */
  readonly json = {
    set: async (key: string, path: string, value: unknown): Promise<"OK"> => this.command<"OK">("JSON.SET", this.key(key), path, encodeValue(value)),
    get: async <T = unknown>(key: string, path = "$"): Promise<T | null> => this.command<T | null>("JSON.GET", this.key(key), path),
    del: async (key: string, path = "$"): Promise<number> => this.command<number>("JSON.DEL", this.key(key), path),
    arrAppend: async (key: string, path: string, ...values: unknown[]): Promise<number> =>
      this.command<number>("JSON.ARRAPPEND", this.key(key), path, ...values.map(encodeValue)),
  };

  private decode<T>(value: unknown): T {
    if (this.config.automaticDeserialization === false) return value as T;
    if (typeof value === "string") {
      try {
        return JSON.parse(value) as T;
      } catch {
        return value as T;
      }
    }
    // List/set responses arrive as arrays of encoded members.
    if (Array.isArray(value)) return value.map((item) => this.decode(item)) as T;
    return value as T;
  }

  private async send(body: unknown, suffix: string): Promise<unknown> {
    const attempts = Math.max(1, this.config.retry?.attempts ?? 3);
    const baseDelay = this.config.retry?.baseDelayMs ?? 50;
    const maxDelay = this.config.retry?.maxDelayMs ?? 5_000;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      let response: Response;
      try {
        response = await this.fetchImpl(`${this.url}${suffix}`, {
          method: "POST",
          headers: { authorization: `Bearer ${this.config.token}`, "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.config.timeoutMs ?? 15_000),
        });
      } catch (error) {
        if (attempt >= attempts) throw new RedisError({ message: `Redis request failed: ${(error as Error).message}`, retryable: true, cause: error });
        await Bun.sleep(Math.min(maxDelay, baseDelay * 2 ** (attempt - 1)));
        continue;
      }

      const text = await response.text();
      if (response.ok) {
        try {
          return text ? JSON.parse(text) : null;
        } catch (error) {
          throw new RedisError({ message: "Redis returned invalid JSON", status: response.status, cause: error });
        }
      }

      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < attempts) {
        const retryAfter = Number(response.headers.get("retry-after"));
        await Bun.sleep(
          Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(maxDelay, retryAfter * 1000) : Math.min(maxDelay, baseDelay * 2 ** (attempt - 1)),
        );
        continue;
      }

      let message = `Redis request failed with HTTP ${response.status}`;
      try {
        const parsed = JSON.parse(text) as { error?: string };
        if (parsed.error) message = parsed.error;
      } catch {
        if (text) message = text.slice(0, 256);
      }
      throw new RedisError({ message, status: response.status, retryable });
    }

    throw new RedisError({ message: "Redis request exhausted retries", retryable: true });
  }
}

function encodeValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

export interface RateLimitOptions {
  redis: Redis;
  /** Key prefix for counters. */
  prefix?: string;
  limit: number;
  windowSeconds: number;
  now?: () => number;
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
  /** Seconds the caller should wait before retrying (0 when allowed). */
  retryAfter: number;
}

/** Fixed-window rate limiter built from INCR + EXPIRE in one pipeline. */
export class RateLimiter {
  private readonly options: RateLimitOptions;

  constructor(options: RateLimitOptions) {
    if (options.limit <= 0) throw new RedisError({ message: "limit must be positive" });
    if (options.windowSeconds <= 0) throw new RedisError({ message: "windowSeconds must be positive" });
    this.options = options;
  }

  async limit(identifier: string): Promise<RateLimitResult> {
    const now = this.options.now?.() ?? Date.now();
    const bucket = Math.floor(now / (this.options.windowSeconds * 1000));
    const key = `${this.options.prefix ?? "ratelimit"}:${identifier}:${bucket}`;
    const reset = (bucket + 1) * this.options.windowSeconds;

    const [count] = await this.options.redis.pipeline<number>([
      ["INCR", this.options.redis.key(key)],
      ["EXPIRE", this.options.redis.key(key), this.options.windowSeconds, "NX"],
    ]);

    const used = Number(count ?? 0);
    const success = used <= this.options.limit;
    return {
      success,
      limit: this.options.limit,
      remaining: Math.max(0, this.options.limit - used),
      reset,
      retryAfter: success ? 0 : Math.max(0, reset - Math.floor(now / 1000)),
    };
  }
}

export function createRedis(config: RedisConfig): Redis {
  return new Redis(config);
}
