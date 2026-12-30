// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Storage drivers and cached handlers.
 *
 * `createStorage` provides a small key/value layer with memory and filesystem
 * drivers (prefixes, TTL, JSON items). `cachedFunction` adds TTL caching with
 * stale-while-revalidate, tag invalidation and single-flight execution.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export interface StorageItem<T = unknown> {
  value: T;
  expiresAt?: number;
}

export interface Storage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  getItem<T = unknown>(key: string): Promise<StorageItem<T> | undefined>;
  set<T = unknown>(key: string, value: T, options?: { ttlMs?: number }): Promise<void>;
  has(key: string): Promise<boolean>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
  keys(): Promise<string[]>;
}

export interface StorageOptions {
  driver?: "memory" | "fs";
  /** Key prefix, useful to namespace one physical store per app/stage. */
  base?: string;
  /** Directory used by the `fs` driver. */
  dir?: string;
  now?: () => number;
}

export function createStorage(options: StorageOptions = {}): Storage {
  const driver = options.driver ?? "memory";
  const prefix = options.base ? `${options.base.replace(/\/+$/, "")}:` : "";
  const now = options.now ?? Date.now;

  const scoped = (key: string) => `${prefix}${key}`;

  if (driver === "fs") {
    const dir = options.dir ?? ".data/storage";
    const pathFor = (key: string) => join(dir, `${encodeURIComponent(scoped(key))}.json`);

    const read = async <T = unknown>(key: string): Promise<StorageItem<T> | undefined> => {
      try {
        const raw = await readFile(pathFor(key), "utf8");
        const item = JSON.parse(raw) as StorageItem<T>;
        if (item.expiresAt !== undefined && item.expiresAt <= now()) {
          await rm(pathFor(key), { force: true });
          return undefined;
        }
        return item;
      } catch {
        return undefined;
      }
    };

    return {
      async get<T>(key: string) {
        return (await read(key))?.value as T | undefined;
      },
      getItem: read,
      async set(key, value, setOptions = {}) {
        const path = pathFor(key);
        await mkdir(dirname(path), { recursive: true });
        const item: StorageItem = { value, expiresAt: setOptions.ttlMs ? now() + setOptions.ttlMs : undefined };
        await writeFile(path, JSON.stringify(item));
      },
      async has(key) {
        return (await read(key)) !== undefined;
      },
      async remove(key) {
        await rm(pathFor(key), { force: true });
      },
      async clear() {
        await rm(dir, { recursive: true, force: true });
      },
      async keys() {
        const glob = new Bun.Glob("*.json");
        const keys: string[] = [];
        try {
          for await (const file of glob.scan({ cwd: dir })) {
            keys.push(decodeURIComponent(file.replace(/\.json$/, "")).slice(prefix.length));
          }
        } catch {
          return [];
        }
        return keys.sort();
      },
    };
  }

  const store = new Map<string, StorageItem>();
  return {
    async get<T>(key: string) {
      const item = store.get(scoped(key));
      if (!item) return undefined;
      if (item.expiresAt !== undefined && item.expiresAt <= now()) {
        store.delete(scoped(key));
        return undefined;
      }
      return item.value as T;
    },
    async getItem<T>(key: string) {
      const item = store.get(scoped(key));
      if (!item) return undefined;
      if (item.expiresAt !== undefined && item.expiresAt <= now()) {
        store.delete(scoped(key));
        return undefined;
      }
      return item as StorageItem<T>;
    },
    async set(key, value, setOptions = {}) {
      store.set(scoped(key), { value, expiresAt: setOptions.ttlMs ? now() + setOptions.ttlMs : undefined });
    },
    async has(key) {
      return (await this.get(key)) !== undefined;
    },
    async remove(key) {
      store.delete(scoped(key));
    },
    async clear() {
      for (const key of [...store.keys()]) if (key.startsWith(prefix)) store.delete(key);
    },
    async keys() {
      return [...store.keys()]
        .filter((key) => key.startsWith(prefix))
        .map((key) => key.slice(prefix.length))
        .sort();
    },
  };
}

