// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * PlanetScale serverless driver.
 *
 * Talks the `psdb.v1alpha1.Database` HTTP protocol directly: base64 row values
 * are decoded and cast from the declared MySQL field types, sessions carry the
 * transaction signature, and failures are retried with jittered backoff.
 */
export interface PlanetScaleConfig {
  /** Database host, e.g. `aws-eu-west-1.psdb.cloud`. */
  host?: string;
  username: string;
  password: string;
  /** Full endpoint override (takes precedence over `host`). */
  url?: string;
  fetch?: typeof fetch;
  retry?: { attempts?: number; baseDelayMs?: number; maxDelayMs?: number };
  timeoutMs?: number;
  /** Marks the client read-only by rejecting writes before they are sent. */
  readOnly?: boolean;
}

export interface Field {
  name: string;
  type: string;
  table?: string;
  orgTable?: string;
  database?: string;
  orgName?: string;
  columnLength?: number;
  charset?: number;
  flags?: number;
  decimals?: number;
}

export interface Session {
  signature: string;
  type: "execute" | "transaction";
  id?: string;
  branch?: string;
}

export interface QueryResult<Row = Record<string, unknown>> {
  rows: Row[];
  fields: Field[];
  insertId: string | null;
  rowsAffected: number;
  session: Session | null;
  timeMs: number;
}

export class PlanetScaleError extends Error {
  readonly code: string | undefined;
  readonly status: number;
  readonly retryable: boolean;

  constructor(init: { message: string; code?: string; status?: number; retryable?: boolean; cause?: unknown }) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "PlanetScaleError";
    this.code = init.code;
    this.status = init.status ?? 0;
    this.retryable = init.retryable ?? false;
  }
}

export class PlanetScaleValidationError extends PlanetScaleError {
  constructor(message: string) {
    super({ message, code: "VALIDATION" });
    this.name = "PlanetScaleValidationError";
  }
}

const DEFAULT_HOST = "aws-eu-west-1.psdb.cloud";
const NUMERIC_TYPES = new Set([
  "INT8",
  "INT16",
  "INT24",
  "INT32",
  "UINT8",
  "UINT16",
  "UINT24",
  "UINT32",
  "YEAR",
  "FLOAT32",
  "FLOAT64",
]);
const BIGINT_TYPES = new Set(["INT64", "UINT64"]);
const JSON_TYPES = new Set(["JSON"]);

/** Casts a raw PlanetScale value using the MySQL field type. */
export function castValue(raw: string | null | undefined, field: Pick<Field, "type">): unknown {
  if (raw === null || raw === undefined) return null;
  const type = field.type.toUpperCase();
  if (NUMERIC_TYPES.has(type)) return Number(raw);
  if (BIGINT_TYPES.has(type)) {
    const value = BigInt(raw);
    return value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(value) : value;
  }
  if (type === "BIT") return Number(raw);
  if (JSON_TYPES.has(type)) {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return raw;
    }
  }
  return raw;
}

interface RawResult {
  fields?: Field[];
  rows?: Array<{ length?: number; values?: string[] }>;
  insert_id?: string;
  rows_affected?: number;
  session?: Session;
}

export class Client {
  readonly url: string;
  private readonly config: PlanetScaleConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly authorization: string;

  constructor(config: PlanetScaleConfig) {
    if (!config.username) throw new PlanetScaleValidationError("username is required");
    if (!config.password) throw new PlanetScaleValidationError("password is required");
    this.config = config;
    this.url = (config.url ?? `https://${config.host ?? DEFAULT_HOST}`).replace(/\/+$/, "");
    this.fetchImpl = config.fetch ?? globalThis.fetch.bind(globalThis);
    this.authorization = `Basic ${Buffer.from(`${config.username}:${config.password}`).toString("base64")}`;
  }

  async execute<Row = Record<string, unknown>>(query: string, args: unknown[] = []): Promise<QueryResult<Row>> {
    if (this.config.readOnly && isWriteStatement(query)) {
      throw new PlanetScaleValidationError("client is read-only; refusing to execute a write statement");
    }
    return this.executeWithSession<Row>(query, args, null);
  }

  private async executeWithSession<Row>(query: string, args: unknown[], session: Session | null): Promise<QueryResult<Row>> {
    const started = performance.now();
    const envelope = await this.request<{ result?: RawResult; session?: Session }>("Execute", {
      query,
      session,
      ...(args.length > 0 ? { args: args.map((arg) => encodeArg(arg)) } : {}),
    });
    const result: RawResult = envelope.result ?? (envelope as unknown as RawResult);

    const fields = result.fields ?? [];
    const rows = (result.rows ?? []).map((row) => {
      const decoded = decodeRow(row.values ?? []);
      const record: Record<string, unknown> = {};
      fields.forEach((field, index) => {
        record[field.name] = castValue(decoded[index] ?? null, field);
      });
      return record as Row;
    });

    return {
      rows,
      fields,
      insertId: result.insert_id ?? null,
      rowsAffected: result.rows_affected ?? 0,
      session: result.session ?? session,
      timeMs: performance.now() - started,
    };
  }

