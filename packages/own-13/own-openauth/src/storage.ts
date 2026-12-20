export interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
  delete(key: string): Promise<void>;
}

type Entry = { value: unknown; expiresAt?: number };

/** In-memory storage with per-entry TTL and prefix scanning. */
export class MemoryStorage implements Storage {
  private readonly entries = new Map<string, Entry>();
  constructor(private readonly now: () => number = Date.now) {}

  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt !== undefined && entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    this.entries.set(key, {
      value,
      expiresAt: ttlSeconds === undefined ? undefined : this.now() + ttlSeconds * 1000,
    });
  }

  async delete(key: string): Promise<void> {
    this.entries.delete(key);
  }

  /** Removes and returns a value atomically within this process. */
  async take<T>(key: string): Promise<T | undefined> {
    const value = await this.get<T>(key);
    this.entries.delete(key);
    return value;
  }

  async keys(prefix = ""): Promise<string[]> {
    const now = this.now();
    const keys: string[] = [];
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt !== undefined && entry.expiresAt <= now) {
        this.entries.delete(key);
        continue;
      }
      if (key.startsWith(prefix)) keys.push(key);
    }
    return keys;
  }

  get size(): number {
    return this.entries.size;
  }
}