export interface CacheEntry<T> {
  value: T;
  createdAt: number;
  expiresAt: number;
  staleUntil: number;
  tags: string[];
}

export interface CachedFunctionOptions {
  name?: string;
  maxAgeMs?: number;
  /** Extra window during which stale data is served while refreshing. */
  swrMs?: number;
  tags?: string[];
  now?: () => number;
  storage?: Storage;
  onHit?: (info: { key: string; state: "fresh" | "stale" | "miss" }) => void;
}

export interface CachedFunction<TArgs extends unknown[], TResult> {
  (...args: TArgs): Promise<TResult>;
  invalidate(key?: string): Promise<void>;
  invalidateTags(tags: string[]): Promise<void>;
  stats(): { hits: number; staleHits: number; misses: number; entries: number };
  keyFor(args: TArgs): string;
}

/** TTL + stale-while-revalidate + tag invalidation around an async function. */
export function cachedFunction<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
  options: CachedFunctionOptions = {},
): CachedFunction<TArgs, TResult> {
  const maxAge = options.maxAgeMs ?? 1000;
  const swr = options.swrMs ?? 0;
  const now = options.now ?? Date.now;
  const name = options.name ?? "cached";
  const storage = options.storage ?? createStorage({ base: name });
  const inflight = new Map<string, Promise<TResult>>();
  const written = new Set<string>();
  const counters = { hits: 0, staleHits: 0, misses: 0 };

  const keyFor = (args: TArgs): string => {
    const serialized = args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(":");
    return serialized === "" ? "default" : serialized;
  };

  const cached = async (...args: TArgs): Promise<TResult> => {
    const key = keyFor(args);
    const entry = await storage.getItem<CacheEntry<TResult>>(key);
    const timestamp = now();

    if (entry) {
      const value = entry.value;
      if (value.expiresAt > timestamp) {
        counters.hits += 1;
        options.onHit?.({ key, state: "fresh" });
        return value.value;
      }
      if (value.staleUntil > timestamp) {
        counters.staleHits += 1;
        options.onHit?.({ key, state: "stale" });
        if (!inflight.has(key)) {
          void refresh(key, args).catch(() => undefined);
        }
        return value.value;
      }
    }

    // A concurrent caller joins the in-flight refresh instead of counting as a
    // second miss.
    const pending = inflight.get(key);
    if (pending) {
      counters.hits += 1;
      options.onHit?.({ key, state: "fresh" });
      return pending;
    }

    counters.misses += 1;
    options.onHit?.({ key, state: "miss" });
    return refresh(key, args);
  };

  const refresh = (key: string, args: TArgs): Promise<TResult> => {
    const existing = inflight.get(key);
    if (existing) return existing;
    const promise = (async () => {
      const result = await fn(...args);
      const timestamp = now();
      await storage.set<CacheEntry<TResult>>(key, {
        value: result,
        createdAt: timestamp,
        expiresAt: timestamp + maxAge,
        staleUntil: timestamp + maxAge + swr,
        tags: options.tags ?? [],
      });
      written.add(key);
      return result;
    })().finally(() => inflight.delete(key));

    inflight.set(key, promise);
    return promise;
  };

  const wrapped = cached as CachedFunction<TArgs, TResult>;
  wrapped.keyFor = keyFor;
  wrapped.invalidate = async (key?: string) => {
    if (key) await storage.remove(key);
    else await storage.clear();
  };
  wrapped.invalidateTags = async (tags: string[]) => {
    for (const key of await storage.keys()) {
      const entry = await storage.getItem<CacheEntry<TResult>>(key);
      if (entry && entry.value.tags.some((tag) => tags.includes(tag))) await storage.remove(key);
    }
  };
  wrapped.stats = () => ({ ...counters, entries: written.size });
  return wrapped;
}