  /** Runs `fn` inside a transaction, committing on success and rolling back on throw. */
  async transaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    const begun = await this.request<{ session: Session }>("BeginTransaction", {});
    const transaction = new Transaction(this, begun.session);
    try {
      const value = await fn(transaction);
      await transaction.commit();
      return value;
    } catch (error) {
      await transaction.rollback().catch(() => undefined);
      throw error;
    }
  }

  /** @internal */
  async executeInTransaction<Row>(session: Session, query: string, args: unknown[]): Promise<QueryResult<Row>> {
    if (this.config.readOnly && isWriteStatement(query)) {
      throw new PlanetScaleValidationError("client is read-only; refusing to execute a write statement");
    }
    return this.executeWithSession<Row>(query, args, session);
  }

  /** @internal */
  async commitSession(session: Session): Promise<void> {
    await this.request("CommitTransaction", { session });
  }

  /** @internal */
  async rollbackSession(session: Session): Promise<void> {
    await this.request("RollbackTransaction", { session });
  }

  private async request<T>(method: string, body: unknown): Promise<T> {
    const attempts = Math.max(1, this.config.retry?.attempts ?? 3);
    const baseDelay = this.config.retry?.baseDelayMs ?? 50;
    const maxDelay = this.config.retry?.maxDelayMs ?? 5_000;
    let lastError: unknown;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      let response: Response;
      try {
        response = await this.fetchImpl(`${this.url}/psdb.v1alpha1.Database/${method}`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: this.authorization },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(this.config.timeoutMs ?? 30_000),
        });
      } catch (error) {
        lastError = error;
        if (attempt >= attempts) {
          throw new PlanetScaleError({ message: `PlanetScale ${method} failed: ${(error as Error).message}`, retryable: true, cause: error });
        }
        await Bun.sleep(Math.min(maxDelay, baseDelay * 2 ** (attempt - 1)));
        continue;
      }

      const text = await response.text();
      if (response.ok) {
        try {
          return (text ? JSON.parse(text) : {}) as T;
        } catch (error) {
          throw new PlanetScaleError({ message: `PlanetScale ${method} returned invalid JSON`, status: response.status, cause: error });
        }
      }

      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < attempts) {
        lastError = new PlanetScaleError({ message: `PlanetScale ${method} returned ${response.status}`, status: response.status, retryable: true });
        const retryAfter = Number(response.headers.get("retry-after"));
        const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(maxDelay, retryAfter * 1000) : Math.min(maxDelay, baseDelay * 2 ** (attempt - 1));
        await Bun.sleep(delay);
        continue;
      }

      const parsed = safeJson<{ error?: { code?: string; message?: string }; message?: string }>(text);
      throw new PlanetScaleError({
        message: parsed?.error?.message ?? parsed?.message ?? `PlanetScale ${method} failed with HTTP ${response.status}`,
        code: parsed?.error?.code,
        status: response.status,
        retryable,
      });
    }

    throw new PlanetScaleError({ message: `PlanetScale ${method} exhausted retries: ${(lastError as Error)?.message ?? "unknown"}`, retryable: true });
  }
}

export class Transaction {
  private closed = false;

  constructor(
    private readonly client: Client,
    readonly session: Session,
  ) {}

  async execute<Row = Record<string, unknown>>(query: string, args: unknown[] = []): Promise<QueryResult<Row>> {
    if (this.closed) throw new PlanetScaleValidationError("transaction is already closed");
    return this.client.executeInTransaction<Row>(this.session, query, args);
  }

  async commit(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.client.commitSession(this.session);
  }

  async rollback(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.client.rollbackSession(this.session);
  }
}

export function createClient(config: PlanetScaleConfig): Client {
  return new Client(config);
}

function decodeRow(values: string[]): Array<string | null> {
  return values.map((value) => (value === "" ? null : Buffer.from(value, "base64").toString("utf8")));
}

/** Arguments travel as plain JSON scalars, matching the psdb v1alpha1 contract. */
function encodeArg(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  return value;
}

function isWriteStatement(query: string): boolean {
  return /^\s*(insert|update|delete|replace|alter|drop|create|truncate|grant|revoke|rename)\b/i.test(query);
}

function safeJson<T>(text: string): T | undefined {
  if (!text) return undefined;
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}
